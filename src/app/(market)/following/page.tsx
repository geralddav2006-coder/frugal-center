import type { Metadata } from "next";
import Link from "next/link";
import { Heart, Store } from "lucide-react";
import { getViewer } from "@/server/auth";
import { getDb } from "@/server/db";
import { getViewerLocation } from "@/server/location";
import { listFollowSuggestions, listFollowing } from "@/server/services/engagement";
import { FollowCard } from "@/components/home/follow-rail";
import { categoryName } from "@/lib/deals";
import { BusinessAvatar } from "@/components/business-avatar";
import { FollowButton } from "@/components/follow-button";
import { NotifyToggle } from "./notify-toggle";

export const metadata: Metadata = { title: "Following" };

export default async function FollowingPage() {
  const viewer = await getViewer();
  const db = await getDb();
  const loc = await getViewerLocation(viewer);
  // Signed out: still show who's nearby, with one-tap Follow (it finishes after they sign up).
  const [following, suggested] = await Promise.all([
    viewer ? listFollowing(db, viewer.id) : Promise.resolve([]),
    listFollowSuggestions(db, loc, loc.radius, viewer?.id ?? null, 12),
  ]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
      <h1 className="text-3xl font-extrabold">Following</h1>
      <p className="mt-1 text-muted">Get notified the moment your favorite places post a deal.{viewer ? <> <Link href="/profile#notifications" className="font-semibold text-ink underline-offset-4 hover:underline">Notification settings</Link></> : null}</p>

      {following.length ? (
        <ul className="mt-6 grid gap-3">
          {following.map((b) => (
            <li key={b.business_id} className="flex flex-wrap items-center gap-4 rounded-[var(--radius-card)] border border-line p-4">
              <Link href={`/business/${b.slug}`} className="flex min-w-0 flex-1 items-center gap-4">
                <BusinessAvatar name={b.name} src={b.logo_url} className="size-14 text-lg" />
                <div className="min-w-0">
                  <p className="truncate font-bold">{b.name}</p>
                  <p className="truncate text-sm text-muted">{categoryName(b.category_slug)}{b.neighborhood ? ` · ${b.neighborhood}` : ""}</p>
                  <p className={b.live_deals ? "text-sm font-semibold text-lime-ink" : "text-sm text-muted"}>
                    {b.live_deals ? <><span className="font-display">{b.live_deals}</span> {b.live_deals === 1 ? "live deal" : "live deals"}</> : "No live deals right now"}
                  </p>
                </div>
              </Link>
              <div className="flex items-center gap-3">
                <NotifyToggle businessId={b.business_id} name={b.name} initial={b.notify} />
                <FollowButton businessId={b.business_id} businessName={b.name} initial signedIn size="sm" />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-6 flex items-start gap-3 rounded-[var(--radius-card)] bg-lime-soft p-4">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-lime"><Heart className="size-5" aria-hidden /></div>
          <div className="min-w-0 flex-1 text-[15px]">
            <p>
              <strong className="font-extrabold">{viewer ? "You're not following anyone yet." : "Follow the places you love."}</strong>{" "}
              <span className="text-ink/75">{viewer ? "Tap Follow below and we'll tell you when they post new deals." : "Tap Follow below. It takes a free account, and we'll tell you the moment they post a deal."}</span>
            </p>
            {viewer ? null : <Link href="/login?next=/following" className="mt-1.5 inline-block text-sm font-bold underline underline-offset-4">I have an account</Link>}
          </div>
        </div>
      )}

      {suggested.length ? (
        <section className={following.length ? "mt-12" : "mt-8"}>
          <h2 className="flex items-center gap-2 text-xl font-extrabold"><Store className="size-5" aria-hidden /> Near {loc.label}</h2>
          <p className="mt-0.5 text-sm text-muted">Businesses with live deals first</p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {suggested.map((b) => (
              <FollowCard key={b.id} b={b} signedIn={!!viewer} className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-white" />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
