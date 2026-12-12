import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { createHash } from "node:crypto";
import { getDb } from "./db";
import type { Queryable } from "./db/types";
import { env, integrations, isDemo, sessionSecret } from "./env";
import { DomainError, audit, rateLimit } from "./services/common";
import { listMemberships, type Membership } from "./services/merchant";

const SESSION_COOKIE = "fc_session";
const BUSINESS_COOKIE = "fc_biz";

export interface Viewer {
  id: string;
  email: string;
  fullName: string | null;
  role: "customer" | "admin";
  isAdmin: boolean;
  homeZip: string | null;
  homeLabel: string | null;
  homeLat: number | null;
  homeLng: number | null;
  radius: number;
  memberships: Membership[];
}

// ---------------------------------------------------------------------------
// Local demo auth (only when Supabase is not configured)
// ---------------------------------------------------------------------------
async function setLocalSession(userId: string) {
  const token = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(sessionSecret());
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

async function localSessionUserId() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionSecret(), { algorithms: ["HS256"] });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export async function createLocalUser(q: Queryable, email: string, password: string, fullName: string) {
  const hash = await bcrypt.hash(password, 10);
  const [row] = await q.query<{ id: string }>(
    `insert into auth.users (email, encrypted_password, raw_user_meta_data) values ($1, $2, $3) returning id`,
    [email.toLowerCase(), hash, JSON.stringify({ full_name: fullName })],
  );
  return row!.id;
}

/** Best-effort visitor key (IP) for rate limits. */
export async function clientKey() {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip") || "local").trim();
}

function validateCredentials(email: string, password: string) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new DomainError("invalid", "Enter a valid email address.");
  if (password.length < 8) throw new DomainError("invalid", "Use at least 8 characters for your password.");
  if (password.length > 128) throw new DomainError("invalid", "That password is too long.");
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export async function signUp(input: { email: string; password: string; fullName: string }) {
  const email = input.email.trim().toLowerCase();
  validateCredentials(email, input.password);
  const fullName = input.fullName.trim().slice(0, 80);
  if (fullName.length < 2) throw new DomainError("invalid", "Tell us your name.");
  const db = await getDb();
  if (!(await rateLimit(db, `signup:${await clientKey()}`, Number(process.env.FC_SIGNUP_LIMIT_PER_HOUR) || 10, 3600))) {
    throw new DomainError("rate_limited", "Too many sign-up attempts. Try again later.");
  }

  if (integrations.supabase) {
    const { supabaseServer } = await import("./supabase");
    const sb = await supabaseServer();
    const { data, error } = await sb.auth.signUp({
      email,
      password: input.password,
      options: { data: { full_name: fullName }, emailRedirectTo: `${env.appUrl}/auth/callback` },
    });
    if (error) {
      if (/already registered|already exists/i.test(error.message)) {
        throw new DomainError("exists", "An account with that email already exists. Try signing in.");
      }
      throw new DomainError("auth", error.message);
    }
    // Supabase answers a sign-up for an existing email with a placeholder user and no identities.
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      throw new DomainError("exists", "An account with that email already exists. Try signing in.");
    }
    return { needsEmailConfirmation: !data.session };
  }

  const [exists] = await db.query(`select 1 from auth.users where email = $1`, [email]);
  if (exists) throw new DomainError("exists", "An account with that email already exists. Try signing in.");
  const id = await createLocalUser(db, email, input.password, fullName);
  await setLocalSession(id);
  return { needsEmailConfirmation: false };
}

