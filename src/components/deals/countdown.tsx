"use client";
import { Timer } from "lucide-react";
import { useSecondNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

function split(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}
const pad = (n: number) => String(n).padStart(2, "0");

/** "2d 04:12:33", "04:12:33" or "12:33". */
export function clockText(ms: number) {
  const t = split(ms);
  if (t.d) return `${t.d}d ${pad(t.h)}:${pad(t.m)}:${pad(t.s)}`;
  if (t.h) return `${pad(t.h)}:${pad(t.m)}:${pad(t.s)}`;
  return `${pad(t.m)}:${pad(t.s)}`;
}

/** Red under 3 hours, bright green under a day, dark otherwise. */
function tone(ms: number) {
  if (ms < 3 * 3600000) return "urgent" as const;
  if (ms < 24 * 3600000) return "soon" as const;
  return "calm" as const;
}

/** Ticking pill for deal cards. Renders nothing once the time has passed. */
export function CountdownPill({ to, serverNow, label, className }: { to: string; serverNow?: number; label?: string; className?: string }) {
  const now = useSecondNow(serverNow ?? null);
  const ms = new Date(to).getTime() - (now ?? 0);
  if (now != null && ms <= 0) return null;
  const t = now == null ? "calm" : tone(ms);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-display text-[12px] font-extrabold tabular shadow-sm backdrop-blur-md",
        t === "urgent" ? "bg-[#ff3b30] text-white" : t === "soon" ? "bg-lime text-ink" : "bg-ink/80 text-lime",
        className,
      )}
      aria-label={now == null ? undefined : `${label ?? "Ends in"} ${clockText(ms)}`}
    >
      {t === "urgent" ? <span className="size-1.5 animate-pulse rounded-full bg-white" aria-hidden /> : <Timer className="size-3.5" aria-hidden />}
      {label ? <span className="font-sans font-bold">{label}</span> : null}
      <span aria-hidden={now != null}>{now == null ? "--:--:--" : clockText(ms)}</span>
    </span>
  );
}

/** Big countdown for the deal page: DAYS · HRS · MIN · SEC tiles. */
export function CountdownTiles({ to, serverNow, label = "Deal ends in", className }: { to: string; serverNow?: number; label?: string; className?: string }) {
  const now = useSecondNow(serverNow ?? null);
  const ms = new Date(to).getTime() - (now ?? new Date(to).getTime());
  if (now != null && ms <= 0) return null;
  const t = split(ms);
  const urgent = now != null && tone(ms) === "urgent";
  const all: [number, string][] = [[t.d, t.d === 1 ? "day" : "days"], [t.h, "hrs"], [t.m, "min"], [t.s, "sec"]];
  // Under a day: drop the "00 days" tile.
  const tiles = now != null && t.d === 0 ? all.slice(1) : all;
  return (
    <div className={cn("rounded-2xl p-4", urgent ? "bg-[#ff3b30] text-white" : "bg-ink text-white", className)} role="timer" aria-label={now == null ? label : `${label} ${clockText(ms)}`}>
      <p className={cn("flex items-center gap-1.5 text-xs font-bold tracking-wide uppercase", urgent ? "text-white" : "text-lime")}>
        {urgent ? <span className="size-2 animate-pulse rounded-full bg-white" aria-hidden /> : <Timer className="size-4" aria-hidden />}
        {urgent ? `Hurry · ${label.toLowerCase()}` : label}
      </p>
      <div className={cn("mt-2.5 grid gap-2", tiles.length === 4 ? "grid-cols-4" : "grid-cols-3")} aria-hidden>
        {tiles.map(([n, unit]) => (
          <div key={unit} className={cn("rounded-xl py-2 text-center", urgent ? "bg-white/15" : "bg-white/10")}>
            <p className="font-display text-[28px] leading-none font-extrabold tabular sm:text-[32px]">{now == null ? "--" : pad(n)}</p>
            <p className={cn("mt-1 text-[11px] font-semibold uppercase", urgent ? "text-white/85" : "text-white/60")}>{unit}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
