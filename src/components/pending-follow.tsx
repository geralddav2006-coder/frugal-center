"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { toggleFollowAction } from "@/app/actions/customer";

const KEY = "fc_pending_follow";
const MAX_AGE_MS = 24 * 3600000;

/** Remembers a Follow tapped while signed out, so it goes through once they've signed up or signed in. */
export function rememberPendingFollow(businessId: string, businessName: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ id: businessId, name: businessName, at: Date.now() }));
  } catch {}
}

function takePendingFollow(): { id: string; name: string } | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    localStorage.removeItem(KEY);
    const p = JSON.parse(raw) as { id?: unknown; name?: unknown; at?: unknown };
    if (typeof p.id !== "string" || typeof p.name !== "string" || typeof p.at !== "number" || Date.now() - p.at > MAX_AGE_MS) return null;
    return { id: p.id, name: p.name };
  } catch {
    return null;
  }
}

/** Mounted in the marketplace layout: finishes a Follow that was tapped before signing in. */
export function PendingFollow({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!signedIn) return;
    const p = takePendingFollow();
    if (!p) return;
    toggleFollowAction(p.id, true).then((res) => {
      if (!res.ok) return;
      toast.success(`You're following ${p.name}. We'll tell you when they post a deal.`);
      router.refresh();
    });
  }, [signedIn, router]);
  return null;
}
