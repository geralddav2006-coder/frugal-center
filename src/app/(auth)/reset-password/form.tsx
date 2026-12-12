"use client";
import { startTransition, useActionState, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { resetPasswordAction } from "@/app/actions/auth";

type State = { ok: boolean; error?: string; code?: string } | null;

export function ResetForm({ token }: { token: string }) {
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
