import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getViewer, RECOVERY_COOKIE } from "@/server/auth";
import { integrations } from "@/server/env";
import { HashReset, ResetForm } from "./form";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (token) return <ResetForm token={token} />;
  // Supabase's code-style link already signed this browser in.
  if (integrations.supabase && (await cookies()).get(RECOVERY_COOKIE) && (await getViewer())) return <ResetForm token="" />;
  // Otherwise the link may carry the recovery session in the URL fragment, which only the browser can read.
  return <HashReset />;
}
