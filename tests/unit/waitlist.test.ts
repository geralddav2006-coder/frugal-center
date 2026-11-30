import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/types";
import { freshDb, createUser } from "../support/db";
import {
  dispatchWaitlistForDeal, getDemandDashboard, normalizeBusinessName, recordEvent, resolveLocation, setLeadStatus, submitWaitlist,
} from "@/server/services/waitlist";
import { createBusiness, publishDeal, saveDeal } from "@/server/services/merchant";
import { applyUnsubscribe, dispatchNewDeal, verifyUnsubscribe, waitlistUnsubscribeUrl } from "@/server/services/notify";
import { DomainError } from "@/server/services/common";
import { MARKET_TZ, dateToZonedInput } from "@/lib/time";

const local = (h: number) => dateToZonedInput(new Date(Date.now() + h * 3600000), MARKET_TZ);
let db: Db;

async function expectCode(p: Promise<unknown>, code: string) {
  try { await p; } catch (err) {
    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).code).toBe(code);
    return;
  }
  throw new Error(`Expected DomainError ${code}`);
}

beforeAll(async () => {
  ({ db } = await freshDb());
});

describe("location check", () => {
  it("tells live deals, launched-but-quiet and not-launched towns apart", async () => {
    const dracut = await resolveLocation(db, "01826");
    expect(dracut).toMatchObject({ town: "Dracut", state: "MA", status: "active", key: "MA:dracut" });
    expect(dracut!.liveDeals).toBeGreaterThan(0);

    const wakefield = await resolveLocation(db, "Wakefield, MA");
    expect(wakefield).toMatchObject({ town: "Wakefield", state: "MA", status: "supported", liveDeals: 0, browseZip: "01880" });

    const worcester = await resolveLocation(db, "worcester massachusetts");
    expect(worcester).toMatchObject({ town: "Worcester", state: "MA", status: "not_launched", liveDeals: 0, browseZip: null });

    // A neighboring town that isn't launched is never told "we're here", even with launch areas a few miles away.
    const andover = await resolveLocation(db, "Andover, MA");
    expect(andover?.status === "supported").toBe(false);
    // Another ZIP of a launched city counts (Lowell 01851 is next to the Centralville launch area).
    expect(["01850", "01854"]).toContain((await resolveLocation(db, "01851"))?.browseZip);

    expect(await resolveLocation(db, "Notatown Anywhere")).toBeNull();
    expect(await resolveLocation(db, "00000")).toBeNull();
  });
});

