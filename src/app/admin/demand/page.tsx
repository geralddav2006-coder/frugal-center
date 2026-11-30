import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/server/auth";
import { getDb } from "@/server/db";
import { integrations } from "@/server/env";
import { getDemandDashboard } from "@/server/services/waitlist";
import { CATEGORIES } from "@/lib/deals";
import { formatDateTime, MARKET_TZ } from "@/lib/time";
import { cn } from "@/lib/utils";
import { LeadStatusSelect } from "@/components/admin/lead-status-select";

export const metadata: Metadata = { title: "Local demand", robots: { index: false } };

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.slug, c.slug === "services" ? "Local Services" : c.name]));
const FUNNEL = [
  ["launch_page_view", "Launch page views"],
  ["location_submitted", "Locations checked"],
  ["waitlist_flow_started", "Waitlist started"],
  ["categories_selected", "Picked categories"],
  ["business_requested", "Requested businesses"],
  ["waitlist_signup_completed", "Signups completed"],
  ["empty_marketplace_cta_clicked", "Empty-marketplace clicks"],
  ["launch_page_cta_clicked", "Launch page CTA clicks"],
] as const;

function Panel({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-2xl border border-line bg-white p-5", className)}>
      <h2 className="text-lg font-extrabold">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-paper p-4 text-sm text-muted">{children}</p>;
}

/** Local demand: who's waiting where, what they want, and which businesses to recruit. Real data only. */
export default async function DemandPage({ searchParams }: { searchParams: Promise<{ town?: string; category?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const d = await getDemandDashboard(await getDb(), { town: sp.town, category: sp.category });
  const link = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const next = { town: d.filters.town, category: d.filters.category, ...patch };
    for (const [k, v] of Object.entries(next)) if (v) q.set(k, v);
    const s = q.toString();
    return `/admin/demand${s ? `?${s}` : ""}`;
  };
  const funnel = Object.fromEntries(d.funnel.map((f) => [f.name, f]));
  const maxCat = Math.max(1, ...d.categories.map((c) => c.n));

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold">Local demand</h1>
          <p className="mt-1 text-sm text-muted">Waitlist signups and business requests from /launch and the empty marketplace.</p>
        </div>
        <Link href="/admin" className="text-sm font-semibold underline-offset-4 hover:underline">← Admin</Link>
      </div>

      {!integrations.resend ? (
        <p className="rounded-xl bg-[#fff4dc] p-3 text-sm font-semibold text-warning">
          No email provider is configured (RESEND_API_KEY), so confirmation and deal emails are not being sent. Signups are still saved.
        </p>
      ) : null}

      <form className="flex flex-wrap items-center gap-2" action="/admin/demand">
        <label htmlFor="town" className="text-sm font-semibold">Town</label>
        <select id="town" name="town" defaultValue={d.filters.town ?? ""} className="h-10 rounded-lg border border-line bg-white px-2 text-base sm:text-sm">
          <option value="">All towns</option>
          {d.towns.map((t) => <option key={t.location_key} value={t.location_key}>{t.label}</option>)}
        </select>
        <label htmlFor="category" className="ml-2 text-sm font-semibold">Category</label>
        <select id="category" name="category" defaultValue={d.filters.category ?? ""} className="h-10 rounded-lg border border-line bg-white px-2 text-base sm:text-sm">
          <option value="">All categories</option>
          {Object.entries(CATEGORY_LABEL).map(([slug, label]) => <option key={slug} value={slug}>{label}</option>)}
        </select>
        <button type="submit" className="h-10 rounded-full bg-ink px-4 text-sm font-semibold text-white">Filter</button>
        {d.filters.town || d.filters.category ? <Link href="/admin/demand" className="text-sm font-semibold text-muted hover:text-ink">Clear</Link> : null}
      </form>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Waitlist signups", d.totals.signups],
          ["Unique emails", d.totals.emails],
          ["Subscribed", d.totals.consented],
          ["Towns", d.totals.towns],
          ["Business requests", d.totals.requests],
          ["Businesses requested", d.totals.leads],
        ].map(([k, v]) => (
          <div key={k as string} className="rounded-2xl border border-line bg-white p-4">
            <p className="font-display text-2xl font-extrabold tabular">{v}</p>
            <p className="text-xs font-semibold text-muted">{k}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Signups by town">
          {d.byTown.length ? (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-muted"><th className="py-1.5 font-semibold">Town</th><th className="py-1.5 text-right font-semibold">Signups</th><th className="py-1.5 text-right font-semibold">Latest</th></tr></thead>
              <tbody>
                {d.byTown.map((t) => (
                  <tr key={t.location_key} className="border-t border-line">
                    <td className="py-2"><Link href={link({ town: t.location_key })} className="font-semibold hover:underline">{t.town}, {t.state}</Link></td>
                    <td className="py-2 text-right font-display tabular">{t.signups}</td>
                    <td className="py-2 text-right text-muted">{formatDateTime(t.last, MARKET_TZ)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No signups yet.</Empty>}
        </Panel>

        <Panel title="Popular discount categories">
          {d.categories.length ? (
            <ul className="grid gap-2.5">
              {d.categories.map((c) => (
                <li key={c.slug}>
                  <Link href={link({ category: c.slug })} className="flex items-center justify-between text-sm font-semibold hover:underline">
                    <span>{CATEGORY_LABEL[c.slug] ?? c.slug}</span><span className="font-display tabular text-muted">{c.n}</span>
                  </Link>
                  <div className="mt-1 h-2 rounded-full bg-mist"><div className="h-2 rounded-full bg-lime" style={{ width: `${(c.n / maxCat) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          ) : <Empty>No categories picked yet.</Empty>}
        </Panel>
      </div>

      <Panel title="Most requested businesses">
        {d.businesses.length ? (
          <div className="-mx-5 overflow-x-auto px-5">
            <table className="w-full min-w-[620px] text-sm">
              <thead><tr className="text-left text-muted"><th className="py-1.5 font-semibold">Business</th><th className="py-1.5 font-semibold">Town</th><th className="py-1.5 text-right font-semibold">Unique requests</th><th className="py-1.5 pl-4 font-semibold">Recruitment status</th></tr></thead>
              <tbody>
                {d.businesses.map((b) => (
                  <tr key={b.id} className="border-t border-line">
                    <td className="py-2 font-semibold">{b.name}{b.business_id ? <span className="ml-2 rounded-full bg-lime-soft px-2 py-0.5 text-[11px] font-bold text-lime-ink">On Frugal Center</span> : null}</td>
                    <td className="py-2 text-muted">{b.town}, {b.state}</td>
                    <td className="py-2 text-right font-display font-extrabold tabular">{b.requesters}</td>
                    <td className="py-2 pl-4"><LeadStatusSelect leadId={b.id} status={b.status} name={b.name} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No businesses requested yet.</Empty>}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Campaign attribution">
          {d.attribution.length ? (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-muted"><th className="py-1.5 font-semibold">Source</th><th className="py-1.5 font-semibold">Medium</th><th className="py-1.5 font-semibold">Campaign</th><th className="py-1.5 text-right font-semibold">Signups</th></tr></thead>
              <tbody>
                {d.attribution.map((a, i) => (
                  <tr key={i} className="border-t border-line"><td className="py-2 font-semibold">{a.source}</td><td className="py-2 text-muted">{a.medium || "—"}</td><td className="py-2 text-muted">{a.campaign || "—"}</td><td className="py-2 text-right font-display tabular">{a.n}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>No signups yet.</Empty>}
        </Panel>

        <Panel title="Funnel, last 30 days">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted"><th className="py-1.5 font-semibold">Event</th><th className="py-1.5 text-right font-semibold">Events</th><th className="py-1.5 text-right font-semibold">Visitors</th></tr></thead>
            <tbody>
              {FUNNEL.map(([name, label]) => (
                <tr key={name} className="border-t border-line"><td className="py-2">{label}</td><td className="py-2 text-right font-display tabular">{funnel[name]?.n ?? 0}</td><td className="py-2 text-right font-display tabular">{funnel[name]?.sessions ?? 0}</td></tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>

      <Panel title="Recent signups">
        {d.recent.length ? (
          <div className="-mx-5 overflow-x-auto px-5">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="text-left text-muted"><th className="py-1.5 font-semibold">When</th><th className="py-1.5 font-semibold">Who</th><th className="py-1.5 font-semibold">Town</th><th className="py-1.5 font-semibold">Interests</th><th className="py-1.5 text-right font-semibold">Requests</th><th className="py-1.5 pl-4 font-semibold">Source</th><th className="py-1.5 font-semibold">Emails</th></tr></thead>
              <tbody>
                {d.recent.map((r) => (
                  <tr key={r.id} className="border-t border-line align-top">
                    <td className="py-2 whitespace-nowrap text-muted">{formatDateTime(r.created_at, MARKET_TZ)}</td>
                    <td className="py-2"><span className="font-semibold">{r.first_name ?? "—"}</span><br /><span className="text-muted">{r.email}</span></td>
                    <td className="py-2">{r.town}, {r.state}</td>
                    <td className="py-2 text-muted">{r.interests.length ? r.interests.map((i) => CATEGORY_LABEL[i] ?? i).join(", ") : "—"}</td>
                    <td className="py-2 text-right font-display tabular">{r.requests}</td>
                    <td className="py-2 pl-4 text-muted">{r.source ?? "direct"}</td>
                    <td className="py-2">{r.subscribed ? "Subscribed" : <span className="text-muted">Unsubscribed</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No signups yet.</Empty>}
      </Panel>
    </div>
  );
}
