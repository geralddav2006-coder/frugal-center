import { z } from "zod";
import type { Db, Queryable } from "../db/types";
import { env } from "../env";
import { findPlace, nearestZip, placeKey, type Place } from "../zips";
import { DomainError } from "./common";
import { nearbyStats } from "./discovery";
import { sendEmail, waitlistUnsubscribeUrl } from "./notify";
import { CATEGORIES } from "@/lib/deals";
import { milesBetween } from "@/lib/markets";

/** Deals count as "near" a place within this distance (the default discovery radius). */
export const DISCOVERY_RADIUS_MILES = 10;
/**
 * A place counts as launched when its ZIP is a launch area, or a launch area's center is this close
 * (other ZIPs of the same town). Kept tight so a neighboring town is never told "we're here".
 */
export const SUPPORTED_RADIUS_MILES = 3;
/** Waitlist emails about new deals go to signups within this distance of the business. */
const NOTIFY_RADIUS_MILES = 10;

export const INTEREST_SLUGS = CATEGORIES.map((c) => c.slug) as string[];
export const LEAD_STATUSES = ["not_contacted", "contacted", "interested", "onboarding", "live", "declined"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export type LocationStatus = "active" | "supported" | "not_launched";

export interface ResolvedLocation extends Place {
  key: string;
  label: string;
  status: LocationStatus;
  /** Live, claimable deals within DISCOVERY_RADIUS_MILES (never examples or samples). */
  liveDeals: number;
  /** A launch-area ZIP to browse with, when there is one nearby. */
  browseZip: string | null;
}

async function nearestLaunchArea(q: Queryable, p: { lat: number; lng: number }) {
  const areas = await q.query<{ zip: string; lat: number; lng: number }>(`select zip, lat, lng from public.launch_areas`);
  let best: { zip: string; miles: number } | null = null;
  for (const a of areas) {
    const miles = milesBetween(p, a);
    if (!best || miles < best.miles) best = { zip: a.zip, miles };
  }
  return best;
}

/** Whether a point is in (or right next to) a town Frugal Center has launched in. */
export async function isSupportedPoint(q: Queryable, p: { lat: number; lng: number }) {
  const n = await nearestLaunchArea(q, p);
  return !!n && n.miles <= SUPPORTED_RADIUS_MILES;
}

/**
 * Turns what a visitor typed into a town and what's true there right now:
 * - active: there are live deals nearby;
 * - supported: Frugal Center is launched here, but nothing is live at the moment;
 * - not_launched: no launch area nearby yet.
 */
export async function resolveLocation(q: Queryable, input: string): Promise<ResolvedLocation | null> {
  const place = findPlace(input);
  if (!place) return null;
  const [stats, nearest] = await Promise.all([
    nearbyStats(q, place, DISCOVERY_RADIUS_MILES),
    nearestLaunchArea(q, place),
  ]);
  const isLaunchZip = !!place.zip && (await q.query(`select 1 from public.launch_areas where zip = $1`, [place.zip])).length > 0;
  const supported = isLaunchZip || (!!nearest && nearest.miles <= SUPPORTED_RADIUS_MILES);
  const status: LocationStatus = stats.count > 0 ? "active" : supported ? "supported" : "not_launched";
  return {
    ...place,
    key: placeKey(place),
    label: `${place.town}, ${place.state}`,
    status,
    liveDeals: stats.count,
    browseZip: isLaunchZip ? place.zip : nearest && nearest.miles <= SUPPORTED_RADIUS_MILES ? nearest.zip : null,
  };
}

/** For an empty feed: is the viewer's spot launched (just quiet right now), and what should /launch prefill? */
export async function emptyMarketplaceContext(q: Queryable, loc: { lat: number; lng: number; zip: string | null }) {
  const supported = await isSupportedPoint(q, loc);
  const zip = loc.zip ?? nearestZip(loc)?.zip ?? null;
  return { status: (supported ? "supported" : "not_launched") as "supported" | "not_launched", locationQuery: zip };
}

// ---------------------------------------------------------------------------
// Business names
// ---------------------------------------------------------------------------
/** "Heav'nly Donuts, LLC" and "heavnly donuts" are the same request. */
export function normalizeBusinessName(name: string) {
  return name
    .toLowerCase()
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|llc|inc|co|corp|company|ltd)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

// ---------------------------------------------------------------------------
// Signups
// ---------------------------------------------------------------------------
const ATTRIBUTION_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "referrer", "landing"] as const;

