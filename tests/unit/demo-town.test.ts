import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/types";
import { freshDb, createUser } from "../support/db";
import { listLaunchAreas, listLiveDeals } from "@/server/services/discovery";
import { claimDeal } from "@/server/services/claims";
import { createBusiness, publishDeal, saveDeal, updateBusiness } from "@/server/services/merchant";
import { resolveLocation, dispatchWaitlistForDeal } from "@/server/services/waitlist";
import { DomainError } from "@/server/services/common";
import { DEMO_TOWN } from "@/lib/markets";
import { MARKET_TZ, dateToZonedInput } from "@/lib/time";

const local = (h: number) => dateToZonedInput(new Date(Date.now() + h * 3600000), MARKET_TZ);
const DRACUT = { lat: 42.6708, lng: -71.3028 };
let db: Db;

beforeAll(async () => {
  ({ db } = await freshDb());
});

describe("demo town", () => {
  it("is hidden from the town picker and /launch search", async () => {
    expect((await listLaunchAreas(db)).some((a) => a.zip === DEMO_TOWN.zip)).toBe(false);
    expect((await listLaunchAreas(db, { includeDemo: true })).some((a) => a.zip === DEMO_TOWN.zip)).toBe(true);
    expect(await resolveLocation(db, "00000")).toBeNull();
    expect(await resolveLocation(db, "Willowbrook Falls, MA")).toBeNull();
  });

  it("runs real deals that customers can claim, labeled demo and never shown near real towns", async () => {
    const owner = await createUser(db, "demo-owner@test.dev", "Demo Owner");
    const base = { category_slug: "food-drink", city: "Willowbrook Falls", state: "MA", zip: DEMO_TOWN.zip } as const;
    const a = await createBusiness(db, owner, { ...base, name: "Willowbrook Bakery", address_line: "1 Mill St" });
    const b = await createBusiness(db, owner, { ...base, name: "Falls Coffee", address_line: "2 Mill St" }); // one owner, many demo businesses
    expect(a.id && b.id).toBeTruthy();
    const deal = await saveDeal(db, owner, a.id, { type: "surplus", title: "Demo pastry box", images: [], original_price: 12, deal_price: 5, quantity_total: 3, starts_at: local(-1), ends_at: local(24) });
    await publishDeal(db, owner, deal.id);

    const inDemo = await listLiveDeals(db, DEMO_TOWN, { radiusMiles: 10 }, null);
    expect(inDemo.find((d) => d.id === deal.id)?.is_demo).toBe(true);
    const nearDracut = await listLiveDeals(db, DRACUT, { radiusMiles: 25 }, null);
    expect(nearDracut.some((d) => d.is_demo)).toBe(false);

    const customer = await createUser(db, "demo-customer@test.dev", "Demo Customer");
    const { claimId } = await claimDeal(db, customer, deal.id, null);
    expect(claimId).toBeTruthy();
    expect((await dispatchWaitlistForDeal(db, deal.id)).requested).toBe(0);

    // Demo businesses stay in the demo town.
    await expect(updateBusiness(db, owner, a.id, { ...base, name: "Willowbrook Bakery", address_line: "1 Mill St", city: "Dracut", zip: "01826" })).rejects.toBeInstanceOf(DomainError);
  });
});
