import Link from "next/link";
import type { JobProgressPayload } from "@/lib/types/candidate";
import { ReadinessSeal } from "@/components/ui/ReadinessSeal";
import { CoverageStackBar } from "@/components/ui/InkProgressBar";
import { SubjectLedgerTable } from "@/components/progress/SubjectLedgerTable";
import { MockTrendChart } from "@/components/progress/MockTrendChart";
import { KashiHeatmap } from "@/components/progress/KashiHeatmap";
import { ACCENT_BADGE, ACCENT_TOP_BORDER } from "@/components/jobs/accentStyles";

interface JobProgressDashboardProps {
  progress: JobProgressPayload;
  todayIso: string;
  readOnly?: boolean;
}

export function JobProgressDashboard({
  progress,
  todayIso,
  readOnly = false,
}: JobProgressDashboardProps) {
  const { job, enrollment, readiness, coverage, accuracy, activity, subjects, mock_trend } =
    progress;
  const base = `/jobs/${job.slug}`;
  const covPct = Number(coverage.coverage_pct || 0).toFixed(1);

  return (
    <div className="space-y-6">
      {/* Zone 1: Wax Seal & Plain-English Narrative Header */}
      <section
        className={`sheet-card border-t-3 ${ACCENT_TOP_BORDER[job.theme_accent]} p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center`}
      >
        <div className="lg:col-span-3 flex justify-center">
          <ReadinessSeal
            score={Number(readiness.score)}
            band={readiness.band}
            isUnlocked={readiness.is_unlocked}
            answersTotal={accuracy.answers_total}
            targetScore={enrollment.target_score}
            formula={readiness.formula_breakdown}
            size="lg"
          />
        </div>

        <div className="lg:col-span-6 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase ${ACCENT_BADGE[job.theme_accent]}`}
            >
              {job.agency_short}
            </span>
            <span className="text-caption font-mono text-ink-muted mono-condensed">
              ROLL NO {job.roll_number}
            </span>
            {readOnly && (
              <span className="px-2 py-0.5 rounded-xs border border-sindoor-border bg-sindoor-tint text-sindoor text-caption font-mono uppercase">
                Staff Read-Only Mirror
              </span>
            )}
          </div>

          <h1 className="font-display text-display-m text-ink leading-tight">
            {job.title} — Progress Ledger
          </h1>

          <p className="font-read text-body text-ink-soft">
            Covered{" "}
            <strong className="font-mono text-ink">{covPct}%</strong> of the{" "}
            {job.short_title} bank, mastered{" "}
            <strong className="font-mono text-sabz">
              {coverage.mastered_count}
            </strong>{" "}
            MCQs, with{" "}
            <strong className="font-mono text-sindoor">
              {coverage.wrong_pool_count}
            </strong>{" "}
            in the wrong recovery pool
            {coverage.due_review_count > 0
              ? ` (${coverage.due_review_count} due today)`
              : ""}
            .
          </p>

          {/* Transparent Formula Breakdown */}
          <div className="rounded-sm border border-rule bg-sunk px-3.5 py-2.5 text-caption font-mono text-ink-soft space-y-1">
            {readiness.has_full_mock ? (
              <p>
                Formula: 0.45 × Mastery (
                {Number(readiness.formula_breakdown.mastery_weighted_pct).toFixed(1)}
                %) + 0.35 × Last-3 Mock Avg (
                {Number(readiness.formula_breakdown.mock_avg_last3_pct ?? 0).toFixed(1)}
                %) + 0.20 × Recent-200 Acc (
                {Number(readiness.formula_breakdown.recent_accuracy_pct).toFixed(1)}
                %)
              </p>
            ) : (
              <p>
                Pre-Mock Formula: 0.65 × Mastery (
                {Number(readiness.formula_breakdown.mastery_weighted_pct).toFixed(1)}
                %) + 0.35 × Recent-200 Acc (
                {Number(readiness.formula_breakdown.recent_accuracy_pct).toFixed(1)}
                %) · Take 1 Full Mock to unlock mock weighting.
              </p>
            )}
          </div>
        </div>

        {/* Countdown & Pace Box */}
        <div className="lg:col-span-3 rounded-sm border border-dashed border-rule-strong bg-sunk p-4 space-y-2.5">
          <span className="block text-caption font-mono uppercase text-ink-muted">
            Exam Countdown &amp; Pace
          </span>
          <p className="font-display text-display-m text-ink leading-none">
            {enrollment.days_left === null
              ? "No Date Set"
              : enrollment.days_left > 0
                ? `${enrollment.days_left} days left`
                : enrollment.days_left === 0
                  ? "Test Today"
                  : "Date Passed"}
          </p>
          <p className="text-caption font-mono text-ink-soft">
            Target: {enrollment.target_score}% · Unseen: {coverage.unseen_count}
          </p>
          {enrollment.daily_pace_needed !== null &&
            enrollment.daily_pace_needed > 0 && (
              <p className="text-caption font-mono font-semibold text-turmeric-ink">
                ~{enrollment.daily_pace_needed} unseen MCQs/day to finish bank
              </p>
            )}
          {!readOnly && (
            <Link
              href={`${base}/home`}
              className="inline-block text-caption font-ui font-medium text-lapis underline decoration-dotted"
            >
              Adjust date or target →
            </Link>
          )}
        </div>
      </section>

      {/* Zone 2: 4-Tone Coverage Strip & Accuracy Cards */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 sheet-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-section font-ui font-semibold text-ink">
              Syllabus Mastery Coverage
            </h2>
            <span className="text-caption font-mono text-ink-muted">
              {coverage.seen_count} / {coverage.total_mcqs} seen ({covPct}%)
            </span>
          </div>

          <CoverageStackBar
            total={coverage.total_mcqs}
            mastered={coverage.mastered_count}
            correct1={coverage.correct1_count}
            wrongPool={coverage.wrong_pool_count}
            unseen={coverage.unseen_count}
          />

          {!readOnly && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-rule text-caption font-ui">
              {coverage.wrong_pool_count > 0 && (
                <Link
                  href={`${base}/prepare?pool=wrong&count=20`}
                  className="px-3 py-1.5 rounded-sm border border-sindoor-border bg-sindoor-tint text-sindoor font-semibold hover:underline"
                >
                  Fix Wrong Pool ({coverage.wrong_pool_count}) →
                </Link>
              )}
              {coverage.due_review_count > 0 && (
                <Link
                  href={`${base}/prepare?pool=wrong&count=${Math.max(10, coverage.due_review_count)}`}
                  className="px-3 py-1.5 rounded-sm border border-turmeric-border bg-turmeric-tint text-turmeric-ink font-semibold hover:underline"
                >
                  Clear Due Today ({coverage.due_review_count}) →
                </Link>
              )}
              <Link
                href={`${base}/bank?state=bookmarked`}
                className="px-3 py-1.5 rounded-sm border border-rule bg-sunk text-ink-soft hover:text-ink font-medium"
              >
                Bookmarked ({coverage.bookmarked_count}) →
              </Link>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 sheet-card p-5 sm:p-6 flex flex-col justify-between gap-4">
          <h2 className="text-section font-ui font-semibold text-ink">
            Accuracy Ledger
          </h2>

          <dl className="grid grid-cols-3 gap-3 font-mono">
            <div className="rounded-sm border border-rule bg-sunk p-3">
              <dt className="text-caption font-ui uppercase text-ink-muted">
                Overall
              </dt>
              <dd className="text-num font-semibold text-ink mt-1">
                {accuracy.answers_total > 0
                  ? `${Number(accuracy.overall_pct).toFixed(1)}%`
                  : "—"}
              </dd>
            </div>
            <div className="rounded-sm border border-rule bg-sunk p-3">
              <dt className="text-caption font-ui uppercase text-ink-muted">
                Last 7d
              </dt>
              <dd className="text-num font-semibold text-lapis mt-1">
                {accuracy.answers_total > 0
                  ? `${Number(accuracy.last_7d_pct).toFixed(1)}%`
                  : "—"}
              </dd>
            </div>
            <div className="rounded-sm border border-rule bg-sunk p-3">
              <dt className="text-caption font-ui uppercase text-ink-muted">
                Last 200
              </dt>
              <dd className="text-num font-semibold text-ink mt-1">
                {accuracy.answers_total > 0
                  ? `${Number(accuracy.recent_200_pct).toFixed(1)}%`
                  : "—"}
              </dd>
            </div>
          </dl>

          <p className="text-caption font-mono text-ink-muted">
            {accuracy.answers_correct} correct out of {accuracy.answers_total}{" "}
            total answers in {job.short_title}
          </p>
        </div>
      </section>

      {/* Zone 3: Syllabus Subject Ledger */}
      <SubjectLedgerTable
        subjects={subjects}
        jobSlug={job.slug}
        readOnly={readOnly}
      />

      {/* Zone 4: Hand-Ruled Mock Trend SVG Chart */}
      <MockTrendChart
        points={mock_trend}
        targetScore={enrollment.target_score}
        passingScore={job.passing_percentage}
        jobSlug={job.slug}
        readOnly={readOnly}
      />

      {/* Zone 5: 12-Week Kashi Tile Activity Heatmap */}
      <KashiHeatmap
        heatmap={activity.heatmap_84d}
        dailyGoal={enrollment.daily_goal_mcqs}
        todayIso={todayIso}
        streakDays={activity.job_streak_days}
        studySeconds={activity.study_seconds}
        prepareSessions={activity.prepare_sessions_completed}
        mocksFull={activity.mocks_full_completed}
      />
    </div>
  );
}
