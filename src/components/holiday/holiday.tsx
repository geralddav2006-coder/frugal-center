import Link from "next/link";
import { Gift, Snowflake } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Christmas decorations. Each renders only while <html data-season="christmas"> is set (see globals.css),
 * so pages can include them unconditionally.
 */

/** A little Santa hat that sits on the corner of the FC logo mark. */
export function HolidayHat({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 52" aria-hidden className={cn("holiday-only pointer-events-none absolute -top-[42%] -right-[30%] w-[78%] rotate-[22deg]", className)}>
      <path d="M8 40 C 14 18, 30 4, 50 8 C 46 18, 44 28, 48 40 Z" fill="#d7262e" />
      <path d="M38 8 C 46 4, 54 6, 58 14" stroke="#d7262e" strokeWidth="7" fill="none" strokeLinecap="round" />
      <circle cx="58" cy="17" r="6" fill="#ffffff" stroke="#e6e6e6" strokeWidth="1" />
      <rect x="2" y="37" width="52" height="12" rx="6" fill="#ffffff" stroke="#e6e6e6" strokeWidth="1" />
    </svg>
  );
}

/** Slim red ribbon across the top of customer-facing pages. */
export function HolidayRibbon({ href = "/explore", business = false }: { href?: string; business?: boolean }) {
  return (
    <div className="holiday-only holiday-ribbon relative overflow-hidden text-white">
      <Link href={href} className="relative mx-auto flex max-w-7xl items-center justify-center gap-2 px-4 py-2 text-center text-[13px] font-semibold">
        <Gift className="size-4 shrink-0 text-lime" aria-hidden />
        {business ? (
          <span><span className="hidden sm:inline">Holiday rush? </span><span className="font-extrabold">Post a Christmas deal</span><span className="hidden sm:inline"> and bring shoppers in</span>.</span>
        ) : (
          <span><span className="font-extrabold">Merry & frugal!</span> Holiday deals<span className="hidden sm:inline"> from local shops</span> near you.</span>
        )}
        <Snowflake className="hidden size-4 shrink-0 text-white/80 sm:block" aria-hidden />
      </Link>
    </div>
  );
}

// Fixed positions so the server and browser render identical markup.
const FLAKES = [
  [4, 0, 9, 3], [11, 3.2, 12, 4], [19, 1.4, 10, 2], [26, 5.1, 13, 3], [33, 2.3, 11, 4], [41, 0.7, 9, 2],
  [48, 4.4, 12, 3], [55, 1.9, 10, 5], [62, 6, 14, 2], [69, 2.8, 9, 3], [76, 0.3, 11, 4], [83, 3.9, 13, 2],
  [90, 1.1, 10, 3], [96, 5.5, 12, 4], [15, 7, 11, 2], [37, 8.2, 13, 3], [58, 7.6, 10, 2], [80, 8.8, 12, 3],
] as const;

/** Gentle snowfall behind a hero section. Off for people who prefer reduced motion. */
export function Snowfall({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("holiday-only snowfall pointer-events-none absolute inset-0 overflow-hidden", className)}>
      {FLAKES.map(([left, delay, duration, size], i) => (
        <span
          key={i}
          style={{ left: `${left}%`, animationDelay: `-${delay}s`, animationDuration: `${duration}s`, width: size * 2, height: size * 2 }}
        />
      ))}
    </div>
  );
}
