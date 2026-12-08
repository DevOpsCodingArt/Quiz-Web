"use client";

import Link from "next/link";
import type { MyJobSummary } from "@/lib/types/candidate";
import { ReadinessSeal } from "@/components/ui/ReadinessSeal";
import { Button } from "@/components/ui/Button";
import { ACCENT_BADGE, ACCENT_TOP_BORDER } from "./accentStyles";

interface EnrolledAdmitCardProps {
  job: MyJobSummary;
  onEditGoal: (job: MyJobSummary) => void;
  onArchive: (job: MyJobSummary) => void;
  onRestore?: (job: MyJobSummary) => void;
  busy?: boolean;
}

export function EnrolledAdmitCard({
  job,
  onEditGoal,
  onArchive,
  onRestore,
  busy = false,
}: EnrolledAdmitCardProps) {
  const isArchived = job.status === "archived";
  const countdownText =
    job.days_left === null
      ? "Test date not set"
      : job.days_left > 0
        ? `Test in ${job.days_left}d`
        : job.days_left === 0
          ? "Test day today"
          : "Test date passed";

  return (
    <article
      className={`sheet-card border-t-3 ${ACCENT_TOP_BORDER[job.theme_accent]} flex flex-col sm:flex-row overflow-hidden transition-[transform,box-shadow] duration-150 ${
        isArchived ? "opacity-80" : "hover:shadow-lifted"
      }`}
    >
      {/* Left Admit-Card Face */}
      <div className="flex-1 p-5 sm:p-6 flex flex-col justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase ${ACCENT_BADGE[job.theme_accent]}`}
              >
                {job.agency_short}
              </span>
              <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-mono uppercase text-ink-soft">
                {job.employment_type === "contract"
                  ? `Contract${job.contract_duration ? ` · ${job.contract_duration}` : ""}`
                  : "Permanent"}
              </span>
              {job.bps_scale && (
                <span className="text-caption font-mono uppercase text-ink-muted">
                  {job.bps_scale}
                </span>
              )}
            </div>

            <span
              className={`text-caption font-mono uppercase ${
                (job.access_price_pkr ?? 0) === 0 || job.has_paid_pass
                  ? "text-sabz font-semibold"
                  : "text-ink-muted"
              }`}
            >
              {(job.access_price_pkr ?? 0) === 0
                ? "Free Open"
                : job.has_paid_pass
                  ? "Full Pass"
                  : "Free Plan"}
            </span>
          </div>

          <div>
            <h2 className="font-display text-display-m text-ink leading-tight">
              {job.title}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption font-mono text-ink-soft">
              <span className="mono-condensed">ROLL NO {job.roll_number}</span>
              <span aria-hidden="true">·</span>
              <span>Target {job.target_score}%</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  job.days_left !== null && job.days_left <= 14 && job.days_left >= 0
                    ? "text-turmeric-ink font-semibold"
                    : ""
                }
              >
                {countdownText}
              </span>
            </div>
          </div>
        </div>

        {/* Per-Job Isolated Stats Ledger */}
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-rule text-num font-mono">
          <div>
            <dt className="text-caption font-ui uppercase text-ink-muted">
              Coverage
            </dt>
            <dd className="text-ink font-semibold mt-0.5">
              {job.seen_count}/{job.total_mcqs}
            </dd>
          </div>
          <div>
            <dt className="text-caption font-ui uppercase text-ink-muted">
              Wrong Pool
            </dt>
            <dd
              className={`font-semibold mt-0.5 ${
                job.wrong_pool_count > 0 ? "text-sindoor" : "text-ink"
              }`}
            >
              {job.wrong_pool_count}
              {job.due_review_count > 0 ? ` (${job.due_review_count} due)` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-caption font-ui uppercase text-ink-muted">
              Last Mock
            </dt>
            <dd className="text-ink font-semibold mt-0.5">
              {job.last_mock_pct !== null
                ? `${Number(job.last_mock_pct).toFixed(1)}%`
                : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-caption font-ui uppercase text-ink-muted">
              Streak
            </dt>
            <dd className="text-ink font-semibold mt-0.5">
              {job.job_streak_days}d
            </dd>
          </div>
        </dl>

        {/* Secondary Card Controls */}
        <div className="flex flex-wrap items-center gap-3 pt-1 text-caption font-ui">
          {!isArchived ? (
            <>
              <button
                type="button"
                onClick={() => onEditGoal(job)}
                disabled={busy}
                className="text-lapis font-medium underline decoration-dotted underline-offset-4 hover:decoration-solid cursor-pointer disabled:opacity-50"
              >
                Edit test date &amp; target
              </button>
              <span className="text-rule-strong" aria-hidden="true">
                |
              </span>
              <button
                type="button"
                onClick={() => onArchive(job)}
                disabled={busy}
                className="text-ink-soft hover:text-sindoor transition-colors cursor-pointer disabled:opacity-50"
              >
                Archive job
              </button>
            </>
          ) : (
            onRestore && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onRestore(job)}
                disabled={busy}
              >
                Restore Job Track
              </Button>
            )
          )}
        </div>
      </div>

      {/* Perforated Right Admit Stub */}
      {!isArchived && (
        <div className="sm:w-44 border-t sm:border-t-0 sm:border-l border-dashed border-rule-strong bg-sunk px-5 py-4 sm:py-6 flex sm:flex-col items-center justify-between sm:justify-center gap-3 text-center">
          <ReadinessSeal
            score={Number(job.readiness_score)}
            band=""
            isUnlocked={Number(job.readiness_score) > 0 || job.seen_count >= 20}
            answersTotal={job.seen_count}
            targetScore={job.target_score}
            size="sm"
          />
          <Link
            href={`/jobs/${job.slug}/home`}
            className="btn-lapis inline-flex items-center justify-center min-h-10 px-4 text-ui font-ui font-semibold whitespace-nowrap"
          >
            Continue
            <span aria-hidden="true" className="ml-1.5">
              →
            </span>
          </Link>
        </div>
      )}
    </article>
  );
}
