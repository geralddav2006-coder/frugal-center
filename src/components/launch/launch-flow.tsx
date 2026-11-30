"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Bell, Check, Loader2, MapPin, Plus, Search, Store, X } from "lucide-react";
import { checkLocationAction, joinWaitlistAction } from "@/app/actions/waitlist";
import { setLocationAction } from "@/app/actions/customer";
import { captureAttribution, getAttribution, track } from "@/lib/attribution";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type Status = "active" | "supported" | "not_launched";
interface Loc { town: string; state: string; zip: string | null; lat: number; lng: number; key: string; label: string; status: Status; liveDeals: number; browseZip: string | null }
interface Biz { name: string; location: string }
type Step = "location" | "interests" | "businesses" | "email" | "done";
interface Done { label: string; town: string; interests: string[]; businesses: string[]; email: "sent" | "not_configured" | "failed" | "already_sent"; isNew: boolean }
interface Saved { query: string; loc: Loc | null; interests: string[]; businesses: Biz[]; email: string; firstName: string; consent: boolean; done: Done | null }

const INTERESTS = [
  { slug: "food-drink", label: "Food & Drink", emoji: "☕" },
  { slug: "beauty-wellness", label: "Beauty & Wellness", emoji: "💅" },
  { slug: "shopping", label: "Shopping", emoji: "🛍️" },
  { slug: "activities", label: "Activities", emoji: "🧘" },
  { slug: "services", label: "Local Services", emoji: "🐶" },
];
const STEPS: Step[] = ["location", "interests", "businesses", "email", "done"];
const SAVE_KEY = "fc_launch_v1";
const EMPTY: Saved = { query: "", loc: null, interests: [], businesses: [], email: "", firstName: "", consent: false, done: null };

const noopSubscribe = () => () => {};

function load(): Saved {
  try {
    return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? "{}") };
  } catch {
    return EMPTY;
  }
}

/**
 * The /launch page: find deals near a town, or join its waitlist in three short, skippable steps.
 * The step lives in the URL (so Back works) and answers live in sessionStorage (so nothing is lost).
 */
