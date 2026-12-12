import { NextResponse, type NextRequest } from "next/server";
import { integrations } from "@/server/env";

const RECOVERY_COOKIE = "fc_recovery"; // keep in sync with server/auth.ts

/** Supabase OAuth / email-confirmation / password-reset callback: exchanges the code for a session cookie. */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const nextParam = url.searchParams.get("next") ?? "/";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";
  const isReset = next.startsWith("/reset-password");
  if (integrations.supabase && code) {
    const { supabaseServer } = await import("@/server/supabase");
    const sb = await supabaseServer();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) {
      const res = NextResponse.redirect(new URL(next, url.origin));
      if (isReset) res.cookies.set(RECOVERY_COOKIE, "1", { httpOnly: true, sameSite: "lax", secure: url.protocol === "https:", maxAge: 15 * 60, path: "/" });
      return res;
    }
  }
  // Reset links only work in the browser they were requested from; send people back to ask again.
  return NextResponse.redirect(new URL(isReset ? "/forgot-password?error=link" : "/login?error=auth", url.origin));
}
