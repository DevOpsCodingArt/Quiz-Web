import Link from "next/link";
import type {
  PrepareSummaryPayload,
  SessionJobMeta,
  SessionReviewPayload,
} from "@/lib/types/session";
import { InkProgressBar } from "@/components/ui/InkProgressBar";
import { CheckedPaperReview } from "@/components/review/CheckedPaperReview";
import { ACCENT_BADGE } from "@/components/jobs/accentStyles";

interface PrepareSummaryViewProps {
  summary: PrepareSummaryPayload;
  review: SessionReviewPayload;
  job: SessionJobMeta;
}

export function PrepareSummaryView({
  summary,
  review,
  job,
}: PrepareSummaryViewProps) {
  const base = `/jobs/${job.slug}`;
  const pctNum = Number(summary.percentage || 0);
  const mins = Math.floor(summary.duration_seconds / 60);
  const secs = summary.duration_seconds % 60;
  const durationText = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;

  return (
    <div className="min-h-dvh bg-paper text-ink">
      {/* Compact Header */}
      <header className="sticky top-0 z-20 border-b border-rule bg-sheet/95">
        <div className="mx-auto max-w-narrow px-4 sm:px-6 h-topbar flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase shrink-0 ${ACCENT_BADGE[job.theme_accent]}`}
            >
              {job.agency_short}
            </span>
            <span className="text-ui font-ui font-semibold text-ink truncate">
              {job.short_title} · Prepare Summary
            </span>
          </div>

          <Link
            href={`${base}/home`}
            className="text-caption font-ui font-semibold text-lapis hover:underline shrink-0"
          >
            ← Back to Job Hub
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-narrow px-4 sm:px-6 py-8 space-y-8">
        {/* Gazette Summary Sheet */}
        <section className="gazette-frame p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-dashed border-rule-strong pb-5">
            <div className="space-y-1">
              <p className="text-caption font-mono uppercase tracking-wider text-lapis font-semibold">
                Prepare Paper Complete
              </p>
              <h1 className="font-display text-display-m sm:text-display-l text-ink">
                {review.title}
              </h1>
              <p className="text-caption font-mono text-ink-soft">
                {job.title} · Time {durationText}
              </p>
            </div>

            <div className="sm:text-right">
              <div className="font-display text-display-xl text-ink leading-none">
                {summary.correct}
                <span className="text-display-m text-ink-muted">
                  /{summary.total_questions}
                </span>
              </div>
              <p className="mt-1 text-num font-mono font-semibold text-lapis">
                {pctNum.toFixed(1)}% · Avg {Number(summary.avg_sec_per_answered).toFixed(0)}s/MCQ
                <span className="text-ink-muted font-normal">
                  {" "}
                  (exam pace {Number(summary.exam_pace_sec).toFixed(0)}s)
                </span>
              </p>
            </div>
          </div>

          {/* Mastery Loop Delta Wells */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-sm border border-sabz-border bg-sabz-tint p-4 space-y-1">
              <span className="text-caption font-mono uppercase text-sabz font-semibold">
                Mastery Gained
              </span>
              <p className="text-display-m font-display text-sabz">
                +{summary.newly_mastered} Mastered
              </p>
              <p className="text-caption font-ui text-ink-soft">
                Answered right twice in a row with confidence
              </p>
            </div>

            <div className="rounded-sm border border-sindoor-border bg-sindoor-tint p-4 space-y-1">
              <span className="text-caption font-mono uppercase text-sindoor font-semibold">
                Mistake Recovery Loop
              </span>
              <p className="text-display-m font-display text-sindoor">
                +{summary.added_to_wrong} In Wrong Pool
              </p>
              <p className="text-caption font-ui text-ink-soft">
                Scheduled automatically for spaced revision
              </p>
            </div>
          </div>

          {/* Per-Subject Mini Ledger */}
          {summary.by_subject.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-caption font-mono uppercase tracking-wider text-ink-muted">
                Subject Breakdown
              </h2>
              <div className="divide-y divide-rule border-y border-rule">
                {summary.by_subject.map((subj, idx) => {
                  const subjPct =
                    subj.total > 0
                      ? Math.round((subj.correct / subj.total) * 100)
                      : 0;
                  return (
                    <div
                      key={subj.subject_id}
                      className="py-2.5 grid grid-cols-12 items-center gap-3"
                    >
                      <span className="col-span-5 sm:col-span-5 text-ui font-ui text-ink truncate">
                        {subj.subject_name}
                      </span>
                      <div className="col-span-4 sm:col-span-5">
                        <InkProgressBar
                          value={subjPct}
                          tone={
                            subjPct >= 75
                              ? "sabz"
                              : subjPct >= 50
                                ? "lapis"
                                : "sindoor"
                          }
                          index={idx}
                          label={`${subj.subject_name} accuracy ${subjPct}%`}
                        />
                      </div>
                      <span className="col-span-3 sm:col-span-2 text-right text-caption font-mono font-semibold text-ink">
                        {subj.correct}/{subj.total}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {summary.wrong > 0 && (
              <Link
                href={`${base}/prepare?pool=wrong&count=${Math.max(10, summary.wrong)}`}
                className="btn-turmeric inline-flex items-center justify-center min-h-11 px-5 text-ui font-ui font-semibold"
              >
                Drill Wrong Pool Now ({summary.wrong}) →
              </Link>
            )}
            <Link
              href={`${base}/prepare`}
              className="btn-lapis inline-flex items-center justify-center min-h-11 px-5 text-ui font-ui font-semibold"
            >
              New Prepare Paper
            </Link>
            <Link
              href={`${base}/home`}
              className="inline-flex items-center justify-center min-h-11 px-4 rounded-sm border border-rule-strong text-ui font-ui font-medium text-ink hover:bg-paper-hover"
            >
              Back to Job Hub
            </Link>
          </div>
        </section>

        {/* Checked Paper Review */}
        <CheckedPaperReview review={review} />
      </main>
    </div>
  );
}
