"use client";
import { useEffect } from "react";

/**
 * Supabase's reset email can land on any page (usually the home page) with the recovery session or an
 * error in the URL fragment. Servers never see fragments, so pass it on to the right page from here.
 */
export function RecoveryForwarder() {
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.length < 2 || window.location.pathname === "/reset-password") return;
    const params = new URLSearchParams(hash.slice(1));
    if (params.get("type") === "recovery" && params.get("access_token")) {
      window.location.replace(`/reset-password${hash}`);
    } else if (params.get("error_code") || params.get("error_description")) {
      window.location.replace("/forgot-password?error=link");
    }
  }, []);
  return null;
}
