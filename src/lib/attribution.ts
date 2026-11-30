"use client";

import { trackEventAction } from "@/app/actions/waitlist";

/**
 * Browser-side helpers for the launch funnel: first-touch attribution (utm_* and referrer) kept
 * for the whole visit, a random per-visit session id, and fire-and-forget first-party events.
 */
const ATTR_KEY = "fc_attr";
const SID_KEY = "fc_sid";
const UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"] as const;

function store(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Saves utm_* from the current URL (first touch wins) and the referrer. Call on landing pages. */
export function captureAttribution() {
  if (typeof window === "undefined") return;
  const s = store();
  if (!s || s.getItem(ATTR_KEY)) return;
  const params = new URLSearchParams(window.location.search);
  const out: Record<string, string> = {};
  for (const k of UTM) {
    const v = params.get(k);
    if (v) out[k] = v.slice(0, 200);
  }
  if (document.referrer && !document.referrer.startsWith(window.location.origin)) out.referrer = document.referrer.slice(0, 200);
  out.landing = window.location.pathname.slice(0, 200);
  s.setItem(ATTR_KEY, JSON.stringify(out));
}

export function getAttribution(): Record<string, string> {
  try {
    return JSON.parse(store()?.getItem(ATTR_KEY) ?? "{}");
  } catch {
    return {};
  }
}

/** utm_* to carry along on internal links, so attribution survives navigation. */
export function utmQuery(): Record<string, string> {
  const a = getAttribution();
  const out: Record<string, string> = {};
  for (const k of UTM) if (a[k]) out[k] = a[k]!;
  return out;
}

export function sessionId(): string {
  const s = store();
  let id = s?.getItem(SID_KEY);
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
    s?.setItem(SID_KEY, id);
  }
  return id;
}

export function track(name: string, props: Record<string, string | number | boolean> = {}, locationKey?: string | null) {
  try {
    void trackEventAction({ name, sessionId: sessionId(), locationKey: locationKey ?? undefined, props, attribution: getAttribution() });
  } catch {
    // never block the page
  }
}
