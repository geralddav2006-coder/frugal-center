import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/brand";
import { LaunchFlow } from "@/components/launch/launch-flow";
import { HolidayRibbon } from "@/components/holiday/holiday";

export const metadata: Metadata = {
  title: "Bring Frugal Center to your town",
  description: "Get notified when local businesses offer discounts on surplus products, last-minute appointments, and slow hours.",
};

const STEPS = ["interests", "businesses", "email", "done"] as const;

/** Public launch page: find deals near you, or join your town's waitlist and request businesses. */
export default async function LaunchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const loc = typeof sp.loc === "string" ? sp.loc.slice(0, 100) : null;
  const step = STEPS.includes(sp.step as (typeof STEPS)[number]) ? (sp.step as (typeof STEPS)[number]) : null;
  return (
    <div className="flex min-h-dvh flex-col bg-white">
      <HolidayRibbon />
      <header className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
        <Logo />
        <Link href="/" className="rounded-full px-3 py-2 text-sm font-semibold text-muted hover:bg-mist hover:text-ink">Explore Deals</Link>
      </header>
      <main className="flex-1">
        <Suspense>
          <LaunchFlow initialQuery={loc} initialStep={step} from={typeof sp.from === "string" ? sp.from.slice(0, 30) : null} />
        </Suspense>
      </main>
      <footer className="border-t border-line py-6 text-center text-sm text-muted">
        <Link href="/" className="font-semibold hover:text-ink">Explore deals</Link>
        <span className="mx-2" aria-hidden>·</span>
        <Link href="/for-business" className="font-semibold hover:text-ink">For businesses</Link>
      </footer>
    </div>
  );
}
