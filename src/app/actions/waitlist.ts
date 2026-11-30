"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db";
import { clientKey, requireAdmin } from "@/server/auth";
import { run } from "@/server/action";
import { DomainError, rateLimit } from "@/server/services/common";
import { recordEvent, resolveLocation, setLeadStatus, submitWaitlist, type SignupInput } from "@/server/services/waitlist";

/** What's true in the town a visitor typed: live deals, launched but quiet, or not launched yet. */
export async function checkLocationAction(input: string) {
  return run(async () => {
    const db = await getDb();
    if (!(await rateLimit(db, `launch-loc:${await clientKey()}`, 60, 3600))) {
      throw new DomainError("rate_limited", "Too many searches. Try again in a little while.");
    }
    const loc = await resolveLocation(db, String(input ?? "").slice(0, 100));
    if (!loc) throw new DomainError("invalid_location", "We couldn't find that town. Try a 5-digit ZIP code.");
    return { location: loc };
  });
}

/** Join (or update) the waitlist. No account or password. `website` is a honeypot that people never fill in. */
export async function joinWaitlistAction(input: SignupInput & { website?: string }) {
  return run(async () => {
    const db = await getDb();
    if (input?.website) throw new DomainError("invalid", "Something went wrong. Please try again.");
    const ip = await clientKey();
    const email = String(input?.email ?? "").trim().toLowerCase().slice(0, 254);
    if (!(await rateLimit(db, `waitlist-ip:${ip}`, 20, 3600)) || (email && !(await rateLimit(db, `waitlist-email:${email}`, 8, 3600)))) {
      throw new DomainError("rate_limited", "Too many signups from here. Try again in a little while.");
    }
    const result = await submitWaitlist(db, input);
    return { result };
  });
}

/** First-party funnel events from the launch page and empty marketplace. Never blocks the page. */
export async function trackEventAction(e: { name: string; sessionId?: string; locationKey?: string; props?: Record<string, unknown>; attribution?: Record<string, unknown> }) {
  try {
    const db = await getDb();
    if (!(await rateLimit(db, `events:${await clientKey()}`, 300, 3600))) return { ok: true as const };
    await recordEvent(db, e ?? { name: "" });
  } catch {
    // Analytics must never break the page.
  }
  return { ok: true as const };
}

/** Admin: business recruitment status for a requested business. */
export async function setLeadStatusAction(leadId: string, status: string) {
  return run(async () => {
    await requireAdmin();
    await setLeadStatus(await getDb(), leadId, status);
    revalidatePath("/admin/demand");
    return {};
  });
}
