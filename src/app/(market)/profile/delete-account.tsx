"use client";
import { useState, useTransition } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteAccountAction } from "@/app/actions/auth";

/** Permanent account deletion, with a typed confirmation. */
export function DeleteAccount({ businesses }: { businesses: string[] }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ready = text.trim().toUpperCase() === "DELETE";

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-2 text-sm font-semibold text-danger underline-offset-4 hover:underline">
        <Trash2 className="size-4" aria-hidden /> Delete account
      </button>
    );
  }
  return (
    <section className="rounded-[var(--radius-card)] border-2 border-danger/40 bg-[#fde8e7]/40 p-5" aria-label="Delete account">
      <h2 className="flex items-center gap-2 font-extrabold text-danger"><Trash2 className="size-4" aria-hidden /> Delete your account</h2>
      <p className="mt-2 text-sm">This can’t be undone. We’ll permanently delete:</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
        <li>Your sign-in, name and location settings</li>
        <li>Your vouchers, saved deals, follows and savings history</li>
        <li>Your notifications and alert settings</li>
      </ul>
      {businesses.length ? (
        <p className="mt-3 rounded-xl bg-white p-3 text-sm ring-1 ring-danger/30">
          <strong>You own {businesses.length === 1 ? businesses[0] : `${businesses.length} businesses (${businesses.join(", ")})`}.</strong>{" "}
          {businesses.length === 1 ? "It" : "They"} will be closed: any paid plan is canceled, live deals end, and the listing is hidden. Customers can still see vouchers they already claimed.
        </p>
      ) : null}
      <form
        className="mt-4 grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return setError("Type DELETE to confirm.");
          start(async () => {
            const res = await deleteAccountAction(text);
            if (res && !res.ok) setError(res.error ?? "Something went wrong. Please try again.");
          });
        }}
      >
        <label htmlFor="delete-confirm" className="text-sm font-semibold">Type <span className="font-mono font-bold">DELETE</span> to confirm</label>
        <Input id="delete-confirm" value={text} onChange={(e) => { setText(e.target.value); setError(null); }} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
        {error ? <p className="text-sm font-medium text-danger" role="alert">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!ready || pending} className="bg-danger text-white hover:bg-danger/90">
            {pending ? <Loader2 className="animate-spin" /> : null} Permanently delete account
          </Button>
          <Button type="button" variant="outline" disabled={pending} onClick={() => { setOpen(false); setText(""); setError(null); }}>Cancel</Button>
        </div>
      </form>
    </section>
  );
}
