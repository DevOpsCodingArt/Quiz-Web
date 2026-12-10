"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { PlatformOverviewPayload, StaffExamRow } from "@/lib/types/admin";
import { Button } from "@/components/ui/Button";
import { CreateUserModal } from "@/components/admin/CreateUserModal";

interface AdminOverviewWorkspaceProps {
  overview: PlatformOverviewPayload;
  exams: StaffExamRow[];
}

export function AdminOverviewWorkspace({
  overview,
  exams,
}: AdminOverviewWorkspaceProps) {
  const router = useRouter();
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { kpis, jobs } = overview;
  const pendingJobRequests = kpis.pending_job_requests ?? 0;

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
      label: "Paid / Free Grants",
      value: `${kpis.active_paid_users} / ${kpis.active_free_grants ?? 0}`,
      sub: `PKR ${Number(kpis.revenue_total_pkr).toLocaleString()} paid revenue`,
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
      {/* Priority Top Bar: User Provisioning & Access Control Above Jobs */}
      <section className="sheet-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 border-l-3 border-l-lapis">
        <div className="space-y-0.5">
          <h1 className="font-display text-display-m text-ink">
            Users, Access &amp; Platform Overview
          </h1>
          <p className="text-caption font-mono text-ink-muted">
            Provision accounts, grant Free Full Access or Paid Passes, then
            manage Job Studios &amp; MCQs below
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-caption font-ui">
          <Button
            type="button"
            variant="lapis"
            size="sm"
            onClick={() => setCreateUserOpen(true)}
          >
            + Create User &amp; Access
          </Button>
          <Link
            href="/admin/users"
            className="px-3 py-2 rounded-sm border border-rule bg-paper hover:bg-paper-hover font-semibold text-ink"
          >
            Users &amp; Free Access →
          </Link>
          <Link
            href="/admin/users?tab=job_requests"
            className={`px-3 py-2 rounded-sm border font-semibold ${
              pendingJobRequests > 0
                ? "border-turmeric-border bg-turmeric-tint text-turmeric-ink hover:opacity-90"
                : "border-rule bg-paper hover:bg-paper-hover text-ink"
            }`}
          >
            Job Requests ({pendingJobRequests})
          </Link>
          <Link
            href="/admin/mcqs/reports"
            className="px-3 py-2 rounded-sm border border-rule bg-paper hover:bg-paper-hover font-semibold text-lapis"
          >
            Reports Queue ({kpis.open_mcq_reports})
          </Link>
        </div>
      </section>

      {pendingJobRequests > 0 && (
        <section className="sheet-card border-l-3 border-l-turmeric px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-turmeric-tint/40">
          <p className="text-ui font-ui text-ink">
            <strong className="font-mono text-turmeric-ink">
              {pendingJobRequests} pending job access{" "}
              {pendingJobRequests === 1 ? "request" : "requests"}
            </strong>{" "}
            awaiting payment verification and Superadmin approval.
          </p>
          <Link
            href="/admin/users?tab=job_requests"
            className="px-3 py-1.5 rounded-sm border border-turmeric-border bg-sheet hover:bg-paper-hover text-caption font-ui font-semibold text-turmeric-ink whitespace-nowrap"
          >
            Review Queue →
          </Link>
        </section>
      )}

      {notice && (
        <p role="status" className="text-caption font-semibold text-sabz">
          {notice}
        </p>
      )}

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
        <div className="px-4 py-3 border-b border-rule bg-sunk flex items-center justify-between gap-2">
          <h2 className="text-ui font-ui font-semibold text-ink">
            Per-Job Health &amp; Catalog ({jobs.length})
          </h2>
          <Link
            href="/admin/jobs"
            className="text-caption font-ui font-semibold text-lapis hover:underline"
          >
            Manage Jobs Studio →
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-rule text-caption font-mono uppercase text-ink-muted">
                <th className="py-2.5 px-4">Job Track</th>
                <th className="py-2.5 px-3">Price</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">MCQs</th>
                <th className="py-2.5 px-3 text-right">Enrolled</th>
                <th className="py-2.5 px-3 text-right">7d Active</th>
                <th className="py-2.5 px-3 text-right">Avg Ready</th>
                <th className="py-2.5 px-3 text-right">Reports</th>
                <th className="py-2.5 px-4 text-right">Studio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule font-ui">
              {jobs.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="py-10 px-4 text-center text-caption text-ink-muted"
                  >
                    No job tracks created yet. Open Jobs Studio to create your first job track.
                  </td>
                </tr>
              ) : (
                jobs.map((j) => (
                <tr
                  key={j.exam_id}
                  className="hover:bg-paper-hover transition-colors"
                >
                  <td className="py-2.5 px-4 font-semibold text-ink">
                    {j.title}
                    <span className="block text-caption font-mono font-normal text-ink-muted">
                      /{j.slug} · {j.employment_type === "contract" ? "Contract" : "Permanent"}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-caption whitespace-nowrap">
                    {j.access_policy === "open_free" ? (
                      <span className="text-sabz font-semibold">Open Free</span>
                    ) : (j.access_price_pkr ?? 0) > 0 ? (
                      `PKR ${j.access_price_pkr}`
                    ) : (
                      <span className="text-lapis font-semibold">Approval</span>
                    )}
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
                      Open Studio →
                    </Link>
                  </td>
                </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <CreateUserModal
        open={createUserOpen}
        onClose={() => setCreateUserOpen(false)}
        exams={exams}
        onCreated={(info) => {
          setNotice(
            `Created account @${info.username} (${info.email}).`
          );
          router.refresh();
        }}
      />
    </div>
  );
}
