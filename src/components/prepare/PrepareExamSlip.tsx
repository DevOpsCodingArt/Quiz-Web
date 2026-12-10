"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import type { PrepareSetupData } from "@/lib/data/session";
import type { PoolMode, PreparePoolCounts, TimeMode } from "@/lib/types/session";
import { Button } from "@/components/ui/Button";
import { ACCENT_BADGE } from "@/components/jobs/accentStyles";

interface PrepareExamSlipProps {
  setup: PrepareSetupData;
  initialPool?: PoolMode;
  initialCount?: number;
  initialSubjectId?: number | null;
}

const PRESET_COUNTS = [10, 20, 30, 50, 100];
const MIX_RATIOS: Array<{ value: number; label: string }> = [
  { value: 0.5, label: "50 / 50" },
  { value: 0.7, label: "70% Unseen / 30% Wrong" },
  { value: 0.9, label: "90 / 10" },
];
const TIME_MODES: Array<{ value: TimeMode; label: string }> = [
  { value: "none", label: "No limit" },
  { value: "relaxed", label: "Relaxed (1.5x)" },
  { value: "exam", label: "Exam pace (1x)" },
  { value: "speed", label: "Speed (0.75x)" },
  { value: "custom", label: "Custom" },
];

function formatDurationSummary(totalSec: number | null): string {
  if (totalSec === null) return "Untimed";
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins} min`;
}

export function PrepareExamSlip({
  setup,
  initialPool,
  initialCount,
  initialSubjectId,
}: PrepareExamSlipProps) {
  const router = useRouter();
  const { progress, freeDailyLimit, todayPrepareAnswers } = setup;
  const { job, enrollment, subjects, active_prepare_session } = progress;
  const defaults = enrollment.prepare_defaults || {};

  const [counts, setCounts] = useState<PreparePoolCounts>(setup.poolCounts);
  const [countsLoading, setCountsLoading] = useState(false);

  const defaultPool = (
    initialPool ||
    (typeof defaults.pool === "string" ? defaults.pool : "mix")
  ) as PoolMode;

  const [pool, setPool] = useState<PoolMode>(() => {
    if (defaultPool === "wrong" && setup.poolCounts.wrong === 0) return "mix";
    if (defaultPool === "unseen" && setup.poolCounts.unseen === 0) return "revision";
    return defaultPool;
  });

  const [mixRatio, setMixRatio] = useState<number>(
    typeof defaults.mix_ratio === "number" ? defaults.mix_ratio : 0.7
  );
  const [includeBookmarked, setIncludeBookmarked] = useState<boolean>(
    Boolean(defaults.include_bookmarked)
  );
  const [count, setCount] = useState<number>(() => {
    const raw =
      initialCount ??
      (typeof defaults.count === "number" ? defaults.count : 20);
    return Math.min(200, Math.max(1, raw));
  });
  const [customCountInput, setCustomCountInput] = useState<string>("");
  const [fillFallback, setFillFallback] = useState<boolean>(true);

  const [timeMode, setTimeMode] = useState<TimeMode>(
    (typeof defaults.time_mode === "string"
      ? defaults.time_mode
      : "exam") as TimeMode
  );
  const [customMinutes, setCustomMinutes] = useState<number>(
    typeof defaults.custom_minutes === "number" ? defaults.custom_minutes : 20
  );
  const [pauseOnReveal, setPauseOnReveal] = useState<boolean>(
    defaults.pause_on_reveal !== undefined ? Boolean(defaults.pause_on_reveal) : true
  );
  const [revealAtEnd, setRevealAtEnd] = useState<boolean>(
    Boolean(defaults.reveal_at_end)
  );
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);

  const [selectedSubjectIds, setSelectedSubjectIds] = useState<number[]>(
    initialSubjectId ? [initialSubjectId] : []
  );
  const [subjectsExpanded, setSubjectsExpanded] = useState<boolean>(
    Boolean(initialSubjectId)
  );
  const [rememberDefaults, setRememberDefaults] = useState<boolean>(true);

  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const firstRunRef = useRef(true);

  // Live debounced pool counts whenever subject selection changes
  useEffect(() => {
    if (firstRunRef.current && selectedSubjectIds.length === 0) {
      firstRunRef.current = false;
      return;
    }
    firstRunRef.current = false;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      setCountsLoading(true);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: rpcErr } = await supabase.rpc(
          "get_prepare_pool_counts",
          {
            p_exam_id: job.exam_id,
            p_subject_ids:
              selectedSubjectIds.length > 0 ? selectedSubjectIds : null,
          }
        );
        if (!cancelled && !rpcErr && data) {
          setCounts(data as PreparePoolCounts);
        }
      } finally {
        if (!cancelled) setCountsLoading(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [job.exam_id, selectedSubjectIds]);

  const freeRemaining =
    !enrollment.has_paid_pass && freeDailyLimit > 0
      ? Math.max(0, freeDailyLimit - todayPrepareAnswers)
      : null;

  const rawPoolAvailable = useMemo(() => {
    if (pool === "unseen") return counts.unseen;
    if (pool === "wrong") return counts.wrong;
    if (pool === "mix") return counts.mix_available;
    return counts.total;
  }, [pool, counts]);

  const maxCapByQuota =
    freeRemaining !== null ? Math.min(count, freeRemaining) : count;

  const expectedQuestionCount = useMemo(() => {
    if (counts.total === 0) return 0;
    const poolCap =
      pool === "revision" || fillFallback
        ? counts.total
        : rawPoolAvailable;
    return Math.min(maxCapByQuota, poolCap);
  }, [counts.total, pool, fillFallback, rawPoolAvailable, maxCapByQuota]);

  const needsFallbackNotice =
    pool !== "revision" &&
    rawPoolAvailable > 0 &&
    rawPoolAvailable < maxCapByQuota &&
    counts.total > rawPoolAvailable;

  const officialPaceSec =
    (job.mock_duration_minutes * 60) / Math.max(1, job.mock_total_questions);

  const computedTimeSec = useMemo(() => {
    if (timeMode === "none" || expectedQuestionCount <= 0) return null;
    if (timeMode === "relaxed")
      return Math.max(60, Math.round(expectedQuestionCount * officialPaceSec * 1.5));
    if (timeMode === "exam")
      return Math.max(60, Math.round(expectedQuestionCount * officialPaceSec));
    if (timeMode === "speed")
      return Math.max(30, Math.round(expectedQuestionCount * officialPaceSec * 0.75));
    return Math.min(300, Math.max(1, customMinutes)) * 60;
  }, [timeMode, expectedQuestionCount, officialPaceSec, customMinutes]);

  function toggleSubject(subjectId: number) {
    setSelectedSubjectIds((prev) =>
      prev.includes(subjectId)
        ? prev.filter((id) => id !== subjectId)
        : [...prev, subjectId]
    );
  }

  async function handleStartSession() {
    if (expectedQuestionCount <= 0) return;
    setStarting(true);
    setError(null);

    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc(
        "create_prepare_session",
        {
          p_exam_id: job.exam_id,
          p_config: {
            pool,
            mix_ratio: mixRatio,
            include_bookmarked: includeBookmarked,
            fill_fallback: fillFallback,
            subject_ids: selectedSubjectIds,
            count: maxCapByQuota,
            time_mode: timeMode,
            custom_minutes: customMinutes,
            pause_on_reveal: pauseOnReveal,
            reveal_at_end: revealAtEnd,
          },
          p_remember_defaults: rememberDefaults,
        }
      );

      if (rpcErr || !data?.session_id) {
        throw new Error(rpcErr?.message || "Could not start Prepare session.");
      }

      router.push(`/prepare/session/${data.session_id}`);
    } catch (err) {
      setError(formatAppError(err, "Could not create session."));
      setStarting(false);
    }
  }

  const poolOptions: Array<{
    key: PoolMode;
    title: string;
    subtitle: string;
    available: number;
    badge?: string;
    disabled: boolean;
    disabledReason?: string;
  }> = [
    {
      key: "mix",
      title: "Mix (Unseen + Wrong)",
      subtitle: "Fresh syllabus coverage balanced with spaced mistake recovery",
      available: counts.mix_available,
      badge: "Recommended",
      disabled: counts.total === 0,
    },
    {
      key: "unseen",
      title: "Unseen Only",
      subtitle: "Questions you have never attempted in this job bank",
      available: counts.unseen,
      disabled: counts.unseen === 0,
      disabledReason: "Bank completed!",
    },
    {
      key: "wrong",
      title: "Wrong Recovery Pool",
      subtitle:
        counts.due_today > 0
          ? `${counts.due_today} due for review today · prioritized oldest first`
          : "Practice past mistakes until answered right twice in a row",
      available: counts.wrong,
      disabled: counts.wrong === 0,
      disabledReason: "No wrong MCQs yet",
    },
    {
      key: "revision",
      title: "Full Bank Revision",
      subtitle: "Includes mastered MCQs for full syllabus cramming",
      available: counts.total,
      disabled: counts.total === 0,
    },
  ];

  return (
    <div className="max-w-narrow space-y-5">
      {/* Header */}
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase ${ACCENT_BADGE[job.theme_accent]}`}
          >
            {job.agency_short}
          </span>
          <span className="text-caption font-mono uppercase text-ink-muted">
            Prepare Exam Slip · No Negative Marking
          </span>
        </div>
        <h1 className="font-display text-display-m sm:text-display-l text-ink">
          Configure Prepare Paper
        </h1>
      </div>

      {/* Resume Unfinished Prepare Strip */}
      {active_prepare_session && (
        <div className="sheet-card border-l-4 border-l-turmeric p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-caption font-mono uppercase text-turmeric-ink font-semibold">
              Unfinished Session In Progress
            </p>
            <p className="text-ui font-ui text-ink">
              {active_prepare_session.title} —{" "}
              <span className="font-mono font-semibold">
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
        </div>
      )}

      {/* Free Quota Notice */}
      {freeRemaining !== null && (
        <div className="rounded-sm border border-rule bg-sunk px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-caption font-mono text-ink-soft">
          <span>
            Free Plan quota:{" "}
            <strong
              className={
                freeRemaining === 0 ? "text-sindoor" : "text-ink"
              }
            >
              {freeRemaining} / {freeDailyLimit}
            </strong>{" "}
            Prepare MCQs remaining today (resets midnight PKT)
          </span>
          <span>Explanations always free</span>
        </div>
      )}

      {/* Official Exam Slip (.gazette-frame) */}
      <div className="gazette-frame p-5 sm:p-7 space-y-7">
        {/* 1. Which MCQs? */}
        <fieldset className="space-y-3">
          <div className="flex items-baseline justify-between gap-2 border-b border-dashed border-rule-strong pb-2">
            <legend className="text-section font-ui font-semibold text-ink">
              1. Which MCQs?
            </legend>
            <span className="text-caption font-mono text-ink-muted">
              {countsLoading ? "Updating counts..." : `${counts.total} verified in filter`}
            </span>
          </div>

          <div className="space-y-2.5">
            {poolOptions.map((opt) => {
              const selected = pool === opt.key;
              return (
                <div
                  key={opt.key}
                  className={`rounded-sm border transition-colors ${
                    opt.disabled
                      ? "border-rule bg-sunk/60 opacity-60"
                      : selected
                        ? "border-lapis bg-lapis-tint/50"
                        : "border-rule bg-sheet hover:border-rule-strong"
                  }`}
                >
                  <label
                    className={`flex items-start gap-3 p-3.5 ${
                      opt.disabled ? "cursor-not-allowed" : "cursor-pointer"
                    }`}
                  >
                    <input
                      type="radio"
                      name="prepare-pool"
                      value={opt.key}
                      checked={selected}
                      disabled={opt.disabled}
                      onChange={() => setPool(opt.key)}
                      className="mt-1 accent-lapis"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-ui font-ui font-semibold text-ink">
                            {opt.title}
                          </span>
                          {opt.badge && !opt.disabled && (
                            <span className="text-caption font-mono font-semibold text-turmeric-ink">
                              {opt.badge}
                            </span>
                          )}
                        </div>
                        <span className="text-caption font-mono text-ink-soft">
                          {opt.disabled && opt.disabledReason
                            ? opt.disabledReason
                            : `${opt.available} available`}
                        </span>
                      </div>
                      <p className="mt-0.5 text-caption font-ui text-ink-soft">
                        {opt.subtitle}
                      </p>
                    </div>
                  </label>

                  {/* Inline Mix Ratio Controls */}
                  {opt.key === "mix" && selected && !opt.disabled && (
                    <div className="px-4 pb-3.5 pt-1 pl-10 flex flex-wrap items-center gap-2 border-t border-rule/60">
                      <span className="text-caption font-ui text-ink-muted mr-1">
                        Ratio:
                      </span>
                      {MIX_RATIOS.map((r) => (
                        <button
                          key={r.value}
                          type="button"
                          onClick={() => setMixRatio(r.value)}
                          className={`px-2.5 py-1 rounded-xs border text-caption font-mono cursor-pointer transition-colors ${
                            Math.abs(mixRatio - r.value) < 0.01
                              ? "border-lapis bg-lapis text-on-lapis font-semibold"
                              : "border-rule bg-sheet text-ink-soft hover:text-ink"
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <label className="inline-flex items-center gap-2 text-ui font-ui text-ink-soft pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={includeBookmarked}
              onChange={(e) => setIncludeBookmarked(e.target.checked)}
              className="accent-lapis"
            />
            <span>
              Prioritize Bookmarked{" "}
              <span className="font-mono text-caption text-ink-muted">
                ({counts.bookmarked})
              </span>
            </span>
          </label>
        </fieldset>

        {/* 2. How many MCQs? */}
        <fieldset className="space-y-3">
          <div className="flex items-baseline justify-between gap-2 border-b border-dashed border-rule-strong pb-2">
            <legend className="text-section font-ui font-semibold text-ink">
              2. How many MCQs?
            </legend>
            <span className="text-caption font-mono text-ink-muted">
              Paper size: {expectedQuestionCount} MCQs
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {PRESET_COUNTS.map((n) => {
              const active = count === n && customCountInput === "";
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setCount(n);
                    setCustomCountInput("");
                  }}
                  className={`min-h-10 px-4 rounded-sm border font-mono text-num font-semibold cursor-pointer transition-colors ${
                    active
                      ? "border-lapis bg-lapis text-on-lapis"
                      : "border-rule bg-sheet text-ink hover:border-rule-strong"
                  }`}
                >
                  {n}
                </button>
              );
            })}

            <div className="inline-flex items-center gap-1.5 ml-1">
              <label
                htmlFor="custom-mcq-count"
                className="text-caption font-ui text-ink-muted"
              >
                Custom:
              </label>
              <input
                id="custom-mcq-count"
                type="number"
                min={1}
                max={200}
                value={customCountInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomCountInput(val);
                  const num = parseInt(val, 10);
                  if (!Number.isNaN(num) && num >= 1 && num <= 200) {
                    setCount(num);
                  }
                }}
                placeholder="1–200"
                className="w-20 h-10 px-2.5 rounded-sm border border-rule bg-paper text-num font-mono text-ink"
              />
            </div>
          </div>

          {/* Smart Pool Fallback Banner */}
          {needsFallbackNotice && (
            <div className="rounded-sm border border-turmeric-border bg-turmeric-tint px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-caption font-ui text-ink">
              <span>
                Only <strong className="font-mono">{rawPoolAvailable}</strong>{" "}
                MCQs match this pool. Top up remaining from the job bank?
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFillFallback(true)}
                  className={`px-2.5 py-1 rounded-xs border font-mono cursor-pointer ${
                    fillFallback
                      ? "border-lapis bg-lapis text-on-lapis font-semibold"
                      : "border-rule bg-sheet text-ink-soft"
                  }`}
                >
                  Top up ({Math.min(maxCapByQuota, counts.total)})
                </button>
                <button
                  type="button"
                  onClick={() => setFillFallback(false)}
                  className={`px-2.5 py-1 rounded-xs border font-mono cursor-pointer ${
                    !fillFallback
                      ? "border-lapis bg-lapis text-on-lapis font-semibold"
                      : "border-rule bg-sheet text-ink-soft"
                  }`}
                >
                  Just {rawPoolAvailable}
                </button>
              </div>
            </div>
          )}
        </fieldset>

        {/* 3. Time & Pace */}
        <fieldset className="space-y-3">
          <div className="flex items-baseline justify-between gap-2 border-b border-dashed border-rule-strong pb-2">
            <legend className="text-section font-ui font-semibold text-ink">
              3. Time &amp; Pace
            </legend>
            <span className="text-caption font-mono text-ink-muted">
              Official pace: {Math.round(officialPaceSec)}s / MCQ
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {TIME_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => setTimeMode(m.value)}
                className={`min-h-10 px-3.5 rounded-sm border text-caption font-ui font-semibold cursor-pointer transition-colors ${
                  timeMode === m.value
                    ? "border-lapis bg-lapis text-on-lapis"
                    : "border-rule bg-sheet text-ink-soft hover:text-ink"
                }`}
              >
                {m.label}
              </button>
            ))}

            {timeMode === "custom" && (
              <div className="inline-flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={customMinutes}
                  onChange={(e) =>
                    setCustomMinutes(
                      Math.min(300, Math.max(1, parseInt(e.target.value, 10) || 1))
                    )
                  }
                  aria-label="Custom minutes"
                  className="w-20 h-10 px-2.5 rounded-sm border border-rule bg-paper text-num font-mono text-ink"
                />
                <span className="text-caption font-mono text-ink-muted">min</span>
              </div>
            )}
          </div>

          <p className="text-caption font-mono text-ink-soft">
            {computedTimeSec !== null
              ? `= ${formatDurationSummary(computedTimeSec)} for ${expectedQuestionCount} MCQs`
              : "Untimed stopwatch — study at your own pace"}
          </p>

          <div className="space-y-2 pt-1">
            {timeMode !== "none" && (
              <label className="flex items-center gap-2 text-ui font-ui text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={pauseOnReveal}
                  onChange={(e) => setPauseOnReveal(e.target.checked)}
                  className="accent-lapis"
                />
                <span>
                  Pause clock while reading explanation{" "}
                  <span className="text-caption text-ink-muted">
                    (recommended — measures thinking time only)
                  </span>
                </span>
              </label>
            )}

            <div>
              <button
                type="button"
                onClick={() => setAdvancedOpen((o) => !o)}
                className="text-caption font-ui text-lapis underline decoration-dotted cursor-pointer"
              >
                {advancedOpen ? "Hide advanced options" : "Advanced options ▾"}
              </button>
              {advancedOpen && (
                <label className="mt-2 flex items-center gap-2 text-ui font-ui text-ink-soft cursor-pointer">
                  <input
                    type="checkbox"
                    checked={revealAtEnd}
                    onChange={(e) => setRevealAtEnd(e.target.checked)}
                    className="accent-lapis"
                  />
                  <span>
                    Reveal answers only at end of session (quiz-drill mode)
                  </span>
                </label>
              )}
            </div>
          </div>
        </fieldset>

        {/* 4. Syllabus Subjects */}
        <fieldset className="space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-dashed border-rule-strong pb-2">
            <legend className="text-section font-ui font-semibold text-ink">
              4. Syllabus Subjects
            </legend>
            <button
              type="button"
              onClick={() => setSubjectsExpanded((e) => !e)}
              className="text-caption font-ui font-semibold text-lapis hover:underline cursor-pointer"
            >
              {subjectsExpanded
                ? "Collapse subjects"
                : selectedSubjectIds.length === 0
                  ? `All ${subjects.length} Subjects (Change)`
                  : `${selectedSubjectIds.length} Selected (Edit)`}
            </button>
          </div>

          {!subjectsExpanded ? (
            <div className="flex flex-wrap items-center gap-2 text-caption font-ui">
              {selectedSubjectIds.length === 0 ? (
                <span className="px-2.5 py-1 rounded-xs border border-lapis-border bg-lapis-tint text-lapis font-semibold">
                  All {subjects.length} Syllabus Subjects (weighted)
                </span>
              ) : (
                subjects
                  .filter((s) => selectedSubjectIds.includes(s.subject_id))
                  .map((s) => (
                    <span
                      key={s.subject_id}
                      className="px-2.5 py-1 rounded-xs border border-lapis-border bg-lapis-tint text-lapis font-semibold"
                    >
                      {s.name}
                    </span>
                  ))
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center gap-3 text-caption font-ui">
                <button
                  type="button"
                  onClick={() => setSelectedSubjectIds([])}
                  className="text-lapis hover:underline cursor-pointer"
                >
                  Select All ({subjects.length})
                </button>
                <span className="text-rule-strong" aria-hidden="true">
                  ·
                </span>
                <span className="text-ink-muted">
                  Leave none checked to include all subjects proportionally
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {subjects.map((s) => {
                  const checked = selectedSubjectIds.includes(s.subject_id);
                  return (
                    <label
                      key={s.subject_id}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-sm border text-ui font-ui cursor-pointer transition-colors ${
                        checked
                          ? "border-lapis bg-lapis-tint/50 text-ink"
                          : "border-rule bg-sheet text-ink-soft hover:border-rule-strong"
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSubject(s.subject_id)}
                          className="accent-lapis shrink-0"
                        />
                        <span className="truncate">{s.name}</span>
                      </span>
                      <span className="text-caption font-mono text-ink-muted shrink-0">
                        {s.weight_pct}% · {s.total_mcqs}Q
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </fieldset>

        {error && (
          <p
            role="alert"
            className="text-caption font-ui text-sindoor bg-sindoor-tint border border-sindoor-border rounded-sm px-3.5 py-2.5"
          >
            {error}
          </p>
        )}

        {/* Slip Tear-Off Footer */}
        <div className="pt-5 border-t border-dashed border-rule-strong flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <label className="inline-flex items-center gap-2 text-caption font-ui text-ink-soft cursor-pointer">
            <input
              type="checkbox"
              checked={rememberDefaults}
              onChange={(e) => setRememberDefaults(e.target.checked)}
              className="accent-lapis"
            />
            <span>Remember as my default slip for {job.short_title}</span>
          </label>

          <Button
            variant="turmeric"
            size="lg"
            onClick={handleStartSession}
            disabled={
              starting ||
              expectedQuestionCount <= 0 ||
              freeRemaining === 0
            }
            className="w-full sm:w-auto"
          >
            {starting
              ? "Generating Paper..."
              : freeRemaining === 0
                ? "Daily Free Limit Reached"
                : `Begin Paper · ${expectedQuestionCount} MCQs · ${formatDurationSummary(computedTimeSec)} →`}
          </Button>
        </div>
      </div>
    </div>
  );
}
