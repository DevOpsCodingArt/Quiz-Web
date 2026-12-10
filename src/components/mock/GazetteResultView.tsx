import Link from "next/link";
import type { MockResultData } from "@/lib/data/mock";
import { InkProgressBar } from "@/components/ui/InkProgressBar";
import { CheckedPaperReview } from "@/components/review/CheckedPaperReview";
import { ACCENT_BADGE } from "@/components/jobs/accentStyles";

interface GazetteResultViewProps {
  result: MockResultData;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function formatResultDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-PK", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function GazetteResultView({ result }: GazetteResultViewProps) {
  const { review, attempt, job, rollNumber, targetScore, candidateName, deltaPct } =
    result;
  const base = `/jobs/${job.slug}`;

  const finalScore = Number(attempt.final_score ?? 0);
  const maxScore = Number(attempt.max_score ?? attempt.total_questions);
  const pct = Number(attempt.percentage ?? 0);
  const rawScore = Number(attempt.raw_score ?? 0);
  const deduction = Number(attempt.negative_deduction ?? 0);
  const passed = pct >= job.passing_percentage;
  const hitTarget = pct >= targetScore;
  const changedWrong =
    review.insights?.wrong_after_changing_answer ??
    (review as { changed_to_wrong?: number }).changed_to_wrong ??
    0;