describe("waitlist signups", () => {
  it("normalizes business names so variants count as one", () => {
    expect(normalizeBusinessName("Heav'nly Donuts, LLC")).toBe(normalizeBusinessName("heavnly donuts"));
    expect(normalizeBusinessName("The Brick & Mortar Co.")).toBe("brick and mortar");
  });

  it("requires consent and a real town", async () => {
    await expectCode(submitWaitlist(db, { email: "a@test.dev", location: "Worcester, MA", consent: false as true }), "invalid");
    await expectCode(submitWaitlist(db, { email: "not-an-email", location: "Worcester, MA", consent: true }), "invalid");
    await expectCode(submitWaitlist(db, { email: "a@test.dev", location: "Nowhere Town ZZ", consent: true }), "invalid_location");
  });

  it("merges repeat signups and never double-counts a request", async () => {
    const first = await submitWaitlist(db, {
      email: "Pat@Test.dev", firstName: "Pat", location: "Worcester, MA", interests: ["food-drink", "bogus"],
      businesses: [{ name: "Bean Counter Cafe" }, { name: "bean counter cafe!" }, { name: "Sole Grill", location: "Main St" }],
      consent: true, attribution: { utm_source: "tiktok", utm_campaign: "launch", evil: "x" },
    });
    expect(first.isNew).toBe(true);
    expect(first.interests).toEqual(["food-drink"]);
    expect(first.businesses).toHaveLength(2);
    expect(first.email).toBe("not_configured"); // no email provider in tests: nothing is pretended to be sent

    const again = await submitWaitlist(db, {
      email: "pat@test.dev", location: "01608", interests: ["shopping"], businesses: [{ name: "Bean Counter Café" }, { name: "Fresh Pages Books" }],
      consent: true, attribution: { utm_source: "facebook" },
    });
    expect(again.isNew).toBe(false);
    expect(again.signupId).toBe(first.signupId);
    expect([...again.interests].sort()).toEqual(["food-drink", "shopping"]);
    expect(again.businesses).toHaveLength(3);

    const [row] = await db.query<{ first_name: string; attribution: Record<string, string> }>(
      `select first_name, attribution from public.waitlist_signups where id = $1`, [first.signupId]);
    expect(row!.first_name).toBe("Pat"); // kept, not blanked
    expect(row!.attribution).toEqual({ utm_source: "tiktok", utm_campaign: "launch" }); // first touch, cleaned

    const other = await submitWaitlist(db, { email: "sam@test.dev", location: "Worcester", businesses: [{ name: "BEAN COUNTER CAFE" }], consent: true });
    expect(other.isNew).toBe(true);

    const dash = await getDemandDashboard(db, {});
    const bean = dash.businesses.find((b) => b.name === "Bean Counter Cafe");
    expect(bean?.requesters).toBe(2);
    expect(dash.totals.signups).toBe(2);
    expect(dash.byTown.find((t) => t.location_key === "MA:worcester")?.signups).toBe(2);
    expect(dash.categories.find((c) => c.slug === "food-drink")?.n).toBe(1);
    expect(dash.attribution.find((a) => a.source === "tiktok")?.n).toBe(1);

    const filtered = await getDemandDashboard(db, { category: "shopping" });
    expect(filtered.totals.signups).toBe(1);
    await setLeadStatus(db, bean!.id, "contacted");
    expect((await getDemandDashboard(db, {})).businesses.find((b) => b.id === bean!.id)?.status).toBe("contacted");
    await expectCode(setLeadStatus(db, bean!.id, "hacked"), "invalid");
  });

  it("records only known funnel events", async () => {
    await recordEvent(db, { name: "launch_page_view", sessionId: "abc12345xyz", props: { step: "location", "bad key": 1 } });
    await expectCode(recordEvent(db, { name: "drop_table" }), "invalid");
    const [e] = await db.query<{ props: Record<string, unknown> }>(`select props from public.analytics_events where name = 'launch_page_view'`);
    expect(e!.props).toEqual({ step: "location" });
  });

  it("emails requesters and nearby signups once when a real business goes live", async () => {
    const wake = await submitWaitlist(db, { email: "wendy@test.dev", location: "01880", businesses: [{ name: "Lakeside Bagels" }], consent: true });
    const nearby = await submitWaitlist(db, { email: "nick@test.dev", location: "Reading, MA", consent: true });
    const unsub = await submitWaitlist(db, { email: "uma@test.dev", location: "Wakefield, MA", consent: true });
    const url = new URL(waitlistUnsubscribeUrl(unsub.signupId));
    const target = verifyUnsubscribe(url.searchParams.get("s")!, url.searchParams.get("sig")!);
    expect(target).toEqual({ kind: "waitlist", signupId: unsub.signupId });
    await applyUnsubscribe(db, target!);

    const owner = await createUser(db, "lakeside@test.dev", "Lakeside Owner");
    const biz = await createBusiness(db, owner, { name: "Lakeside Bagels", category_slug: "food-drink", address_line: "1 Main St", city: "Wakefield", state: "MA", zip: "01880" });
    const deal = await saveDeal(db, owner, biz.id, { type: "surplus", title: "Bagel bag", images: [], original_price: 12, deal_price: 5, quantity_total: 5, starts_at: local(-1), ends_at: local(5) });
    await publishDeal(db, owner, deal.id);
    await dispatchNewDeal(db, deal.id);

    const [lead] = await db.query<{ status: string; business_id: string }>(`select status, business_id from public.business_leads where normalized_name = 'lakeside bagels'`);
    expect(lead).toEqual({ status: "live", business_id: biz.id });
    const mails = await db.query<{ kind: string; to_email: string; status: string }>(
      `select kind, to_email, status from public.email_outbox where kind like 'waitlist_%' and deal_id = $1 order by to_email`, [deal.id]);
    expect(mails).toEqual([
      { kind: "waitlist_first_deals", to_email: "nick@test.dev", status: "not_configured" },
      { kind: "waitlist_business_live", to_email: "wendy@test.dev", status: "not_configured" },
    ]);
    // Second time: nothing new (once per business, once per signup).
    const again = await dispatchWaitlistForDeal(db, deal.id);
    expect(again.requested + again.firstDeals).toBe(0);
    expect(wake.isNew && nearby.isNew).toBe(true);
  });
});