export function cleanAttribution(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of ATTRIBUTION_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, 200);
  }
  return out;
}

const signupSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address."),
  firstName: z.string().trim().max(60).optional().default(""),
  location: z.string().trim().min(1, "Enter your town or ZIP code.").max(100),
  interests: z.array(z.string()).max(10).optional().default([]),
  businesses: z
    .array(z.object({ name: z.string().trim().max(80), location: z.string().trim().max(120).optional().default("") }))
    .max(10, "Request up to 10 businesses at a time.")
    .optional()
    .default([]),
  consent: z.literal(true, { message: "Check the box so we can email you about deals." }),
  attribution: z.unknown().optional(),
});
export type SignupInput = z.input<typeof signupSchema>;

export interface SignupResult {
  signupId: string;
  isNew: boolean;
  town: string;
  state: string;
  label: string;
  interests: string[];
  businesses: string[];
  /** What happened to the confirmation email: sent, not_configured (no provider), failed, or already_sent. */
  email: "sent" | "not_configured" | "failed" | "already_sent";
}

/**
 * Join (or update) a town's waitlist. One signup per email per town: signing up again merges
 * interests and business requests instead of creating duplicates, and asking for the same
 * business twice counts once.
 */
export async function submitWaitlist(db: Db, raw: SignupInput): Promise<SignupResult> {
  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError("invalid", parsed.error.issues[0]?.message ?? "Check the form and try again.");
  const input = parsed.data;
  const place = findPlace(input.location);
  if (!place) throw new DomainError("invalid_location", "We couldn't find that town. Try a 5-digit ZIP code.");
  const key = placeKey(place);
  const interests = [...new Set(input.interests.filter((i) => INTEREST_SLUGS.includes(i)))];
  const requests = new Map<string, { name: string; location: string }>();
  for (const b of input.businesses) {
    const norm = normalizeBusinessName(b.name);
    // The first spelling wins when the same business is listed twice.
    if (b.name.trim().length >= 2 && norm && !requests.has(norm)) requests.set(norm, { name: b.name.trim(), location: b.location ?? "" });
  }
  const attribution = cleanAttribution(input.attribution);

  const result = await db.tx(async (q) => {
    const [existing] = await q.query<{ id: string }>(
      `select id from public.waitlist_signups where lower(email) = $1 and location_key = $2 for update`,
      [input.email, key],
    );
    let signupId: string;
    if (existing) {
      signupId = existing.id;
      await q.query(
        `update public.waitlist_signups set
           first_name = coalesce(nullif($2, ''), first_name),
           zip = coalesce(zip, $3),
           interests = (select coalesce(array_agg(distinct i), '{}') from unnest(interests || $4::text[]) i),
           consent_at = case when notify_consent and unsubscribed_at is null then consent_at else now() end,
           notify_consent = true, unsubscribed_at = null,
           attribution = case when attribution = '{}'::jsonb then $5::jsonb else attribution end,
           updated_at = now()
         where id = $1`,
        [signupId, input.firstName, place.zip, interests, JSON.stringify(attribution)],
      );
    } else {
      const [row] = await q.query<{ id: string }>(
        `insert into public.waitlist_signups
           (email, first_name, town, state, zip, location_key, lat, lng, interests, notify_consent, consent_at, attribution)
         values ($1, nullif($2, ''), $3, $4, $5, $6, $7, $8, $9, true, now(), $10) returning id`,
        [input.email, input.firstName, place.town, place.state, place.zip, key, place.lat, place.lng, interests, JSON.stringify(attribution)],
      );
      signupId = row!.id;
    }
    for (const [norm, b] of requests) {
      const [lead] = await q.query<{ id: string }>(
        `insert into public.business_leads (location_key, town, state, name, normalized_name, lat, lng)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (location_key, normalized_name) do update set updated_at = public.business_leads.updated_at
         returning id`,
        [key, place.town, place.state, b.name, norm, place.lat, place.lng],
      );
      await q.query(
        `insert into public.business_requests (signup_id, lead_id, business_name, business_location, normalized_name)
         values ($1, $2, $3, nullif($4, ''), $5) on conflict (signup_id, lead_id) do nothing`,
        [signupId, lead!.id, b.name, b.location, norm],
      );
    }
    const [s] = await q.query<{ interests: string[]; confirmation_sent_at: Date | null; first_name: string | null }>(
      `select interests, confirmation_sent_at, first_name from public.waitlist_signups where id = $1`,
      [signupId],
    );
    const businesses = await q.query<{ name: string }>(
      `select l.name from public.business_requests r join public.business_leads l on l.id = r.lead_id
       where r.signup_id = $1 order by r.created_at`,
      [signupId],
    );
    return { signupId, isNew: !existing, signup: s!, businesses: businesses.map((b) => b.name) };
  });

  // Confirmation: once per signup, only with consent, and only if an email provider is set up.
  let email: SignupResult["email"] = "already_sent";
  if (!result.signup.confirmation_sent_at) {
    const claimed = await db.query<{ id: string }>(
      `update public.waitlist_signups set confirmation_sent_at = now()
       where id = $1 and confirmation_sent_at is null and notify_consent and unsubscribed_at is null returning id`,
      [result.signupId],
    );
    if (claimed.length) {
      const mail = confirmationEmail({
        firstName: result.signup.first_name,
        town: place.town,
        businesses: result.businesses,
        unsubscribe: waitlistUnsubscribeUrl(result.signupId),
      });
      email = await deliver(db, {
        kind: "waitlist_confirmation", to: input.email, subject: `You're on the list for deals in ${place.town}`,
        ...mail, unsubscribe: waitlistUnsubscribeUrl(result.signupId, true),
      });
      // Not sent (no provider, or a failure): leave it unmarked so a later signup can try again.
      if (email !== "sent") await db.query(`update public.waitlist_signups set confirmation_sent_at = null where id = $1`, [result.signupId]);
    }
  }

  return {
    signupId: result.signupId,
    isNew: result.isNew,
    town: place.town,
    state: place.state,
    label: `${place.town}, ${place.state}`,
    interests: result.signup.interests,
    businesses: result.businesses,
    email,
  };
}

