import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { MobileTabBar } from "@/components/layout/mobile-tab-bar";
import { DemoBanner } from "@/components/layout/demo-banner";
import { DemoTownBanner } from "@/components/layout/demo-town-banner";
import { isDemo } from "@/server/env";
import { getViewer } from "@/server/auth";
import { getViewerLocation, inDemoTown } from "@/server/location";
import { PendingFollow } from "@/components/pending-follow";
import { HolidayRibbon } from "@/components/holiday/holiday";

export default async function MarketLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  const loc = await getViewerLocation(viewer);
  return (
    <>
      <HolidayRibbon />
      {isDemo ? <DemoBanner /> : null}
      {inDemoTown(loc.lat, loc.lng) ? <DemoTownBanner town={loc.label} /> : null}
      <SiteHeader />
      <main className="min-h-[60dvh]">{children}</main>
      <SiteFooter />
      <MobileTabBar />
      <PendingFollow signedIn={!!viewer} />
    </>
  );
}