  return (
    <div className="min-h-dvh bg-paper text-ink">
      {/* Compact Header */}
      <header className="sticky top-0 z-20 border-b border-rule bg-sheet/95">
        <div className="mx-auto max-w-app px-4 sm:px-6 h-topbar flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase shrink-0 ${ACCENT_BADGE[job.theme_accent]}`}
            >
              {job.agency_short}
            </span>
            <span className="text-ui font-ui font-semibold text-ink truncate">
              {job.short_title} · {attempt.title}
            </span>
          </div>

          <div className="flex items-center gap-4 text-caption font-ui shrink-0">
            <Link href={`${base}/mock`} className="text-lapis font-semibold hover:underline">
              Mock Hall
            </Link>
            <Link href={`${base}/home`} className="text-ink-soft hover:text-ink">
              Job Hub
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-app px-4 sm:px-6 py-8 space-y-8">
        {/* Zone 1: Double-Ruled Gazette Result Card */}
        <section className="gazette-frame mx-auto max-w-narrow p-6 sm:p-8 space-y-6">
          {/* Official Masthead */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-dashed border-rule-strong pb-4">
            <div className="space-y-1">
              <p className="text-caption font-mono uppercase tracking-widest text-lapis font-semibold">
                Official Mock Result Card
              </p>
              <h1 className="font-display text-display-m sm:text-display-l text-ink">
                {job.title}
              </h1>
              <p className="text-caption font-mono text-ink-soft">
                {candidateName} ·{" "}
                <span className="mono-condensed">ROLL NO {rollNumber}</span> ·{" "}
                {attempt.title} · {formatResultDate(attempt.created_at)}
              </p>
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
              <span
                className={`px-2.5 py-1 rounded-xs border text-caption font-mono font-semibold uppercase ${
                  hitTarget
                    ? "border-sabz-border bg-sabz-tint text-sabz"
                    : passed
                      ? "border-lapis-border bg-lapis-tint text-lapis"
                      : "border-sindoor-border bg-sindoor-tint text-sindoor"
                }`}
              >
                {hitTarget
                  ? "Target Met"
                  : passed
                    ? `Passed (${job.passing_percentage}%)`
                    : `Below Pass (${job.passing_percentage}%)`}
              </span>
              {attempt.was_auto_submitted && (
                <span className="px-2 py-1 rounded-xs border border-rule bg-sunk text-caption font-mono text-ink-muted">
                  Auto-submitted
                </span>
              )}
            </div>
          </div>

          {/* Hero Score Block */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <span className="font-display text-display-xl text-ink leading-none">
                  {finalScore.toFixed(2)}
                </span>
                <span className="font-mono text-section text-ink-muted">
                  / {maxScore.toFixed(2)} ({pct.toFixed(1)}%)
                </span>
                {deltaPct !== null && deltaPct !== 0 && (
                  <span
                    className={`px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold ${
                      deltaPct > 0
                        ? "border-sabz-border bg-sabz-tint text-sabz"
                        : "border-sindoor-border bg-sindoor-tint text-sindoor"
                    }`}
                  >
                    {deltaPct > 0 ? `▲ +${deltaPct}%` : `▼ ${deltaPct}%`} vs prev
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-caption font-mono text-ink-muted">
                Target Score: {targetScore}% · Time:{" "}
                {formatDuration(attempt.duration_seconds)}
              </p>
            </div>
          </div>

          {/* Marking Breakdown Strip */}
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-rule font-mono">
            <div className="rounded-sm border border-sabz-border bg-sabz-tint p-3">
              <dt className="text-caption font-ui uppercase text-sabz">
                ✓ Correct
              </dt>
              <dd className="text-num font-semibold text-sabz mt-0.5">
                {attempt.correct} (+{rawScore.toFixed(2)})
              </dd>
            </div>
            <div className="rounded-sm border border-sindoor-border bg-sindoor-tint p-3">
              <dt className="text-caption font-ui uppercase text-sindoor">
                ✗ Wrong
              </dt>
              <dd className="text-num font-semibold text-sindoor mt-0.5">
                {attempt.wrong} (-{deduction.toFixed(2)})
              </dd>
            </div>
            <div className="rounded-sm border border-rule bg-sunk p-3">
              <dt className="text-caption font-ui uppercase text-ink-muted">
                Skipped
              </dt>
              <dd className="text-num font-semibold text-ink mt-0.5">
                {attempt.skipped} (0.00)
              </dd>
            </div>
            <div className="rounded-sm border border-rule bg-sunk p-3">
              <dt className="text-caption font-ui uppercase text-ink-muted">
                Mastered
              </dt>
              <dd className="text-num font-semibold text-lapis mt-0.5">
                +{attempt.newly_mastered}
              </dd>
            </div>
          </dl>

          {/* Negative-Marking & Answer-Change Forensic Insight */}
          {(deduction > 0 || changedWrong > 0) && (
            <div className="margin-note px-4 py-3 text-ui text-ink">
              <span className="font-mono text-caption font-semibold uppercase text-turmeric-ink block mb-0.5">
                Examiner Forensic Note
              </span>
              <p>
                {deduction > 0 && (
                  <>
                    You lost{" "}
                    <strong className="font-mono text-sindoor">
                      {deduction.toFixed(2)} marks
                    </strong>{" "}
                    to negative marking on {attempt.wrong} wrong guesses.{" "}
                  </>
                )}
                {changedWrong > 0 && (
                  <>
                    <strong className="font-mono">{changedWrong}</strong> wrong
                    answer{changedWrong === 1 ? " was" : "s were"} changed from
                    an earlier pick.
                  </>
                )}
              </p>
            </div>
          )}

          {/* Subject-Wise Marks Ledger */}
          {review.by_subject.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="text-caption font-mono uppercase tracking-wider text-ink-muted">
                Subject-Wise Marks Ledger
              </h2>
              <div className="overflow-x-auto border-y border-rule">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-rule text-caption font-mono uppercase text-ink-muted">
                      <th className="py-2 pr-3">Subject</th>
                      <th className="py-2 px-2 text-right">C / W / S</th>
                      <th className="py-2 px-2 text-right">Net Marks</th>
                      <th className="py-2 pl-3 w-32 hidden sm:table-cell">
                        Accuracy
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule text-ui font-ui">
                    {review.by_subject.map((s, idx) => {
                      const acc =
                        s.total > 0
                          ? Math.round((s.correct / s.total) * 100)
                          : 0;
                      const net = Number(s.marks_earned ?? s.correct);
                      return (
                        <tr key={s.subject_id}>
                          <td className="py-2.5 pr-3 font-medium text-ink">
                            {s.subject_name}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-caption whitespace-nowrap">
                            <span className="text-sabz">{s.correct}</span>
                            {" / "}
                            <span className="text-sindoor">{s.wrong}</span>
                            {" / "}
                            <span className="text-ink-muted">{s.skipped}</span>
                          </td>
                          <td
                            className={`py-2.5 px-2 text-right font-mono text-caption font-semibold whitespace-nowrap ${
                              net < 0 ? "text-sindoor" : "text-ink"
                            }`}
                          >
                            {net.toFixed(2)}
                          </td>
                          <td className="py-2.5 pl-3 hidden sm:table-cell">
                            <InkProgressBar
                              value={acc}
                              tone={
                                acc >= 75
                                  ? "sabz"
                                  : acc >= 50
                                    ? "lapis"
                                    : "sindoor"
                              }
                              index={idx}
                              label={`${s.subject_name} ${acc}%`}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Primary Recovery CTA */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {attempt.wrong > 0 && (
              <Link
                href={`${base}/prepare?pool=wrong&count=${Math.max(10, attempt.wrong)}`}
                className="btn-turmeric inline-flex items-center justify-center min-h-11 px-5 text-ui font-ui font-semibold"
              >
                Practice My Wrong Pool ({attempt.wrong} items) →
              </Link>
            )}
            <Link
              href={`${base}/mock`}
              className="btn-lapis inline-flex items-center justify-center min-h-11 px-5 text-ui font-ui font-semibold"
            >
              Back to Mock Hall
            </Link>
            <Link
              href={`${base}/progress`}
              className="inline-flex items-center justify-center min-h-11 px-4 rounded-sm border border-rule-strong text-ui font-ui font-medium text-ink hover:bg-paper-hover"
            >
              View Progress Ledger
            </Link>
          </div>
        </section>

        {/* Zone 2: The Checked Paper */}
        <div className="mx-auto max-w-narrow">
          <CheckedPaperReview
            review={review}
            showMarkedTab
            showMarksDelta
          />
        </div>
      </main>
    </div>
  );
}
