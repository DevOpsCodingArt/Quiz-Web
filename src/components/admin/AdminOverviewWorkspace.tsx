import Link from "next/link";
import type { PlatformOverviewPayload } from "@/lib/types/admin";

interface AdminOverviewWorkspaceProps {
  overview: PlatformOverviewPayload;
}

export function AdminOverviewWorkspace({
  overview,
}: AdminOverviewWorkspaceProps) {
  const { kpis, jobs } = overview;

  const tiles = [
    {
      label: "Online (5m)",
      value: String(kpis.online_last_5m),
      sub: "Active session heartbeat",
      tone: "text-sabz",
    },
    {
      label: "Active Candidates",
      value: String(kpis.total_candidates),
      sub: `+${kpis.signups_today} today · ${kpis.signups_7d} (7d) · ${kpis.signups_30d} (30d)`,
      tone: "text-ink",
    },
    {
      label: "DAU / WAU / MAU",
      value: `${kpis.dau_today} / ${kpis.wau_7d} / ${kpis.mau_30d}`,
      sub: "PKT calendar active learners",
      tone: "text-lapis",
    },
    {
      label: "Today's Volume",
      value: `${kpis.answers_today} ans`,
      sub: `${kpis.mocks_today} mocks completed today`,
      tone: "text-ink",
    },
    {
      label: "Paid Passes",
      value: `${kpis.active_paid_users}`,
      sub: `PKR ${Number(kpis.revenue_total_pkr).toLocaleString()} total`,
      tone: "text-ink",
    },
    {
      label: "Open MCQ Reports",
      value: String(kpis.open_mcq_reports),
      sub: kpis.open_mcq_reports > 0 ? "Needs triage →" : "Queue clean",
      tone: kpis.open_mcq_reports > 0 ? "text-sindoor" : "text-sabz",
      href: "/admin/mcqs/reports",
    },
  ];

  return (
    <div className="space-y-6 text-admin">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-display-m text-ink">
            Platform Overview
          </h1>
          <p className="text-caption font-mono text-ink-muted">
            Live Control Room Telemetry · Audited Session
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-caption font-ui">
          <Link
            href="/admin/users"
            className="px-3 py-1.5 rounded-sm border border-rule bg-sheet hover:bg-paper-hover font-semibold text-ink"
          >
            Users Directory →
          </Link>
          <Link
            href="/admin/mcqs/reports"
            className="px-3 py-1.5 rounded-sm border border-rule bg-sheet hover:bg-paper-hover font-semibold text-lapis"
          >
            Reports Queue ({kpis.open_mcq_reports})
          </Link>
        </div>
      </div>

      {/* KPI Grid */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {tiles.map((t) => {
          const inner = (
            <div className="sheet-card p-4 h-full flex flex-col justify-between gap-2">
              <span className="text-caption font-mono uppercase text-ink-muted">
                {t.label}
              </span>
              <span
                className={`text-display-m font-mono mono-condensed font-bold leading-tight ${t.tone}`}
              >
                {t.value}
              </span>
              <span className="text-caption font-ui text-ink-soft">
                {t.sub}
              </span>
            </div>
          );
          return t.href ? (
            <Link key={t.label} href={t.href} className="block hover:opacity-90">
              {inner}
            </Link>
          ) : (
            <div key={t.label}>{inner}</div>
          );
        })}
      </section>

      {/* Per-Job Health Ledger */}
      <section className="sheet-card overflow-hidden">
        <div className="px-4 py-3 border-b border-rule bg-sunk flex items-center justify-between">
          <h2 className="text-ui font-ui font-semibold text-ink">
            Per-Job Health Ledger ({jobs.length})
          </h2>
          <Link
            href="/admin/jobs"
            className="text-caption font-ui font-semibold text-lapis hover:underline"
          >
            Manage Jobs CMS →
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-rule text-caption font-mono uppercase text-ink-muted">
                <th className="py-2.5 px-4">Job Track</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">MCQs</th>
                <th className="py-2.5 px-3 text-right">Enrolled</th>
                <th className="py-2.5 px-3 text-right">7d Active</th>
                <th className="py-2.5 px-3 text-right">Avg Ready</th>
                <th className="py-2.5 px-3 text-right">Mocks</th>
                <th className="py-2.5 px-3 text-right">Reports</th>
                <th className="py-2.5 px-4 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule font-ui">
              {jobs.map((j) => (
                <tr
                  key={j.exam_id}
                  className="hover:bg-paper-hover transition-colors"
                >
                  <td className="py-2.5 px-4 font-semibold text-ink">
                    {j.title}
                    <span className="block text-caption font-mono font-normal text-ink-muted">
                      {j.slug}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded-xs border text-caption font-mono uppercase ${
                        j.is_published
                          ? "border-sabz-border bg-sabz-tint text-sabz"
                          : "border-rule bg-sunk text-ink-muted"
                      }`}
                    >
                      {j.is_published ? "Published" : "Draft"}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono mono-condensed">
                    {j.total_mcqs}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono mono-condensed">
                    {j.enrolled_active}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono mono-condensed">
                    {j.active_7d_users}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono mono-condensed">
                    {Number(j.avg_readiness).toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono mono-condensed">
                    {j.mocks_taken}
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono mono-condensed font-semibold ${
                      j.open_reports > 0 ? "text-sindoor" : "text-ink-muted"
                    }`}
                  >
                    {j.open_reports}
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    <Link
                      href={`/admin/jobs/${j.slug}`}
                      className="text-caption font-semibold text-lapis hover:underline"
                    >
                      Cohort &amp; Config →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