export async function signIn(emailRaw: string, password: string) {
  const email = emailRaw.trim().toLowerCase();
  const db = await getDb();
  if (!(await rateLimit(db, `signin:${await clientKey()}:${email}`, 10, 900))) {
    throw new DomainError("rate_limited", "Too many attempts. Wait 15 minutes and try again.");
  }
  if (integrations.supabase) {
    const { supabaseServer } = await import("./supabase");
    const sb = await supabaseServer();
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new DomainError("auth", "Incorrect email or password.");
    return;
  }
  const [u] = await db.query<{ id: string; encrypted_password: string | null }>(
    `select id, encrypted_password from auth.users where email = $1`,
    [email],
  );
  // Compare against a dummy hash when the user doesn't exist to keep timing uniform.
  const ok = await bcrypt.compare(password, u?.encrypted_password ?? "$2b$10$CwTycUXWue0Thq9StjUM0uJ8.3pQ7pvCwCHkRVu6g9N1v0wzq2y4K");
  if (!u || !ok) throw new DomainError("auth", "Incorrect email or password.");
  await setLocalSession(u.id);
}

export async function signOut() {
  if (integrations.supabase) {
    const { supabaseServer } = await import("./supabase");
    await (await supabaseServer()).auth.signOut();
  }
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  store.delete(BUSINESS_COOKIE);
}

async function sessionUserId() {
  if (integrations.supabase) {
    const { supabaseServer } = await import("./supabase");
    const { data } = await (await supabaseServer()).auth.getUser();
    return data.user?.id ?? null;
  }
  return localSessionUserId();
}

export const getViewer = cache(async (): Promise<Viewer | null> => {
  const userId = await sessionUserId();
  if (!userId) return null;
  const db = await getDb();
  const [row] = await db.query(
    `select p.*, u.email from public.profiles p join auth.users u on u.id = p.id where p.id = $1`,
    [userId],
  );
  if (!row) return null;
  // Bootstrap admins from ADMIN_EMAILS (server-side only; users can never set their own role).
  if (row.role !== "admin" && env.adminEmails.includes(String(row.email).toLowerCase())) {
    await db.query(`update public.profiles set role = 'admin' where id = $1`, [userId]);
    row.role = "admin";
  }
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    isAdmin: row.role === "admin",
    homeZip: row.home_zip,
    homeLabel: row.home_label,
    homeLat: row.home_lat,
    homeLng: row.home_lng,
    radius: row.search_radius_miles,
    memberships: await listMemberships(db, userId),
  };
});

export async function requireViewer(next = "/"): Promise<Viewer> {
  const v = await getViewer();
  if (!v) redirect(`/login?next=${encodeURIComponent(next)}`);
  return v;
}

export async function requireAdmin() {
  const v = await requireViewer("/admin");
  if (!v.isAdmin) redirect("/");
  return v;
}

/** Resolves the business the signed-in staff member is currently working in. */
export async function getActiveMembership(v: Viewer): Promise<Membership | null> {
  if (!v.memberships.length) return null;
  const chosen = (await cookies()).get(BUSINESS_COOKIE)?.value;
  return v.memberships.find((m) => m.business_id === chosen) ?? v.memberships[0]!;
}

export async function requireBusiness(next = "/dashboard", roles?: Membership["role"][]) {
  const viewer = await requireViewer(next);
  const membership = await getActiveMembership(viewer);
  if (!membership) redirect("/for-business/start");
  if (roles && !roles.includes(membership.role)) redirect("/dashboard?denied=1");
  return { viewer, membership };
}

export async function setActiveBusiness(businessId: string) {
  (await cookies()).set(BUSINESS_COOKIE, businessId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 31536000 });
}

// ---------------------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------------------
const RESET_PURPOSE = "password-reset";
/** Set by /auth/callback when a Supabase reset link signs someone in. */
export const RECOVERY_COOKIE = "fc_recovery";

/** Short fingerprint of the current password hash, so a reset link stops working once it's been used. */
function passwordFingerprint(hash: string | null) {
  return createHash("sha256").update(hash ?? "none").digest("hex").slice(0, 16);
}

