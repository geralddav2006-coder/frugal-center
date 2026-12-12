"use client";
import { startTransition, useActionState, useState } from "react";
import Link from "next/link";
import { Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { requestPasswordResetAction } from "@/app/actions/auth";

type State = { ok: boolean; error?: string; devLink?: string } | null;

export function ForgotForm({ linkFailed, initialEmail }: { linkFailed: boolean; initialEmail: string }) {
  const [state, formAction, pending] = useActionState<State, FormData>(requestPasswordResetAction as never, null);
  const [sentTo, setSentTo] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);

  if (state?.ok) {
    return (
      <div className="text-center">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-lime"><MailCheck className="size-6" aria-hidden /></div>
        <h1 className="mt-4 text-2xl font-extrabold">Check your email</h1>
        <p className="mt-2 text-muted">
          If there’s a Frugal Center account for <strong className="text-ink">{sentTo}</strong>, we just sent it a link to choose a new password. It works for 1 hour.
        </p>
        <p className="mt-4 text-sm text-muted">Nothing after a few minutes? Check your spam folder, or make sure it’s the email you signed up with.</p>
        {state.devLink ? (
          <p className="mt-5 rounded-xl border border-dashed border-line bg-paper p-3 text-left text-sm">
            <span className="block text-xs font-bold tracking-wide text-muted uppercase">Local demo · no email service</span>
            <a className="mt-1 block font-bold break-all underline" href={state.devLink}>Open the reset link</a>
          </p>
        ) : null}
        <Link href="/login" className="mt-6 inline-block font-bold underline-offset-4 hover:underline">Back to sign in</Link>
      </div>
    );
  }

  const error = clientError ?? (state && !state.ok ? state.error : null);
  return (
    <div>
      <h1 className="text-[32px] leading-tight font-extrabold">Forgot your password?</h1>
      <p className="mt-2 text-muted">Enter the email you signed up with and we’ll send you a link to choose a new one.</p>
      {linkFailed ? (
        <p className="mt-5 rounded-xl bg-[#fff4e0] p-3 text-sm font-medium text-warning" role="status">
          That reset link didn’t work. It may have expired, or been opened on a different phone or browser than the one you asked from. Request a new one below.
        </p>
      ) : null}
      <form
        className="mt-7 grid gap-4"
        noValidate
        onChange={() => setClientError(null)}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const email = String(data.get("email") ?? "").trim();
          data.set("email", email);
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setClientError("Enter a valid email address.");
          setSentTo(email);
          startTransition(() => formAction(data));
        }}
      >
        <Field label="Email" htmlFor="email">
          <Input id="email" name="email" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" defaultValue={initialEmail} required placeholder="you@example.com" />
        </Field>
        {error ? <p className="rounded-xl bg-[#fde8e7] p-3 text-sm font-medium text-danger" role="alert">{error}</p> : null}
        <Button type="submit" size="lg" disabled={pending} className="mt-1 w-full">
          {pending ? <Loader2 className="animate-spin" /> : null}
          Send reset link
        </Button>
      </form>
      <p className="mt-6 text-center text-[15px] text-muted">
        Remembered it? <Link className="font-bold text-ink underline-offset-4 hover:underline" href="/login">Sign in</Link>
      </p>
    </div>
  );
}
