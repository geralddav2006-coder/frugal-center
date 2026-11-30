import Link from "next/link";
import { UserPlus } from "lucide-react";
import type { FollowSuggestion } from "@/server/services/engagement";
import { categoryName } from "@/lib/deals";
import { formatDistance } from "@/lib/utils";
import { BusinessAvatar } from "@/components/business-avatar";
import { FollowButton } from "@/components/follow-button";
import { SmartImage } from "@/components/smart-image";
import { DealRail } from "@/components/deals/deal-rail";

/** One-tap follow cards for nearby businesses the viewer doesn't follow yet. */
export function FollowRail({ businesses, signedIn, title = "Follow Local Spots" }: { businesses: FollowSuggestion[]; signedIn: boolean; title?: string }) {
  if (!businesses.length) return null;
  return (
    <DealRail title={title} subtitle="One tap, and we'll tell you the moment they post a deal" href={signedIn ? "/following" : undefined} icon={<UserPlus className="size-5" aria-hidden />}>
      {businesses.map((b) => (
        <FollowCard key={b.id} b={b} signedIn={signedIn} />
      ))}
    </DealRail>
  );
}

export function FollowCard({ b, signedIn, className }: { b: FollowSuggestion; signedIn: boolean; className?: string }) {
  const distance = formatDistance(b.distance_miles);
  return (
    <div className={className ?? "w-[200px] shrink-0 snap-start overflow-hidden rounded-[var(--radius-card)] border border-line bg-white"}>
      <Link href={`/business/${b.slug}`} className="relative block h-20 bg-mist">
        <SmartImage src={b.cover_url} alt="" sizes="200px" />
      </Link>
      <div className="px-3.5 pb-3.5">
        <Link href={`/business/${b.slug}`} className="-mt-6 block">
          <BusinessAvatar name={b.name} src={b.logo_url} className="size-12 ring-4 ring-white" />
          <p className="mt-2 truncate font-bold">{b.name}</p>
        </Link>
        <p className="truncate text-xs text-muted">{categoryName(b.category_slug)}{distance ? ` · ${distance}` : ""}</p>
        <p className={b.live_deals ? "mt-0.5 text-xs font-bold text-lime-ink" : "mt-0.5 text-xs text-muted"}>
          {b.live_deals ? <><span className="font-display">{b.live_deals}</span> {b.live_deals === 1 ? "live deal" : "live deals"} now</> : b.followers ? <><span className="font-display">{b.followers}</span> {b.followers === 1 ? "follower" : "followers"}</> : "New on Frugal Center"}
        </p>
        <FollowButton businessId={b.id} businessName={b.name} initial={false} signedIn={signedIn} size="sm" variant="lime" className="mt-3 w-full" />
      </div>
    </div>
  );
}