export async function unsubscribeWaitlist(q: Queryable, signupId: string) {
  await q.query(
    `update public.waitlist_signups set unsubscribed_at = coalesce(unsubscribed_at, now()), updated_at = now() where id = $1`,
    [signupId],
  );
}

export async function getWaitlistSignupTown(q: Queryable, signupId: string) {
  const [s] = await q.query<{ town: string; state: string }>(`select town, state from public.waitlist_signups where id = $1`, [signupId]);
  return s ?? null;
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------
export const EVENT_NAMES = [
  "launch_page_view", "location_submitted", "waitlist_flow_started", "categories_selected",
  "business_requested", "waitlist_signup_completed", "empty_marketplace_cta_clicked", "launch_page_cta_clicked",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

export async function recordEvent(
  q: Queryable,
  e: { name: string; sessionId?: string | null; locationKey?: string | null; props?: unknown; attribution?: unknown },
) {
  if (!(EVENT_NAMES as readonly string[]).includes(e.name)) throw new DomainError("invalid", "Unknown event.");
  const props: Record<string, string | number | boolean> = {};
  if (e.props && typeof e.props === "object") {
    for (const [k, v] of Object.entries(e.props).slice(0, 12)) {
      if (!/^[a-z_]{1,30}$/.test(k)) continue;
      if (typeof v === "string") props[k] = v.slice(0, 120);
      else if (typeof v === "number" && Number.isFinite(v)) props[k] = v;
      else if (typeof v === "boolean") props[k] = v;
    }
  }
  const session = typeof e.sessionId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(e.sessionId) ? e.sessionId : null;
  const loc = typeof e.locationKey === "string" && /^[A-Z]{2}:[a-z0-9-]{1,80}$/.test(e.locationKey) ? e.locationKey : null;
  await q.query(
    `insert into public.analytics_events (name, session_id, location_key, props, attribution) values ($1, $2, $3, $4, $5)`,
    [e.name, session, loc, JSON.stringify(props), JSON.stringify(cleanAttribution(e.attribution))],
  );
}

// ---------------------------------------------------------------------------
// Admin: local demand
// ---------------------------------------------------------------------------
export interface DemandFilters { town?: string | null; category?: string | null }

export async function getDemandDashboard(q: Queryable, f: DemandFilters = {}) {
  const town = f.town && /^[A-Z]{2}:[a-z0-9-]{1,80}$/.test(f.town) ? f.town : null;
  const category = f.category && INTEREST_SLUGS.includes(f.category) ? f.category : null;
  // Signups in scope: optional town and category filters.
  const scope = `from public.waitlist_signups s where ($1::text is null or s.location_key = $1) and ($2::text is null or $2 = any(s.interests))`;
  const p = [town, category];
  const [totals] = await q.query<{ signups: number; emails: number; consented: number; towns: number; requests: number; leads: number }>(
    `select count(*)::int as signups, count(distinct lower(s.email))::int as emails,
            count(*) filter (where s.notify_consent and s.unsubscribed_at is null)::int as consented,
            count(distinct s.location_key)::int as towns,
            (select count(*)::int from public.business_requests r where r.signup_id in (select s.id ${scope})) as requests,
            (select count(distinct r.lead_id)::int from public.business_requests r where r.signup_id in (select s.id ${scope})) as leads
     ${scope}`,
    p,
  );
  const byTown = await q.query<{ location_key: string; town: string; state: string; signups: number; last: Date }>(
    `select s.location_key, min(s.town) as town, min(s.state) as state, count(*)::int as signups, max(s.created_at) as last
     ${scope} group by s.location_key order by signups desc, last desc limit 50`,
    p,
  );
  const categories = await q.query<{ slug: string; n: number }>(
    `select i as slug, count(*)::int as n from (select unnest(s.interests) as i ${scope}) x group by i order by n desc`,
    p,
  );
  const businesses = await q.query<{ id: string; name: string; town: string; state: string; status: LeadStatus; requesters: number; business_id: string | null; last: Date }>(
    `select l.id, l.name, l.town, l.state, l.status, l.business_id, count(distinct r.signup_id)::int as requesters, max(r.created_at) as last
     from public.business_leads l join public.business_requests r on r.lead_id = l.id
     where r.signup_id in (select s.id ${scope})
     group by l.id order by requesters desc, last desc limit 100`,
    p,
  );
  const recent = await q.query<{ id: string; email: string; first_name: string | null; town: string; state: string; interests: string[]; requests: number; subscribed: boolean; source: string | null; created_at: Date }>(
    `select s.id, s.email, s.first_name, s.town, s.state, s.interests, s.created_at,
            (s.notify_consent and s.unsubscribed_at is null) as subscribed,
            nullif(concat_ws(' / ', s.attribution->>'utm_source', s.attribution->>'utm_campaign'), '') as source,
            (select count(*)::int from public.business_requests r where r.signup_id = s.id) as requests
     ${scope} order by s.created_at desc limit 50`,
    p,
  );
  const attribution = await q.query<{ source: string; medium: string; campaign: string; n: number }>(
    `select coalesce(s.attribution->>'utm_source', '(direct)') as source, coalesce(s.attribution->>'utm_medium', '') as medium,
            coalesce(s.attribution->>'utm_campaign', '') as campaign, count(*)::int as n
     ${scope} group by 1, 2, 3 order by n desc limit 30`,
    p,
  );
  const funnel = await q.query<{ name: string; n: number; sessions: number }>(
    `select name, count(*)::int as n, count(distinct session_id)::int as sessions from public.analytics_events
     where created_at > now() - interval '30 days' and ($1::text is null or location_key = $1 or location_key is null)
     group by name`,
    [town],
  );
  const towns = await q.query<{ location_key: string; label: string }>(
    `select location_key, min(town) || ', ' || min(state) as label from public.waitlist_signups group by location_key order by label`,
  );
  return { filters: { town, category }, totals: totals!, byTown, categories, businesses, recent, attribution, funnel, towns };
}

export async function setLeadStatus(q: Queryable, leadId: string, status: string) {
  if (!/^[0-9a-f-]{36}$/i.test(leadId) || !(LEAD_STATUSES as readonly string[]).includes(status)) {
    throw new DomainError("invalid", "Invalid status.");
  }
  await q.query(`update public.business_leads set status = $2, updated_at = now() where id = $1`, [leadId, status]);
}

// ---------------------------------------------------------------------------
// Emails when deals arrive
// ---------------------------------------------------------------------------
function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function layout(a: { heading: string; body: string; cta?: { label: string; url: string }; footer: string; unsubscribe: string }) {
  const html = `<!doctype html><html><body style="margin:0;background:#FAFAF7;font-family:Helvetica,Arial,sans-serif;color:#191919">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
  <table width="100%" style="max-width:520px;background:#fff;border-radius:16px;border:1px solid #F0F1ED" cellpadding="0" cellspacing="0">
  <tr><td style="padding:28px 28px 8px"><div style="display:inline-block;width:36px;height:36px;border-radius:8px;background:#2DF381"></div></td></tr>
  <tr><td style="padding:8px 28px 0;font-size:24px;font-weight:800;line-height:1.25">${escapeHtml(a.heading)}</td></tr>
  <tr><td style="padding:10px 28px 0;font-size:16px;line-height:1.55;color:#333">${a.body}</td></tr>
  ${a.cta ? `<tr><td style="padding:24px 28px 4px"><a href="${a.cta.url}" style="display:inline-block;background:#191919;color:#fff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:999px">${escapeHtml(a.cta.label)}</a></td></tr>` : ""}
  <tr><td style="padding:24px 28px 28px;font-size:12px;color:#6B6E66;line-height:1.6">${escapeHtml(a.footer)}<br>
  <a href="${a.unsubscribe}" style="color:#6B6E66">Unsubscribe</a></td></tr></table></td></tr></table></body></html>`;
  return html;
}

function confirmationEmail(a: { firstName: string | null; town: string; businesses: string[]; unsubscribe: string }) {
  const hi = a.firstName ? `Thanks, ${a.firstName}!` : "Thanks!";
  const reqs = a.businesses.length ? ` We'll also let you know if ${a.businesses.slice(0, 3).join(", ")}${a.businesses.length > 3 ? " and others" : ""} joins.` : "";
  const bodyText = `${hi} We'll email you when local businesses start offering discounts in ${a.town}.${reqs}`;
  const html = layout({
    heading: "You're on the list!",
    body: escapeHtml(bodyText),
    cta: { label: "Explore Frugal Center", url: `${env.appUrl}/` },
    footer: `You're getting this because you joined the Frugal Center waitlist for ${a.town}.`,
    unsubscribe: a.unsubscribe,
  });
  const text = `You're on the list!\n\n${bodyText}\n\nExplore Frugal Center: ${env.appUrl}/\n\nUnsubscribe: ${a.unsubscribe}`;
  return { html, text };
}

async function deliver(
  db: Db,
  m: { kind: string; to: string; subject: string; html: string; text: string; unsubscribe: string; dealId?: string },
): Promise<"sent" | "not_configured" | "failed"> {
  const sent = await sendEmail({ to: m.to, subject: m.subject, html: m.html, text: m.text, unsubscribe: m.unsubscribe });
  await db.query(
    `insert into public.email_outbox (user_id, kind, to_email, subject, deal_id, status, provider_message_id, error)
     values (null, $1, $2, $3, $4, $5, $6, $7)`,
    [m.kind, m.to, m.subject, m.dealId ?? null, sent.status, "id" in sent ? sent.id : null, "error" in sent ? sent.error : null],
  );
  return sent.status;
}

export interface WaitlistDispatch { requested: number; firstDeals: number; emails: { sent: number; notConfigured: number; failed: number } }

/**
 * Called once when a real business's deal first goes live (never for previews, examples or samples):
 * 1. people who requested that business (same name, nearby) hear it joined, once per business;
 * 2. other waitlist signups nearby hear deals are available, once per signup.
 * Only signups with consent who haven't unsubscribed are emailed.
 */
export async function dispatchWaitlistForDeal(db: Db, dealId: string): Promise<WaitlistDispatch> {
  const out: WaitlistDispatch = { requested: 0, firstDeals: 0, emails: { sent: 0, notConfigured: 0, failed: 0 } };
  const [deal] = await db.query<{ id: string; title: string; business_id: string; name: string; city: string; lat: number; lng: number; preview_token: string | null; is_demo: boolean }>(
    `select d.id, d.title, b.id as business_id, b.name, b.city, b.lat, b.lng, b.preview_token, b.is_demo
     from public.deals d join public.businesses b on b.id = d.business_id where d.id = $1`,
    [dealId],
  );
  // Demo-town businesses aren't real, so they never count as "a business you asked for joined".
  if (!deal || deal.preview_token || deal.is_demo) return out;
  const count = (s: "sent" | "not_configured" | "failed") => {
    if (s === "sent") out.emails.sent++;
    else if (s === "failed") out.emails.failed++;
    else out.emails.notConfigured++;
  };
  const dealUrl = `${env.appUrl}/deals/${deal.id}`;
  const notified = new Set<string>();

  // 1. The business someone asked for has joined.
  const norm = normalizeBusinessName(deal.name);
  const leads = await db.query<{ id: string; lat: number | null; lng: number | null }>(
    `select id, lat, lng from public.business_leads where normalized_name = $1 and live_notified_at is null`,
    [norm],
  );
  for (const lead of leads) {
    if (lead.lat != null && lead.lng != null && milesBetween(lead as { lat: number; lng: number }, deal) > 15) continue;
    const [claimed] = await db.query<{ id: string }>(
      `update public.business_leads set live_notified_at = now(), status = 'live', business_id = $2, updated_at = now()
       where id = $1 and live_notified_at is null returning id`,
      [lead.id, deal.business_id],
    );
    if (!claimed) continue;
    const people = await db.query<{ id: string; email: string; town: string }>(
      `select s.id, s.email, s.town from public.business_requests r join public.waitlist_signups s on s.id = r.signup_id
       where r.lead_id = $1 and s.notify_consent and s.unsubscribed_at is null`,
      [lead.id],
    );
    for (const s of people) {
      const unsub = waitlistUnsubscribeUrl(s.id);
      const html = layout({
        heading: `${deal.name} is on Frugal Center`,
        body: escapeHtml(`You asked for deals from ${deal.name}, and they just posted one: ${deal.title}.`),
        cta: { label: "See the deal", url: dealUrl },
        footer: `You're getting this because you requested ${deal.name} on the Frugal Center waitlist for ${s.town}.`,
        unsubscribe: unsub,
      });
      const text = `${deal.name} is on Frugal Center.\n\nYou asked for deals from ${deal.name}, and they just posted one: ${deal.title}.\n\nSee the deal: ${dealUrl}\n\nUnsubscribe: ${unsub}`;
      count(await deliver(db, { kind: "waitlist_business_live", to: s.email, subject: `${deal.name} just joined Frugal Center`, html, text, unsubscribe: waitlistUnsubscribeUrl(s.id, true), dealId: deal.id }));
      // They've now heard deals are here, so they don't also get the "first deals" email.
      await db.query(`update public.waitlist_signups set first_deals_notified_at = coalesce(first_deals_notified_at, now()) where id = $1`, [s.id]);
      notified.add(s.id);
      out.requested++;
    }
  }

  // 2. Deals are available near people waiting in this area.
  const nearby = await db.query<{ id: string; email: string; town: string; lat: number; lng: number }>(
    `select id, email, town, lat, lng from public.waitlist_signups
     where first_deals_notified_at is null and notify_consent and unsubscribed_at is null and lat is not null`,
  );
  for (const s of nearby) {
    if (notified.has(s.id) || milesBetween(s, deal) > NOTIFY_RADIUS_MILES) continue;
    const [claimed] = await db.query<{ id: string }>(
      `update public.waitlist_signups set first_deals_notified_at = now() where id = $1 and first_deals_notified_at is null returning id`,
      [s.id],
    );
    if (!claimed) continue;
    const unsub = waitlistUnsubscribeUrl(s.id);
    const browse = `${env.appUrl}/`;
    const html = layout({
      heading: `Deals are here near ${s.town}`,
      body: escapeHtml(`${deal.name} just posted a deal on Frugal Center: ${deal.title}. Follow your favorite spots to hear about the next ones first.`),
      cta: { label: "See the deal", url: dealUrl },
      footer: `You're getting this because you joined the Frugal Center waitlist for ${s.town}. Browse more at ${browse}`,
      unsubscribe: unsub,
    });
    const text = `Deals are here near ${s.town}.\n\n${deal.name} just posted a deal: ${deal.title}.\n\nSee the deal: ${dealUrl}\n\nUnsubscribe: ${unsub}`;
    count(await deliver(db, { kind: "waitlist_first_deals", to: s.email, subject: `Deals are here near ${s.town}`, html, text, unsubscribe: waitlistUnsubscribeUrl(s.id, true), dealId: deal.id }));
    out.firstDeals++;
  }
  return out;
}
