import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { getViewer, RECOVERY_COOKIE } from "@/server/auth";
import { integrations } from "@/server/env";
import { ResetForm } from "./form";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  // Either a token from our email, or Supabase's reset link already signed this browser in.
  const viaSession = !token && integrations.supabase && !!(await cookies()).get(RECOVERY_COOKIE) && !!(await getViewer());
  if (!token && !viaSession) {
    return (
      <div>
        <h1 className="text-[32px] leading-tight font-extrabold">Link expired</h1>
        <p className="mt-2 text-muted">This password reset link has expired or was already used. Ask for a new one and use it within an hour.</p>
        <Link href="/forgot-password" className="mt-7 inline-flex h-12 w-full items-center justify-center rounded-full bg-ink font-bold text-white">Send a new link</Link>
      </div>
    );
  }
  return <ResetForm token={token ?? ""} />;
}