export function LaunchFlow({ initialQuery, initialStep, from }: { initialQuery: string | null; initialStep: Step | null; from: string | null }) {
  const router = useRouter();
  const params = useSearchParams();
  const urlStep = (STEPS.includes(params.get("step") as Step) ? params.get("step") : "location") as Step;
  // Answers from earlier in this visit (sessionStorage); the page renders once hydrated, so server and client agree.
  const ready = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const [s, setS] = useState<Saved>(() => {
    if (typeof window === "undefined") return EMPTY;
    const saved = load();
    return initialQuery && !saved.query ? { ...saved, query: initialQuery } : saved;
  });
  const [checking, startCheck] = useTransition();
  const [submitting, startSubmit] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Biz>({ name: "", location: "" });
  const [website, setWebsite] = useState(""); // honeypot
  const autoChecked = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const update = useCallback((patch: Partial<Saved>) => setS((prev) => ({ ...prev, ...patch })), []);

  // Capture attribution and count the visit.
  useEffect(() => {
    captureAttribution();
    track("launch_page_view", { from: from ?? "direct", step: initialStep ?? "location" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!ready) return;
    try { sessionStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch { /* private mode */ }
  }, [s, ready]);

  // Without a checked location, waitlist steps fall back to the location step.
  const step: Step = urlStep !== "location" && !s.loc && urlStep !== "done" ? "location" : urlStep === "done" && !s.done ? "location" : urlStep;

  const go = useCallback((next: Step, extra?: Record<string, string>) => {
    const q = new URLSearchParams(params.toString());
    if (next === "location") q.delete("step");
    else q.set("step", next);
    for (const [k, v] of Object.entries(extra ?? {})) q.set(k, v);
    window.history.pushState(null, "", `/launch?${q.toString()}`);
    setError(null);
  }, [params]);

  // Move focus to the new step's heading for keyboard and screen-reader users.
  useEffect(() => { if (ready && step !== "location") heading.current?.focus(); }, [step, ready]);

  const check = useCallback((query: string, then?: Step) => {
    const q = query.trim();
    if (!q) return setError("Enter your town or ZIP code.");
    setError(null);
    startCheck(async () => {
      const res = await checkLocationAction(q);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const loc = res.location as Loc;
      setS((prev) => ({ ...prev, query: q, loc, done: prev.loc?.key === loc.key ? prev.done : null }));
      track("location_submitted", { status: loc.status, live_deals: loc.liveDeals }, loc.key);
      const q2 = new URLSearchParams(params.toString());
      q2.set("loc", loc.zip ?? loc.label);
      if (then && then !== "location") {
        q2.set("step", then);
        track("waitlist_flow_started", { entry: then, status: loc.status }, loc.key);
      } else q2.delete("step");
      window.history.replaceState(null, "", `/launch?${q2.toString()}`);
    });
  }, [params]);

  // Arriving with ?loc= (from the empty marketplace, or a shared link): check it right away.
  useEffect(() => {
    if (!ready || autoChecked.current) return;
    const q = initialQuery?.trim();
    if (!q || (s.loc && (s.loc.label === q || s.loc.zip === q))) return;
    const t = setTimeout(() => {
      autoChecked.current = true;
      check(q, initialStep && initialStep !== "location" ? initialStep : undefined);
    }, 0);
    return () => clearTimeout(t);
  }, [ready, initialQuery, initialStep, s.loc, check]);

  const start = (entry: "interests" | "businesses", cta: string) => {
    track("launch_page_cta_clicked", { cta }, s.loc?.key);
    track("waitlist_flow_started", { entry, status: s.loc?.status ?? "" }, s.loc?.key);
    go(entry);
  };

  const explore = () => {
    if (!s.loc) return;
    track("launch_page_cta_clicked", { cta: "explore" }, s.loc.key);
    startCheck(async () => {
      const res = await setLocationAction(
        s.loc!.zip && s.loc!.browseZip === s.loc!.zip ? { zip: s.loc!.zip } : { lat: s.loc!.lat, lng: s.loc!.lng, label: s.loc!.town },
      );
      if (!res.ok) return setError(res.error);
      router.push("/");
    });
  };

  const addDraft = (): Biz[] => {
    const name = draft.name.trim();
    if (name.length < 2) return s.businesses;
    const exists = s.businesses.some((b) => b.name.toLowerCase() === name.toLowerCase());
    const next = exists ? s.businesses : [...s.businesses, { name: name.slice(0, 80), location: draft.location.trim().slice(0, 120) }].slice(0, 10);
    update({ businesses: next });
    setDraft({ name: "", location: "" });
    return next;
  };

  const submit = (businesses = s.businesses) => {
    if (!s.loc) return go("location");
    setError(null);
    startSubmit(async () => {
      const res = await joinWaitlistAction({
        email: s.email, firstName: s.firstName, location: s.loc!.zip ?? s.loc!.label, interests: s.interests,
        businesses, consent: s.consent as true, attribution: getAttribution(), website,
      });
      if (!res.ok) return setError(res.error);
      const r = res.result;
      track("waitlist_signup_completed", { is_new: r.isNew, interests: r.interests.length, businesses: r.businesses.length }, s.loc!.key);
      update({ done: { label: r.label, town: r.town, interests: r.interests, businesses: r.businesses, email: r.email, isNew: r.isNew }, businesses: [] });
      go("done");
    });
  };

  const stepNo = step === "interests" ? 1 : step === "businesses" ? 2 : step === "email" ? 3 : 0;
  const town = s.loc?.town ?? "";

  if (!ready) return <div className="min-h-[60dvh]" aria-busy="true" />;

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-16 sm:px-6">
      {stepNo ? (
        <div className="mb-6 flex items-center justify-between gap-3 pt-2">
          <button type="button" onClick={() => go(step === "email" ? "businesses" : step === "businesses" ? (s.done ? "done" : "interests") : "location")} className="-ml-2 inline-flex h-10 items-center gap-1 rounded-full px-2 text-sm font-semibold text-muted hover:text-ink">
            <ArrowLeft className="size-4" aria-hidden /> Back
          </button>
          <p className="text-sm font-semibold text-muted" aria-live="polite">Step {stepNo} of 3 · {s.loc?.label}</p>
        </div>
      ) : null}
      {stepNo ? (
        <div className="mb-8 grid grid-cols-3 gap-1.5" aria-hidden>
          {[1, 2, 3].map((n) => <span key={n} className={cn("h-1.5 rounded-full", n <= stepNo ? "bg-ink" : "bg-mist")} />)}
        </div>
      ) : null}

      {step === "location" ? (
        <section className="pt-8 sm:pt-14">
          <h1 className="text-[40px] leading-[1.02] font-extrabold tracking-[-0.02em] sm:text-6xl">Why Pay Full Price?</h1>
          <p className="mt-4 text-[17px] leading-relaxed text-muted sm:text-lg">
            Get notified when local businesses offer discounts on surplus products, last-minute appointments, and slow hours.
          </p>
          <form className="mt-7 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={(e) => { e.preventDefault(); check(s.query); }}>
            <label htmlFor="launch-loc" className="sr-only">Enter your town or ZIP code</label>
            <div className="relative">
              <MapPin className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" aria-hidden />
              <Input id="launch-loc" value={s.query} onChange={(e) => update({ query: e.target.value })} placeholder="Enter your town or ZIP code"
                autoComplete="postal-code" className="h-14 rounded-full pl-12" aria-invalid={!!error} aria-describedby={error ? "launch-err" : undefined} />
            </div>
            <Button type="submit" variant="lime" size="lg" disabled={checking}>
              {checking ? <Loader2 className="animate-spin" /> : <Search />} Find Deals Near Me
            </Button>
          </form>
          {error ? <p id="launch-err" role="alert" className="mt-3 text-sm font-semibold text-danger">{error}</p> : null}

          {s.loc ? <LocationResult loc={s.loc} busy={checking} onExplore={explore} onStart={start} /> : (
            <ul className="mt-10 grid gap-3 text-[15px] text-ink/80 sm:grid-cols-3">
              {[["Surplus", "Leftover bakes, flowers and stock, before close"], ["Last-minute", "Canceled and open appointments"], ["Slow hours", "Quiet-time specials"]].map(([t, d]) => (
                <li key={t} className="rounded-2xl border border-line p-4"><p className="font-bold text-ink">{t}</p><p className="mt-1 text-sm text-muted">{d}</p></li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {step === "interests" ? (
        <section>
          <h2 ref={heading} tabIndex={-1} className="text-3xl font-extrabold outline-none sm:text-4xl">What would you love to save on?</h2>
          <p className="mt-2 text-muted">Pick as many as you like.</p>
          <div className="mt-6 grid grid-cols-1 gap-2.5 min-[400px]:grid-cols-2" role="group" aria-label="Categories">
            {INTERESTS.map((i) => {
              const on = s.interests.includes(i.slug);
              return (
                <button key={i.slug} type="button" aria-pressed={on} onClick={() => update({ interests: on ? s.interests.filter((x) => x !== i.slug) : [...s.interests, i.slug] })}
                  className={cn("flex h-14 items-center gap-3 rounded-2xl border px-4 text-left text-[16px] font-semibold transition", on ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink")}>
                  <span aria-hidden className="text-xl">{i.emoji}</span> {i.label}
                  {on ? <Check className="ml-auto size-5 text-lime" aria-hidden /> : null}
                </button>
              );
            })}
          </div>
          <StepActions
            onNext={() => { if (s.interests.length) track("categories_selected", { count: s.interests.length, categories: s.interests.join(",") }, s.loc?.key); go("businesses"); }}
            onSkip={() => go("businesses")} nextLabel="Continue" />
        </section>
      ) : null}

      {step === "businesses" ? (
        <section>
          <h2 ref={heading} tabIndex={-1} className="text-3xl font-extrabold outline-none sm:text-4xl">Where would you love to see deals?</h2>
          <p className="mt-2 text-muted">Request your favorite local businesses and we&apos;ll know who to invite.</p>
          <form className="mt-6 grid gap-3 rounded-2xl border border-line p-4" onSubmit={(e) => { e.preventDefault(); addDraft(); }}>
            <Field label="Business name" htmlFor="biz-name">
              <Input id="biz-name" value={draft.name} maxLength={80} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder={`e.g. a bakery or salon in ${town || "your town"}`} />
            </Field>
            <Field label={<>Where is it? <span className="font-normal text-muted">(optional)</span></>} htmlFor="biz-loc">
              <Input id="biz-loc" value={draft.location} maxLength={120} onChange={(e) => setDraft((d) => ({ ...d, location: e.target.value }))} placeholder="Street or area" />
            </Field>
            <Button type="submit" variant="outline" disabled={draft.name.trim().length < 2 || s.businesses.length >= 10} className="justify-self-start">
              <Plus /> Add business
            </Button>
          </form>
          {s.businesses.length ? (
            <ul className="mt-4 grid gap-2" aria-label="Businesses you're requesting">
              {s.businesses.map((b, i) => (
                <li key={`${b.name}-${i}`} className="flex items-center gap-3 rounded-2xl bg-paper px-4 py-3">
                  <Store className="size-4 shrink-0 text-muted" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-semibold">{b.name}{b.location ? <span className="font-normal text-muted"> · {b.location}</span> : null}</span>
                  <button type="button" onClick={() => update({ businesses: s.businesses.filter((_, j) => j !== i) })} aria-label={`Remove ${b.name}`} className="grid size-8 place-items-center rounded-full hover:bg-mist"><X className="size-4" /></button>
                </li>
              ))}
            </ul>
          ) : null}
          <StepActions
            busy={submitting}
            nextLabel={s.done ? "Send requests" : "Continue"}
            onNext={() => {
              const list = addDraft();
              if (list.length) track("business_requested", { count: list.length }, s.loc?.key);
              // Already on the list (Request Another Business): send straight away.
              if (s.done && s.email && s.consent) return list.length ? submit(list) : go("done");
              go("email");
            }}
            onSkip={() => (s.done ? go("done") : go("email"))} />
          {error ? <p role="alert" className="mt-3 text-sm font-semibold text-danger">{error}</p> : null}
        </section>
      ) : null}

      {step === "email" ? (
        <section>
          <h2 ref={heading} tabIndex={-1} className="text-3xl font-extrabold outline-none sm:text-4xl">Be first to know when deals drop.</h2>
          <p className="mt-2 text-muted">No account or password. Just an email when there&apos;s something worth knowing about.</p>
          <form className="mt-6 grid gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <Field label="Email" htmlFor="wl-email">
              <Input id="wl-email" type="email" required autoComplete="email" value={s.email} maxLength={254} onChange={(e) => update({ email: e.target.value })} placeholder="you@example.com" />
            </Field>
            <Field label={<>First name <span className="font-normal text-muted">(optional)</span></>} htmlFor="wl-name">
              <Input id="wl-name" autoComplete="given-name" value={s.firstName} maxLength={60} onChange={(e) => update({ firstName: e.target.value })} />
            </Field>
            <div className="sr-only" aria-hidden>
              <label htmlFor="wl-website">Website</label>
              <input id="wl-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </div>
            <label className="flex items-start gap-3 rounded-2xl border border-line p-4 text-[15px]">
              <input type="checkbox" required checked={s.consent} onChange={(e) => update({ consent: e.target.checked })} className="mt-0.5 size-5 shrink-0 accent-[#191919]" />
              <span>Email me about new deals near {town}. Unsubscribe anytime.</span>
            </label>
            <Summary loc={s.loc} interests={s.interests} businesses={s.businesses.map((b) => b.name)} />
            {error ? <p role="alert" className="text-sm font-semibold text-danger">{error}</p> : null}
            <Button type="submit" variant="lime" size="lg" disabled={submitting} className="w-full">
              {submitting ? <Loader2 className="animate-spin" /> : <Bell />} Notify Me About Local Deals
            </Button>
          </form>
        </section>
      ) : null}

      {step === "done" && s.done ? (
        <section className="pt-6 text-center sm:pt-10">
          <div className="mx-auto grid size-16 place-items-center rounded-full bg-lime" aria-hidden><Check className="size-8" strokeWidth={3} /></div>
          <h2 ref={heading} tabIndex={-1} className="mt-5 text-3xl font-extrabold outline-none sm:text-4xl">You&apos;re on the list!</h2>
          <p className="mx-auto mt-3 max-w-md text-[17px] text-muted">We&apos;ll let you know when discounts become available in {s.done.town}.</p>
          {s.done.email === "sent" ? <p className="mt-2 text-sm text-muted">We sent a confirmation to {s.email}.</p> : null}
          <div className="mt-6 text-left"><Summary loc={s.loc} interests={s.done.interests} businesses={s.done.businesses} /></div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <Button type="button" variant="outline" size="lg" onClick={() => go("businesses")}><Plus /> Request Another Business</Button>
            <Button asChild variant="lime" size="lg"><Link href="/" onClick={() => track("launch_page_cta_clicked", { cta: "explore_after_signup" }, s.loc?.key)}>Explore Frugal Center</Link></Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function LocationResult({ loc, busy, onExplore, onStart }: { loc: Loc; busy: boolean; onExplore: () => void; onStart: (entry: "interests" | "businesses", cta: string) => void }) {
  return (
    <div className="mt-8 rounded-[24px] border border-line bg-white p-5 shadow-[var(--shadow-soft)] sm:p-6" role="status" aria-live="polite">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-muted"><MapPin className="size-4" aria-hidden /> {loc.label}</p>
      {loc.status === "active" ? (
        <>
          <h2 className="mt-2 text-2xl font-extrabold">
            {loc.liveDeals} {loc.liveDeals === 1 ? "deal is" : "deals are"} live near {loc.town}
          </h2>
          <p className="mt-1 text-muted">Within 10 miles, right now.</p>
          <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
            <Button type="button" variant="lime" size="lg" onClick={onExplore} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null} Explore deals near {loc.town}</Button>
            <Button type="button" variant="outline" size="lg" onClick={() => onStart("interests", "alerts")}><Bell /> Get new-deal alerts</Button>
          </div>
        </>
      ) : loc.status === "supported" ? (
        <>
          <h2 className="mt-2 text-2xl font-extrabold">No deals near {loc.town} right now</h2>
          <p className="mt-1 text-muted">Frugal Center is in {loc.town}. Get an alert as soon as local businesses post deals.</p>
          <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
            <Button type="button" variant="lime" size="lg" onClick={() => onStart("interests", "alerts")}><Bell /> Get Deal Alerts</Button>
            <Button type="button" variant="outline" size="lg" onClick={() => onStart("businesses", "request")}><Store /> Request a Business</Button>
          </div>
        </>
      ) : (
        <>
          <h2 className="mt-2 text-2xl font-extrabold">We&apos;re not in {loc.town} yet</h2>
          <p className="mt-1 text-muted">Join the waitlist and tell us which businesses you want. We&apos;ll let you know when deals become available.</p>
          <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
            <Button type="button" variant="lime" size="lg" onClick={() => onStart("interests", "join")}>Join the {loc.town} waitlist</Button>
            <Button type="button" variant="outline" size="lg" onClick={() => onStart("businesses", "request")}><Store /> Request a Business</Button>
          </div>
        </>
      )}
    </div>
  );
}

function StepActions({ onNext, onSkip, nextLabel, busy }: { onNext: () => void; onSkip: () => void; nextLabel: string; busy?: boolean }) {
  return (
    <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
      <button type="button" onClick={onSkip} className="h-11 rounded-full px-4 text-[15px] font-semibold text-muted hover:text-ink">Skip</button>
      <Button type="button" variant="lime" size="lg" onClick={onNext} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null} {nextLabel}</Button>
    </div>
  );
}

function Summary({ loc, interests, businesses }: { loc: Loc | null; interests: string[]; businesses: string[] }) {
  const names = INTERESTS.filter((i) => interests.includes(i.slug));
  return (
    <dl className="grid gap-2 rounded-2xl bg-paper p-4 text-sm">
      <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted">Location</dt><dd className="font-semibold">{loc?.label}</dd></div>
      <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted">Interests</dt><dd className="font-semibold">{names.length ? names.map((i) => i.label).join(", ") : "Everything"}</dd></div>
      <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted">Requested</dt><dd className="font-semibold">{businesses.length ? businesses.join(", ") : "None yet"}</dd></div>
    </dl>
  );
}
