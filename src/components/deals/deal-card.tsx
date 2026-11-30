import Link from "next/link";
import { Clock3, MapPin } from "lucide-react";
import type { DealCard as Deal } from "@/server/services/discovery";
import { DEAL_TYPE_META, priceDisplay } from "@/lib/deals";
import { cn, formatDistance } from "@/lib/utils";
import { SmartImage } from "../smart-image";
import { FavoriteButton } from "./favorite-button";
import { availabilityLabel } from "./deal-labels";
import { CountdownInline } from "./countdown";

export function DealCard({
  deal,
  signedIn,
  className,
  priority,
  size = "default",
  href,
  preview = false,
  now,
}: {
  deal: Deal;
  signedIn: boolean;
  className?: string;
  priority?: boolean;
  size?: "default" | "rail";
  /** Defaults to the deal page. */
  href?: string;
  /** On a private preview page: no saving. */
  preview?: boolean;
  /** Server render time, so the countdown renders on the server too (pass requestTime()). */
  now?: number;
}) {
  const price = priceDisplay(deal);
  const distance = formatDistance(deal.distance_miles);
  const left = deal.quantity_total == null ? null : deal.quantity_total - deal.claimed_count;
  const countdownTo = deal.type === "appointment" ? deal.next_slot_at : left != null && left <= 0 ? null : deal.ends_at;
  return (
    <Link
      href={href ?? `/deals/${deal.id}`}
      className={cn("group block rounded-[var(--radius-card)] outline-offset-4", size === "rail" && "w-[78vw] max-w-[300px] shrink-0 snap-start sm:w-[290px]", className)}
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-[var(--radius-card)] bg-mist">
        <SmartImage
          src={deal.images[0] ?? deal.business_cover}
          alt={deal.title}
          priority={priority}
          sizes="(max-width: 640px) 80vw, (max-width: 1024px) 45vw, 300px"
          fallbackLabel={deal.business_name}
          className="transition-transform duration-500 group-hover:scale-[1.03]"
        />
        <div className="absolute top-3 right-14 left-3 flex flex-wrap gap-1.5">
          <span className="rounded-full bg-lime px-2.5 py-1 font-display text-[12px] font-extrabold tracking-wide text-ink shadow-sm">{price.badge}</span>
          {deal.is_example && !preview ? <span className="rounded-full bg-white px-2.5 py-1 text-[12px] font-extrabold tracking-wide text-ink shadow-sm">{deal.is_sample ? "Sample" : "Example"}</span> : null}
          {deal.is_demo ? <span className="rounded-full bg-white px-2.5 py-1 text-[12px] font-extrabold tracking-wide text-ink shadow-sm">Demo</span> : null}
        </div>
        {preview || deal.is_example ? null : <FavoriteButton dealId={deal.id} initial={deal.is_favorite} signedIn={signedIn} className="absolute top-2.5 right-2.5" />}
        <span className="absolute bottom-3 left-3 rounded-full bg-ink/75 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
          {DEAL_TYPE_META[deal.type].short}
        </span>
      </div>
      <div className="px-0.5 pt-3">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-muted">
          <span className="truncate">{deal.business_name}</span>
          {distance ? (
            <>
              <span aria-hidden>·</span>
              <span className="flex shrink-0 items-center gap-0.5">
                <MapPin className="size-3" aria-hidden />
                {distance}
              </span>
            </>
          ) : null}
        </div>
        <h3 className="mt-0.5 line-clamp-1 text-[16px] font-bold tracking-tight text-ink">{deal.title}</h3>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="font-display text-[18px] font-extrabold text-ink tabular">{price.headline}</span>
          {price.original ? <span className="font-display text-sm text-muted tabular line-through decoration-muted/60">{price.original}</span> : null}
          {price.variable ? <span className="text-sm text-muted">your bill</span> : null}
        </div>
        <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
          {countdownTo ? (
            <>
              <CountdownInline to={new Date(countdownTo).toISOString()} serverNow={now} label={deal.type === "appointment" ? "Slot in" : "Ends in"} />
              <span aria-hidden>·</span>
            </>
          ) : (
            <Clock3 className="size-3.5 shrink-0" aria-hidden />
          )}
          <span className="truncate">{availabilityLabel(deal)}</span>
        </div>
      </div>
    </Link>
  );
}
