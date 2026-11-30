import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { MARKETS, milesBetween } from "@/lib/markets";

/** A US town (or one of its ZIP codes) with approximate coordinates. Data: GeoNames, see src/data/README.md. */
export interface Place {
  town: string;
  state: string;
  zip: string | null;
  lat: number;
  lng: number;
}

interface Row { zip: string; town: string; state: string; lat: number; lng: number }

let cache: { byZip: Map<string, Row>; byTown: Map<string, Row[]> } | null = null;

export const normalizeTown = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\bst\.?\s/g, "saint ").replace(/[^a-z0-9]+/g, " ").trim();

function load() {
  if (cache) return cache;
  const raw = readFileSync(path.join(process.cwd(), "src", "data", "us-zips.tsv"), "utf8");
  const byZip = new Map<string, Row>();
  const byTown = new Map<string, Row[]>();
  for (const line of raw.split("\n")) {
    const [zip, town, state, lat, lng] = line.split("\t");
    if (!zip || !town || !state) continue;
    const row = { zip, town, state, lat: Number(lat), lng: Number(lng) };
    byZip.set(zip, row);
    const key = normalizeTown(town);
    const list = byTown.get(key);
    if (list) list.push(row);
    else byTown.set(key, [row]);
  }
  cache = { byZip, byTown };
  return cache;
}

const STATES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT",
  delaware: "DE", "district of columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL",
  indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT",
  nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY",
  "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA",
  "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT",
  vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
};
const CODES = new Set(Object.values(STATES));

function nearestToMarkets(p: { lat: number; lng: number }) {
  return Math.min(...MARKETS.map((m) => milesBetween(p, m)));
}

/** "01940", "01940-1234", "Lynnfield", "Lynnfield, MA", "lynnfield massachusetts". Null if not a US place we know. */
export function findPlace(input: string): Place | null {
  const q = input.trim().slice(0, 100);
  if (!q) return null;
  const { byZip, byTown } = load();

  const zip = q.match(/^(\d{5})(?:-\d{4})?$/)?.[1];
  if (zip) {
    const r = byZip.get(zip);
    return r ? { town: r.town, state: r.state, zip: r.zip, lat: r.lat, lng: r.lng } : null;
  }

  // Split off a trailing state ("…, MA", "… Massachusetts").
  let name = q.replace(/,/g, " ").replace(/\s+/g, " ").trim();
  let state: string | null = null;
  const lower = name.toLowerCase();
  for (const [full, code] of Object.entries(STATES)) {
    if (lower.endsWith(` ${full}`)) { state = code; name = name.slice(0, -full.length - 1); break; }
  }
  if (!state) {
    const m = name.match(/^(.*\S)\s+([A-Za-z]{2})$/);
    if (m && CODES.has(m[2]!.toUpperCase())) { state = m[2]!.toUpperCase(); name = m[1]!; }
  }
  const rows = byTown.get(normalizeTown(name));
  if (!rows?.length) return null;
  const candidates = state ? rows.filter((r) => r.state === state) : rows;
  if (!candidates.length) return null;

  // Same town name in several states: the one nearest where Frugal Center operates.
  const byState = new Map<string, Row[]>();
  for (const r of candidates) byState.set(r.state, [...(byState.get(r.state) ?? []), r]);
  const groups = [...byState.values()].map((g) => ({
    rows: g,
    lat: g.reduce((s, r) => s + r.lat, 0) / g.length,
    lng: g.reduce((s, r) => s + r.lng, 0) / g.length,
  }));
  groups.sort((a, b) => nearestToMarkets(a) - nearestToMarkets(b));
  const best = groups[0]!;
  return {
    town: best.rows[0]!.town,
    state: best.rows[0]!.state,
    zip: best.rows.length === 1 ? best.rows[0]!.zip : null,
    lat: best.lat,
    lng: best.lng,
  };
}

/** Normalized town identifier, e.g. "MA:lynnfield". */
export function placeKey(p: { town: string; state: string }) {
  return `${p.state}:${normalizeTown(p.town).replace(/ /g, "-").slice(0, 80)}`;
}

/** The ZIP code closest to a point (for a GPS location), or null when nothing is within ~15 miles. */
export function nearestZip(p: { lat: number; lng: number }): Place | null {
  const { byZip } = load();
  let best: Row | null = null;
  let bestMiles = Infinity;
  for (const r of byZip.values()) {
    if (Math.abs(r.lat - p.lat) > 0.3 || Math.abs(r.lng - p.lng) > 0.4) continue;
    const m = milesBetween(p, r);
    if (m < bestMiles) { bestMiles = m; best = r; }
  }
  return best && bestMiles <= 15 ? { town: best.town, state: best.state, zip: best.zip, lat: best.lat, lng: best.lng } : null;
}
