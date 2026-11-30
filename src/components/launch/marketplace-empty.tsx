"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Bell, MapPin, Store } from "lucide-react";
import { captureAttribution, track } from "@/lib/attribution";
import { Button } from "@/components/ui/button";

/**
 * Shown instead of an empty feed. Honest about why it's empty:
 * - not_launched: Frugal Center isn't in this area yet, so invite them to bring it here;
 * - supported: it's launched here but nothing is live right now, so offer deal alerts.
 * Both lead to /launch with the location filled in; "Request a Business" opens that step directly.
 */
export function MarketplaceEmptyState({
  status,
  locationQuery,
  page,
}: {
  status: "supported" | "not_launched";
  /** A ZIP or "Town, ST" for /launch to prefill. */
  locationQuery: string | null;
  page: "home" | "explore";
}) {
  // First-touch utm_* are kept for the visit (sessionStorage), so /launch still has them.
  useEffect(() => captureAttribution(), []);
  const href = (step?: string) => {
    const q = new URLSearchParams({ ...(locationQuery ? { loc: locationQuery } : {}), ...(step ? { step } : {}), from: `empty_${page}` });
    return `/launch?${q.toString()}`;
  };
  const supported = status === "supported";
  const click = (cta: string) => track("empty_marketplace_cta_clicked", { cta, status, page });

  return (
    <section className="mx-auto max-w-xl rounded-[28px] border border-line bg-white px-6 py-10 text-center sm:px-10 sm:py-12" aria-labelledby="empty-market-h">
      <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-lime-soft" aria-hidden>
        {supported ? <Bell className="size-6 text-lime-ink" /> : <MapPin className="size-6 text-lime-ink" />}
      </div>
      <h2 id="empty-market-h" className="mt-5 text-[26px] leading-tight font-extrabold sm:text-3xl">
        {supported ? "No deals available right now." : "Deals aren't here yet. Let's change that."}
      </h2>
      <p className="mx-auto mt-3 max-w-md text-[16px] leading-relaxed text-muted">
        {supported
          ? "Follow your favorite businesses or get notified when new local discounts drop."
          : "Tell us which local businesses you'd love discounts from, and we'll notify you when deals become available."}
      </p>
      <div className="mt-7 flex flex-col items-stretch gap-3 sm:flex-row sm:justify-center">
        <Button asChild variant="lime" size="lg">
          <Link href={href(supported ? "interests" : undefined)} onClick={() => click(supported ? "get_deal_alerts" : "bring_to_my_town")}>
            {supported ? <><Bell /> Get Deal Alerts</> : "Bring Frugal Center to My Town"}
          </Link>
        </Button>
        <Button asChild variant="outline" size="lg">
          <Link href={href("businesses")} onClick={() => click("request_business")}><Store /> Request a Business</Link>
        </Button>
      </div>
    </section>
  );
}
