"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import type {
  JobAnnouncementItem,
  JobProgressPayload,
} from "@/lib/types/candidate";
import { ReadinessSeal } from "@/components/ui/ReadinessSeal";
import { CoverageStackBar } from "@/components/ui/InkProgressBar";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { ACCENT_BADGE, ACCENT_TOP_BORDER } from "@/components/jobs/accentStyles";

interface JobHubWorkspaceProps {
  progress: JobProgressPayload;
  announcements: JobAnnouncementItem[];
}

export function JobHubWorkspace({
  progress,
  announcements,
}: JobHubWorkspaceProps) {
  const router = useRouter();
  const {
    job,
    enrollment,
    readiness,
    coverage,
    accuracy,
    activity,
    subjects,
    active_prepare_session,
  } = progress;

  const [editOpen, setEditOpen] = useState(false);
  const [editTestDate, setEditTestDate] = useState(enrollment.test_date ?? "");
  const [editTarget, setEditTarget] = useState(enrollment.target_score);
  const [editDailyGoal, setEditDailyGoal] = useState(
    enrollment.daily_goal_mcqs
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const base = `/jobs/${job.slug}`;
  const weakestSubject = subjects[0] ?? null;

  const countdownLabel =
    enrollment.days_left === null
      ? "Test date not set"
      : enrollment.days_left > 0
        ? `Test in ${enrollment.days_left} days`
        : enrollment.days_left === 0
          ? "Test day is today"
          : "Test date passed";

  const penaltyLabel =
    Number(job.negative_marking_penalty) > 0
      ? `-${Number(job.negative_marking_penalty).toFixed(2)} negative`
      : "No negative marking";

  async function handleSaveGoal() {
    setSaving(true);
    setSaveError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Session expired. Please sign in again.");

      const { error } = await supabase
        .from("user_exam_enrollments")
        .update({
          test_date: editTestDate || null,
          target_score: editTarget,
          daily_goal_mcqs: editDailyGoal,
        })
        .eq("user_id", user.id)
        .eq("exam_id", job.exam_id);

      if (error) throw new Error(error.message);

      setEditOpen(false);
      router.refresh();
    } catch (err) {
      setSaveError(formatAppError(err, "Could not save changes."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Zone 1: Full Admit-Card Header */}
      <section
        className={`sheet-card border-t-3 ${ACCENT_TOP_BORDER[job.theme_accent]} p-5 sm:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6`}
      >
        <div className="space-y-3 min-w-0 flex-1">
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
            <span
              className={`px-2 py-0.5 rounded-xs border text-caption font-mono uppercase font-semibold ${
                job.access_policy === "open_free"
                  ? "border-sabz-border bg-sabz-tint text-sabz"
                  : "border-lapis-border bg-lapis-tint text-lapis"
              }`}
            >
              {job.access_policy === "open_free"
                ? "Free Open"
                : (job.access_price_pkr ?? 0) > 0
                  ? `PKR ${job.access_price_pkr}`
                  : "Approval Required"}
            </span>
            {job.bps_scale && (
              <span className="text-caption font-mono uppercase text-ink-muted">
                {job.bps_scale}
              </span>
            )}
            <span className="text-caption font-mono text-ink-muted" aria-hidden="true">
              ·
            </span>
            <span className="text-caption font-mono text-ink-soft mono-condensed">
              ROLL NO {job.roll_number}
            </span>
          </div>

          <div>
            <h1 className="font-display text-display-m sm:text-display-l text-ink leading-tight">
              {job.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-ui font-ui text-ink-soft">
              <span>
                Target{" "}
                <strong className="font-mono text-ink">
                  {enrollment.target_score}%
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  enrollment.days_left !== null &&
                  enrollment.days_left >= 0 &&
                  enrollment.days_left <= 14
                    ? "text-turmeric-ink font-semibold"
                    : ""
                }
              >
                {countdownLabel}
              </span>
              {enrollment.daily_pace_needed !== null &&
                enrollment.daily_pace_needed > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-caption text-ink-soft">
                      Pace: {enrollment.daily_pace_needed} unseen/day
                    </span>
                  </>
                )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => {
                setEditTestDate(enrollment.test_date ?? "");
                setEditTarget(enrollment.target_score);
                setEditDailyGoal(enrollment.daily_goal_mcqs);
                setSaveError(null);
                setEditOpen(true);
              }}
              className="text-caption font-ui font-medium text-lapis underline decoration-dotted underline-offset-4 hover:decoration-solid cursor-pointer"
            >
              Edit test date, target &amp; daily goal
            </button>
            {job.apply_url && (
              <a
                href={job.apply_url}
                target="_blank"
                rel="noreferrer"
                className="text-caption font-mono font-semibold text-lapis hover:underline"
              >
                Official Apply Portal ↗
              </a>
            )}
          </div>
        </div>

        <div className="self-center md:self-auto shrink-0 pt-3 md:pt-0 border-t md:border-t-0 md:border-l border-dashed border-rule-strong md:pl-6 w-full md:w-auto flex justify-center">
          <ReadinessSeal
            score={Number(readiness.score)}
            band={readiness.band}
            isUnlocked={readiness.is_unlocked}
            answersTotal={accuracy.answers_total}
            targetScore={enrollment.target_score}
            formula={readiness.formula_breakdown}
            size="md"
          />
        </div>
      </section>

      {/* Zone 2: Resume Strip or First-10 Onboarding Strip */}
      {active_prepare_session ? (
        <section className="sheet-card border-l-4 border-l-turmeric p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-caption font-mono uppercase tracking-wider text-turmeric-ink font-semibold">
              Unfinished Prepare Session
            </p>
            <p className="text-body font-ui font-semibold text-ink">
              {active_prepare_session.title} —{" "}
              <span className="font-mono">
                {active_prepare_session.answered_count}/
                {active_prepare_session.total_questions}
              </span>{" "}
              answered
            </p>
          </div>
          <Link
            href={`/prepare/session/${active_prepare_session.session_id}`}
            className="btn-lapis inline-flex items-center justify-center min-h-10 px-4 text-ui font-ui font-semibold whitespace-nowrap"
          >
            Resume Session →
          </Link>
        </section>
      ) : accuracy.answers_total === 0 ? (
        <section className="sheet-card border-l-4 border-l-firoza p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-caption font-mono uppercase tracking-wider text-firoza font-semibold">
              Baseline Step
            </p>
            <p className="text-body font-ui text-ink">
              Answer <strong>20 MCQs</strong> in Prepare Mode to unlock your{" "}
              {job.short_title} Readiness Seal.
            </p>
          </div>
          <Link
            href={`${base}/prepare`}
            className="btn-lapis inline-flex items-center justify-center min-h-10 px-4 text-ui font-ui font-semibold whitespace-nowrap"
          >
            Start First 10 MCQs →
          </Link>
        </section>
      ) : null}

      {/* Zone 3: Asymmetric Two Doors (Prepare 7 cols + Mock Hall 5 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Door 1: Prepare Mode — THE ONE TURMERIC ACCENT */}
        <div className="lg:col-span-7 sheet-card p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-caption font-mono uppercase tracking-wider text-lapis font-semibold">
                Learning Mode · Instant Explanations
              </span>
              <span className="text-caption font-mono text-ink-muted">
                {coverage.total_mcqs} MCQs in bank
              </span>
            </div>

            <div>
              <h2 className="font-display text-display-m text-ink">
                Prepare Mode
              </h2>
              <p className="mt-1.5 text-body font-ui text-ink-soft">
                Build a custom drill by subject, smart pool, and count. Every
                wrong answer moves into your revision pool automatically.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2">
              <div className="rounded-sm border border-rule bg-sunk p-3">
                <span className="block text-caption font-ui uppercase text-ink-muted">
                  Unseen
                </span>
                <span className="block text-num font-mono font-semibold text-ink mt-0.5">
                  {coverage.unseen_count}
                </span>
              </div>
              <div className="rounded-sm border border-rule bg-sunk p-3">
                <span className="block text-caption font-ui uppercase text-ink-muted">
                  Wrong Pool
                </span>
                <span
                  className={`block text-num font-mono font-semibold mt-0.5 ${
                    coverage.wrong_pool_count > 0 ? "text-sindoor" : "text-ink"
                  }`}
                >
                  {coverage.wrong_pool_count}
                </span>
              </div>
              <div className="rounded-sm border border-rule bg-sunk p-3">
                <span className="block text-caption font-ui uppercase text-ink-muted">
                  Due Review
                </span>
                <span
                  className={`block text-num font-mono font-semibold mt-0.5 ${
                    coverage.due_review_count > 0
                      ? "text-turmeric-ink"
                      : "text-ink"
                  }`}
                >
                  {coverage.due_review_count}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-rule">
            <span className="text-caption font-ui text-ink-muted">
              No negative marking · Stress-free learning
            </span>
            <Link
              href={`${base}/prepare`}
              className="btn-turmeric inline-flex items-center justify-center min-h-11 px-5 text-ui font-ui font-semibold"
            >
              Open Prepare Sheet →
            </Link>
          </div>
        </div>

        {/* Door 2: Mock Hall — Inverted Exam Card */}
        <div className="lg:col-span-5 rounded-md bg-paper-inverted text-ink-inverted border border-rule-strong p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-caption font-mono uppercase tracking-wider opacity-80">
                Examination Hall · Strict Timer
              </span>
            </div>

            <div>
              <h2 className="font-display text-display-m leading-tight">
                Mock Test
              </h2>
              <p className="mt-1.5 text-ui font-ui opacity-85">
                Timed {job.agency_short} pattern simulation with official
                subject weights and OMR review at submission.
              </p>
            </div>

            <div className="flex flex-wrap gap-2 pt-1 text-caption font-mono">
              <span className="px-2 py-1 rounded-xs border border-rule-strong/40">
                {job.mock_total_questions} MCQs
              </span>
              <span className="px-2 py-1 rounded-xs border border-rule-strong/40">
                {job.mock_duration_minutes} mins
              </span>
              <span className="px-2 py-1 rounded-xs border border-rule-strong/40">
                {penaltyLabel}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-3 pt-3 border-t border-rule-strong/30 text-num font-mono">
              <div>
                <dt className="text-caption font-ui uppercase opacity-75">
                  Last Mock
                </dt>
                <dd className="font-semibold mt-0.5">
                  {activity.last_mock_pct !== null
                    ? `${Number(activity.last_mock_pct).toFixed(1)}%`
                    : "Not taken"}
                </dd>
              </div>
              <div>
                <dt className="text-caption font-ui uppercase opacity-75">
                  Best Mock
                </dt>
                <dd className="font-semibold mt-0.5">
                  {activity.best_mock_pct !== null
                    ? `${Number(activity.best_mock_pct).toFixed(1)}%`
                    : "—"}
                </dd>
              </div>
            </dl>
          </div>

          <div className="pt-2">
            <Link
              href={`${base}/mock`}
              className="w-full inline-flex items-center justify-center min-h-11 px-4 rounded-sm border border-rule-strong bg-sheet text-ink hover:bg-paper-hover text-ui font-ui font-semibold transition-colors"
            >
              Enter Mock Hall →
            </Link>
          </div>
        </div>
      </section>

      {/* Zone 4: Today's Ledger & Smart Examiner Shortcuts */}
      <section className="sheet-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-section font-ui font-semibold text-ink">
            Today&apos;s Ledger &amp; Coverage
          </h2>
          <Link
            href={`${base}/progress`}
            className="text-caption font-ui font-semibold text-lapis hover:underline"
          >
            Full Progress Report →
          </Link>
        </div>

        <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 pb-4 border-b border-rule text-num font-mono">
          <div>
            <dt className="text-caption font-ui uppercase text-ink-muted">
              Today&apos;s Goal
            </dt>
            <dd className="text-ink font-semibold mt-0.5">
              {activity.today_answers} / {enrollment.daily_goal_mcqs}
            </dd>
          </div>
          <div>
            <dt className="text-caption font-ui uppercase text-ink-muted">
              Job Streak
            </dt>
            <dd className="text-ink font-semibold mt-0.5">
              {activity.job_streak_days}d
            </dd>
          </div>
          <div>
            <dt className="text-caption font-ui uppercase text-ink-muted">
              7d Accuracy
            </dt>
            <dd className="text-ink font-semibold mt-0.5">
              {accuracy.answers_total > 0
                ? `${Math.round(Number(accuracy.last_7d_pct))}%`
                : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-caption font-ui uppercase text-ink-muted">
              Bank Coverage
            </dt>
            <dd className="text-ink font-semibold mt-0.5">
              {Math.round(Number(coverage.coverage_pct))}% ({coverage.seen_count}
              /{coverage.total_mcqs})
            </dd>
          </div>
        </dl>

        <CoverageStackBar
          total={coverage.total_mcqs}
          mastered={coverage.mastered_count}
          correct1={coverage.correct1_count}
          wrongPool={coverage.wrong_pool_count}
          unseen={coverage.unseen_count}
        />

        {/* Smart Examiner Shortcuts */}
        <div className="pt-2 flex flex-wrap items-center gap-2.5">
          {coverage.wrong_pool_count > 0 && (
            <Link
              href={`${base}/prepare?pool=wrong&count=20`}
              className="inline-flex items-center min-h-9 px-3 rounded-sm border border-sindoor/40 bg-sindoor-tint text-sindoor text-caption font-ui font-semibold hover:underline"
            >
              Fix {coverage.wrong_pool_count} Wrong →
            </Link>
          )}
          {coverage.due_review_count > 0 && (
            <Link
              href={`${base}/prepare?pool=wrong&count=20`}
              className="inline-flex items-center min-h-9 px-3 rounded-sm border border-turmeric-border bg-turmeric-tint text-turmeric-ink text-caption font-ui font-semibold hover:underline"
            >
              Review {coverage.due_review_count} Due →
            </Link>
          )}
          {weakestSubject && (
            <Link
              href={`${base}/prepare?subject=${weakestSubject.subject_id}&pool=mix&count=20`}
              className="inline-flex items-center min-h-9 px-3 rounded-sm border border-lapis-border bg-lapis-tint text-lapis text-caption font-ui font-semibold hover:underline"
            >
              Drill Weakest: {weakestSubject.name} (
              {Math.round(Number(weakestSubject.mastery_pct))}%) →
            </Link>
          )}
          <Link
            href={`${base}/bank`}
            className="inline-flex items-center min-h-9 px-3 rounded-sm border border-rule bg-sunk text-ink-soft hover:text-ink text-caption font-ui font-medium"
          >
            Browse Question Bank ({coverage.bookmarked_count} saved)
          </Link>
        </div>
      </section>

      {/* Zone 5: Official Announcements */}
      {announcements.length > 0 && (
        <section className="sheet-card p-5 sm:p-6 space-y-3">
          <h2 className="text-section font-ui font-semibold text-ink">
            Official Updates &amp; Notices
          </h2>
          <ul className="divide-y divide-rule">
            {announcements.map((item) => (
              <li
                key={item.id}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <span className="inline-block mr-2 px-1.5 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                    {item.kind.replace("_", " ")}
                  </span>
                  <span className="text-ui font-ui font-semibold text-ink">
                    {item.title}
                  </span>
                  {item.body_md && (
                    <p className="mt-1 text-caption font-ui text-ink-soft">
                      {item.body_md}
                    </p>
                  )}
                </div>
                {item.official_url && (
                  <a
                    href={item.official_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-caption font-ui font-semibold text-lapis hover:underline shrink-0"
                  >
                    Official link ↗
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Inline Goal & Test Date Modal */}
      <ConfirmDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Update ${job.short_title} Goal`}
        description="Your exam countdown and daily pace adjust strictly for this job track."
      >
        <div className="space-y-4">
          <div>
            <label
              htmlFor="hub-test-date"
              className="block text-caption font-ui font-semibold uppercase tracking-wide text-ink-soft mb-1"
            >
              Target Test Date (optional)
            </label>
            <input
              id="hub-test-date"
              type="date"
              value={editTestDate}
              onChange={(e) => setEditTestDate(e.target.value)}
              className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-mono text-ink"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="hub-target-score"
                className="text-caption font-ui font-semibold uppercase tracking-wide text-ink-soft"
              >
                Target Score
              </label>
              <span className="text-ui font-mono font-semibold text-lapis">
                {editTarget}%
              </span>
            </div>
            <input
              id="hub-target-score"
              type="range"
              min={50}
              max={95}
              step={5}
              value={editTarget}
              onChange={(e) => setEditTarget(Number(e.target.value))}
              className="w-full accent-lapis cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="hub-daily-goal"
                className="text-caption font-ui font-semibold uppercase tracking-wide text-ink-soft"
              >
                Daily Goal (MCQs/day)
              </label>
              <span className="text-ui font-mono font-semibold text-lapis">
                {editDailyGoal} MCQs
              </span>
            </div>
            <input
              id="hub-daily-goal"
              type="range"
              min={10}
              max={100}
              step={10}
              value={editDailyGoal}
              onChange={(e) => setEditDailyGoal(Number(e.target.value))}
              className="w-full accent-lapis cursor-pointer"
            />
          </div>

          {saveError && (
            <p
              role="alert"
              className="text-caption font-ui text-sindoor bg-sindoor-tint border border-sindoor/30 rounded-sm px-3 py-2"
            >
              {saveError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-rule">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              variant="lapis"
              size="sm"
              onClick={handleSaveGoal}
              disabled={saving}
            >
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </div>
      </ConfirmDialog>
    </div>
  );
}
