import { MARKET_TZ } from "@/lib/time";

/**
 * Christmas theme: on from Nov 15 through Dec 31 (Massachusetts time), off the rest of the year.
 * It turns itself off; to force it either way, change this function.
 */
export function isChristmasSeason(now: Date = new Date()): boolean {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: MARKET_TZ, month: "numeric", day: "numeric" }).formatToParts(now).map((x) => [x.type, x.value]),
  );
  const month = Number(p.month), day = Number(p.day);
  return (month === 11 && day >= 15) || month === 12;
}