function resetEmail(link: string) {
  const text = `Someone asked to reset the password for your Frugal Center account.\n\nChoose a new password here (the link works for 1 hour):\n${link}\n\nIf this wasn't you, ignore this email. Your password won't change.`;
  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#191919">
  <p style="font-size:20px;font-weight:800;margin:0 0 12px">Reset your password</p>
  <p style="font-size:15px;line-height:1.5;margin:0 0 20px">Someone asked to reset the password for your Frugal Center account. Tap the button to choose a new one. The link works for 1 hour.</p>
  <p style="margin:0 0 24px"><a href="${link}" style="display:inline-block;background:#2ef27a;color:#191919;font-weight:800;text-decoration:none;padding:12px 22px;border-radius:999px">Choose a new password</a></p>
  <p style="font-size:13px;line-height:1.5;color:#6b6e66;margin:0">If this wasn't you, ignore this email. Your password won't change.</p>
</div>`;
  return { subject: "Reset your Frugal Center password", text, html };
}

/**
 * Emails a reset link if an account exists. Always looks the same to the caller, so it can't be used
 * to find out who has an account. In the local demo (no email service) it returns the link to show on screen.
 */
export async function requestPasswordReset(emailRaw: string): Promise<{ devLink?: string }> {
  const email = emailRaw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new DomainError("invalid", "Enter a valid email address.");
  const db = await getDb();
  const ip = await clientKey();
  if (!(await rateLimit(db, `reset:${ip}`, 8, 3600)) || !(await rateLimit(db, `reset-email:${email}`, 4, 3600))) {
    throw new DomainError("rate_limited", "Too many reset requests. Try again in an hour.");
  }
  const { sendEmail } = await import("./services/notify");

  if (integrations.supabase) {
    if (integrations.resend) {
      // Our own branded email with a token the reset page verifies when the new password is submitted,
      // so the link works on any device and email scanners can't use it up by opening it.
      const { supabaseAdmin } = await import("./supabase");
      const { data, error } = await supabaseAdmin().auth.admin.generateLink({ type: "recovery", email });
      const token = data?.properties?.hashed_token;
      if (error || !token) return {}; // No such account (or Supabase refused): say nothing.
      await sendEmail({ to: email, ...resetEmail(`${env.appUrl}/reset-password?token=${encodeURIComponent(token)}`) });
      return {};
    }
    // No email service of our own: Supabase sends its reset email. Ask for the link style that carries
    // the sign-in in the URL fragment (not a one-browser code), so it works on any device. If Supabase
    // sends people to the home page instead, the RecoveryForwarder in the root layout passes it on.
    const { createClient } = await import("@supabase/supabase-js");
    const anon = createClient(env.supabaseUrl!, env.supabaseAnonKey!, { auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false } });
    await anon.auth.resetPasswordForEmail(email, { redirectTo: `${env.appUrl}/reset-password` });
    return {};
  }

  const [u] = await db.query<{ id: string; encrypted_password: string | null }>(
    `select id, encrypted_password from auth.users where email = $1`,
    [email],
  );
  if (!u) return {};
  const token = await new SignJWT({ sub: u.id, purpose: RESET_PURPOSE, ph: passwordFingerprint(u.encrypted_password) })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(sessionSecret());
  const link = `${env.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const sent = await sendEmail({ to: email, ...resetEmail(link) });
  return sent.status === "sent" || !isDemo ? {} : { devLink: link };
}

/** Sets a new password from a reset link (token), or for someone the reset link already signed in. Signs them in. */
export async function resetPassword(input: { token: string | null; password: string; accessToken?: string | null; refreshToken?: string | null }) {
  const { password } = input;
  if (password.length < 8) throw new DomainError("invalid", "Use at least 8 characters for your password.");
  if (password.length > 128) throw new DomainError("invalid", "That password is too long.");
  const expired = new DomainError("expired", "This reset link has expired or was already used. Request a new one.");

  if (integrations.supabase) {
    const { supabaseServer } = await import("./supabase");
    const sb = await supabaseServer();
    if (input.token) {
      const { error } = await sb.auth.verifyOtp({ type: "recovery", token_hash: input.token });
      if (error) throw expired;
    } else if (input.accessToken && input.refreshToken) {
      // From Supabase's own reset email: the link's fragment carries a short-lived recovery session.
      const { error } = await sb.auth.setSession({ access_token: input.accessToken, refresh_token: input.refreshToken });
      if (error) throw expired;
    } else {
      // Only right after Supabase's own reset link (the callback marks this browser for 15 minutes).
      const { data } = await sb.auth.getUser();
      if (!data.user || !(await cookies()).get(RECOVERY_COOKIE)) throw expired;
    }
    const { error } = await sb.auth.updateUser({ password });
    if (error) throw new DomainError("auth", /different from the old/i.test(error.message) ? "Choose a password you haven't used here before." : error.message);
    (await cookies()).delete(RECOVERY_COOKIE);
    return;
  }

  if (!input.token) throw expired;
  let sub: string, ph: string;
  try {
    const { payload } = await jwtVerify(input.token, sessionSecret(), { algorithms: ["HS256"] });
    if (payload.purpose !== RESET_PURPOSE || typeof payload.sub !== "string" || typeof payload.ph !== "string") throw expired;
    sub = payload.sub;
    ph = payload.ph;
  } catch {
    throw expired;
  }
  const db = await getDb();
  const [u] = await db.query<{ encrypted_password: string | null }>(`select encrypted_password from auth.users where id = $1`, [sub]);
  if (!u || passwordFingerprint(u.encrypted_password) !== ph) throw expired;
  await db.query(`update auth.users set encrypted_password = $2 where id = $1`, [sub, await bcrypt.hash(password, 10)]);
  await setLocalSession(sub);
}

// ---------------------------------------------------------------------------
// Account deletion
// ---------------------------------------------------------------------------

/** Businesses this person owns: deleting the account closes them. */
export async function ownedBusinesses(q: Queryable, userId: string) {
  return q.query<{ id: string; name: string }>(
    `select b.id, b.name from public.business_members m join public.businesses b on b.id = m.business_id
     where m.user_id = $1 and m.role = 'owner' order by b.name`,
    [userId],
  );
}

/**
 * Permanently deletes the account and everything tied to it (vouchers, favorites, follows, notifications).
 * Businesses they own are closed first: paid plan canceled, live deals ended, listing hidden.
 */
export async function deleteAccount(userId: string) {
  const db = await getDb();
  for (const biz of await ownedBusinesses(db, userId)) {
    const [sub] = await db.query<{ provider: string; stripe_subscription_id: string | null; status: string }>(
      `select provider, stripe_subscription_id, status from public.business_subscriptions where business_id = $1`,
      [biz.id],
    );
    if (sub?.provider === "stripe" && sub.stripe_subscription_id && !["canceled", "incomplete_expired"].includes(sub.status)) {
      try {
        const { stripe } = await import("./services/billing");
        await (await stripe()).subscriptions.cancel(sub.stripe_subscription_id);
      } catch (err) {
        if (!/No such subscription/i.test((err as Error).message)) {
          throw new DomainError("billing", `We couldn't cancel the plan for ${biz.name}, so nothing was deleted. Try again, or cancel it from Billing first.`);
        }
      }
    }
    await db.query(`update public.business_subscriptions set status = 'canceled', cancel_at_period_end = false, updated_at = now() where business_id = $1`, [biz.id]);
    await db.query(`update public.deals set status = 'ended' where business_id = $1 and status in ('published', 'paused', 'draft')`, [biz.id]);
    await db.query(
      `update public.businesses set suspended_at = coalesce(suspended_at, now()), suspended_reason = 'Closed: the owner deleted their account' where id = $1`,
      [biz.id],
    );
    await audit(db, userId, "business.closed_by_owner_deletion", "business", biz.id);
  }
  await audit(db, null, "account.deleted", "user", userId);

  if (integrations.supabase) {
    const { supabaseAdmin } = await import("./supabase");
    const { error } = await supabaseAdmin().auth.admin.deleteUser(userId);
    if (error) throw new DomainError("auth", "We couldn't delete your account. Try again in a minute.");
  } else {
    await db.query(`delete from auth.users where id = $1`, [userId]);
  }
  try {
    await signOut();
  } catch {
    // The account is already gone; clearing cookies below is enough.
  }
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  store.delete(BUSINESS_COOKIE);
}
