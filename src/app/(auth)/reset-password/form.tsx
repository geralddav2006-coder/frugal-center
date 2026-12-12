"use client";
import { startTransition, useActionState, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { resetPasswordAction } from "@/app/actions/auth";

type State = { ok: boolean; error?: string; code?: string } | null;

export function ResetForm({ token, accessToken = "", refreshToken = "" }: { token: string; accessToken?: string; refreshToken?: string }) {
  const [state, formAction, pending] = useActionState<State, FormData>(resetPasswordAction as never, null);
  const [show, setShow] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);
  const error = clientError ?? (state && !state.ok ? state.error : null);
  const expired = state && !state.ok && state.code === "expired";

  return (
    <div>
      <h1 className="text-[32px] leading-tight font-extrabold">Choose a new password</h1>
      <p className="mt-2 text-muted">Use at least 8 characters. You’ll be signed in right after.</p>
      <form
        className="mt-7 grid gap-4"
        noValidate
        onChange={() => setClientError(null)}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const password = String(data.get("password") ?? "");
          if (password.length < 8) return setClientError("Use at least 8 characters for your password.");
          if (password !== String(data.get("confirm") ?? "")) return setClientError("The two passwords don’t match.");
          data.delete("confirm");
          startTransition(() => formAction(data));
        }}
      >
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="access_token" value={accessToken} />
        <input type="hidden" name="refresh_token" value={refreshToken} />
        {/* Lets password managers save the new password under the right account. */}
        <input type="text" name="username" autoComplete="username" className="hidden" aria-hidden tabIndex={-1} readOnly />
        <Field label="New password" htmlFor="password">
          <div className="relative">
            <Input id="password" name="password" type={show ? "text" : "password"} autoComplete="new-password" required className="pr-12" />
            <button type="button" onClick={() => setShow(!show)} className="absolute top-1/2 right-2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-mist" aria-label={show ? "Hide password" : "Show password"}>
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>
        <Field label="Confirm new password" htmlFor="confirm">
          <Input id="confirm" name="confirm" type={show ? "text" : "password"} autoComplete="new-password" required />
        </Field>
        {error ? (
          <p className="rounded-xl bg-[#fde8e7] p-3 text-sm font-medium text-danger" role="alert">
            {error} {expired ? <Link href="/forgot-password" className="font-bold underline">Send a new link</Link> : null}
          </p>
        ) : null}
        <Button type="submit" size="lg" disabled={pending} className="mt-1 w-full">
          {pending ? <Loader2 className="animate-spin" /> : null}
          Save new password
        </Button>
      </form>
    </div>
  );
}

const subscribeHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

/** Reads a Supabase recovery session from the URL fragment (#access_token=…&type=recovery). */
export function HashReset() {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => null);
  if (hash === null) return <div className="h-64" aria-busy />; // server render: the fragment isn’t known yet
  const params = new URLSearchParams(hash.slice(1));
  const access = params.get("access_token");
  const refresh = params.get("refresh_token");
  if (access && refresh && params.get("type") === "recovery") return <ResetForm token="" accessToken={access} refreshToken={refresh} />;
  return <ExpiredLink />;
}

export function ExpiredLink() {
  return (
    <div>
      <h1 className="text-[32px] leading-tight font-extrabold">Link expired</h1>
      <p className="mt-2 text-muted">This password reset link has expired or was already used. Ask for a new one and use it within an hour.</p>
      <Link href="/forgot-password" className="mt-7 inline-flex h-12 w-full items-center justify-center rounded-full bg-ink font-bold text-white">Send a new link</Link>
    </div>
  );
}
