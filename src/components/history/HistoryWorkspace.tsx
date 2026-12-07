"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { ThemeAccent } from "@/lib/types/candidate";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";
import { Button } from "@/components/ui/Button";
import { ACCENT_BADGE } from "@/components/jobs/accentStyles";

export interface HistorySessionRow {
  session_id: string;
  exam_id: number;
  job_slug: string;
  job_short_title: string;
  agency_short: string;
  theme_accent: ThemeAccent;
  mode: "prepare" | "mock_full" | "mock_mini";
  status: "active" | "completed" | "expired" | "abandoned";
  title: string;
  total_questions: number;
  started_at: string;
  submitted_at: string | null;
  percentage: number | null;
  final_score: number | null;
  max_score: number | null;
  correct: number | null;
  wrong: number | null;
  skipped: number | null;
  duration_seconds: number | null;
}

interface HistoryWorkspaceProps {
  rows: HistorySessionRow[];
  jobs: Array<{ exam_id: number; short_title: string }>;
}

const PAGE_SIZE = 25;

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-PK", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16);
  }
}

function formatDuration(sec: number | null): string {
  if (!sec || sec <= 0) return "—";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
}

export function HistoryWorkspace({ rows, jobs }: HistoryWorkspaceProps) {
  const [jobFilter, setJobFilter] = useState<number | "all">("all");
  const [modeFilter, setModeFilter] = useState<
    "all" | "prepare" | "mock_full" | "mock_mini"
  >("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "completed"
  >("all");
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (jobFilter !== "all" && r.exam_id !== jobFilter) return false;
      if (modeFilter !== "all" && r.mode !== modeFilter) return false;
      if (statusFilter === "active" && r.status !== "active") return false;
      if (
        statusFilter === "completed" &&
        r.status !== "completed" &&
        r.status !== "expired"
      ) {
        return false;
      }
      return true;
    });
  }, [rows, jobFilter, modeFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-display-m sm:text-display-l text-ink">
          Session History
        </h1>
        <p className="text-body font-read text-ink-soft">
          Every Prepare paper and Mock Test across your enrolled job tracks.
        </p>
      </div>

      {/* Filters */}
      <section className="sheet-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by job"
            value={jobFilter === "all" ? "all" : String(jobFilter)}
            onChange={(e) => {
              setJobFilter(
                e.target.value === "all" ? "all" : Number(e.target.value)
              );
              setPage(0);
            }}
            className="h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
          >
            <option value="all">All Enrolled Jobs</option>
            {jobs.map((j) => (
              <option key={j.exam_id} value={j.exam_id}>
                {j.short_title}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap gap-1">
            {(
              [
                { k: "all", l: "All Modes" },
                { k: "prepare", l: "Prepare" },
                { k: "mock_full", l: "Full Mock" },
                { k: "mock_mini", l: "Mini Mock" },
              ] as const
            ).map((m) => (
              <button
                key={m.k}
                type="button"
                onClick={() => {
                  setModeFilter(m.k);
                  setPage(0);
                }}
                className={`px-2.5 py-1 rounded-xs border text-caption font-ui font-semibold cursor-pointer ${
                  modeFilter === m.k
                    ? "border-lapis bg-lapis text-on-lapis"
                    : "border-rule bg-sunk text-ink-soft hover:text-ink"
                }`}
              >
                {m.l}
              </button>
            ))}
          </div>

          <div className="flex gap-1">
            {(
              [
                { k: "all", l: "All Status" },
                { k: "active", l: "Active" },
                { k: "completed", l: "Completed" },
              ] as const
            ).map((s) => (
              <button
                key={s.k}
                type="button"
                onClick={() => {
                  setStatusFilter(s.k);
                  setPage(0);
                }}
                className={`px-2.5 py-1 rounded-xs border text-caption font-ui font-semibold cursor-pointer ${
                  statusFilter === s.k
                    ? "border-lapis bg-lapis text-on-lapis"
                    : "border-rule bg-sunk text-ink-soft hover:text-ink"
                }`}
              >
                {s.l}
              </button>
            ))}
          </div>
        </div>

        <span className="text-caption font-mono text-ink-muted shrink-0">
          {filtered.length} session{filtered.length === 1 ? "" : "s"}
        </span>
      </section>

      {/* Ledger Table */}
      {paged.length === 0 ? (
        <JaaliEmptyState
          title="No Sessions Match These Filters"
          description="Start a Prepare paper or Mock Test from any of your active job tracks."
          action={
            <Link
              href="/my-jobs"
              className="btn-lapis inline-flex items-center min-h-10 px-4 text-ui font-ui font-semibold"
            >
              Go to My Jobs →
            </Link>
          }
        />
      ) : (
        <div className="sheet-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                <th className="py-3 px-4 font-semibold">Date (PKT)</th>
                <th className="py-3 px-3 font-semibold">Job</th>
                <th className="py-3 px-3 font-semibold">Paper</th>
                <th className="py-3 px-3 font-semibold text-right">Result</th>
                <th className="py-3 px-3 font-semibold text-right">Time</th>
                <th className="py-3 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule text-ui font-ui">
              {paged.map((r) => {
                const isActive = r.status === "active";
                const isMock = r.mode === "mock_full" || r.mode === "mock_mini";
                const href = isActive
                  ? isMock
                    ? `/mock/${r.session_id}`
                    : `/prepare/session/${r.session_id}`
                  : isMock
                    ? `/mock/${r.session_id}/result`
                    : `/prepare/session/${r.session_id}/summary`;
                const actionLabel = isActive
                  ? "Resume →"
                  : isMock
                    ? "Result & Review →"
                    : "Summary & Review →";

                return (
                  <tr
                    key={r.session_id}
                    className="hover:bg-paper-hover transition-colors"
                  >
                    <td className="py-3 px-4 text-caption font-mono text-ink-soft whitespace-nowrap">
                      {formatDateTime(r.started_at)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase mr-2 ${ACCENT_BADGE[r.theme_accent]}`}
                      >
                        {r.agency_short}
                      </span>
                      <span className="text-caption font-ui font-medium text-ink">
                        {r.job_short_title}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-semibold text-ink whitespace-nowrap">
                      {r.title}
                      <span className="ml-2 text-caption font-mono font-normal text-ink-muted">
                        ({r.total_questions}Q)
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-caption whitespace-nowrap">
                      {isActive ? (
                        <span className="px-2 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink font-semibold uppercase">
                          In Progress
                        </span>
                      ) : r.percentage !== null ? (
                        <span className="font-semibold text-ink">
                          {Number(r.percentage).toFixed(1)}%
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-caption text-ink-soft whitespace-nowrap">
                      {formatDuration(r.duration_seconds)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <Link
                        href={href}
                        className={`text-caption font-ui font-semibold hover:underline ${
                          isActive ? "text-turmeric-ink" : "text-lapis"
                        }`}
                      >
                        {actionLabel}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            ← Previous
          </Button>
          <span className="text-caption font-mono text-ink-muted">
            Page {page + 1} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page + 1 >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next →
          </Button>
        </div>
      )}
    </div>
  );
}
