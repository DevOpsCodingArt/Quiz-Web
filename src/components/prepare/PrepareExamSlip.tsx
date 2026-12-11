"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import { useRouteReturnReset } from "@/lib/hooks/useRouteReturnReset";
import type { PrepareSetupData } from "@/lib/data/session";
import type { PoolMode, PreparePoolCounts, TimeMode } from "@/lib/types/session";
import { Button } from "@/components/ui/Button";
import { ACCENT_BADGE } from "@/components/jobs/accentStyles";
import {
  PreparePoolSection,
  type PoolOptionItem,
} from "@/components/prepare/PreparePoolSection";
import { PrepareCountSection } from "@/components/prepare/PrepareCountSection";
import { PreparePaceSection } from "@/components/prepare/PreparePaceSection";
import { PrepareSubjectsSection } from "@/components/prepare/PrepareSubjectsSection";

interface PrepareExamSlipProps {
  setup: PrepareSetupData;
  initialPool?: PoolMode;
  initialCount?: number;
  initialSubjectId?: number | null;
}

const POOL_SHORT_LABEL: Record<PoolMode, string> = {
  mix: "Mix",
  unseen: "Unseen",
  wrong: "Wrong Pool",
  revision: "Full Revision",
};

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

  const [filteredCounts, setFilteredCounts] = useState<PreparePoolCounts>(
    setup.poolCounts
  );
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
  const counts =
    selectedSubjectIds.length === 0 ? setup.poolCounts : filteredCounts;
  const [subjectsExpanded, setSubjectsExpanded] = useState<boolean>(
    Boolean(initialSubjectId)
  );
  const [rememberDefaults, setRememberDefaults] = useState<boolean>(true);

  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useRouteReturnReset(() => {
    setStarting(false);
    setError(null);
  });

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
          setFilteredCounts(data as PreparePoolCounts);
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

  const durationSummaryText = formatDurationSummary(computedTimeSec);

  function toggleSubject(subjectId: number) {
    setSelectedSubjectIds((prev) =>
      prev.includes(subjectId)
        ? prev.filter((id) => id !== subjectId)
        : [...prev, subjectId]
    );
  }

  function handleCustomCountChange(val: string) {
    setCustomCountInput(val);
    const num = parseInt(val, 10);
    if (!Number.isNaN(num) && num >= 1 && num <= 200) {
      setCount(num);
    }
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

  const poolOptions: PoolOptionItem[] = [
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

  const subjectScopeSummary =
    selectedSubjectIds.length === 0
      ? `All ${subjects.length} subjects`
      : `${selectedSubjectIds.length} ${selectedSubjectIds.length === 1 ? "subject" : "subjects"}`;

  return (
    <div className="max-w-narrow space-y-5">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase ${ACCENT_BADGE[job.theme_accent]}`}
          >
            {job.agency_short}
          </span>
          <span className="inline-flex items-center px-2 py-0.5 rounded-xs border border-rule-strong bg-sunk text-caption font-mono font-semibold uppercase text-ink-soft">
            Prepare Exam Slip · No Negative Marking
          </span>
        </div>
        <h1 className="font-display text-display-m sm:text-display-l text-ink">
          Configure Prepare Paper
        </h1>
      </div>

      {/* Resume Unfinished Prepare Strip */}
      {active_prepare_session && (
        <div className="sheet-card border-2 border-turmeric-border border-l-4 border-l-turmeric bg-turmeric-tint p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-caption font-mono uppercase text-turmeric-ink font-semibold">
              Unfinished Session In Progress
            </p>
            <p className="text-ui font-ui font-medium text-ink">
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
            className="btn-lapis inline-flex items-center justify-center min-h-10 px-4 text-ui font-ui font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lapis focus-visible:ring-offset-2"
          >
            Resume Session →
          </Link>
        </div>
      )}

      {/* Free Quota Notice */}
      {freeRemaining !== null && (
        <div className="rounded-sm border border-rule-strong bg-sunk px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-caption font-mono text-ink">
          <span>
            Free Plan quota:{" "}
            <strong
              className={
                freeRemaining === 0 ? "text-sindoor font-bold" : "text-ink font-bold"
              }
            >
              {freeRemaining} / {freeDailyLimit}
            </strong>{" "}
            Prepare MCQs remaining today (resets midnight PKT)
          </span>
          <span className="text-ink-soft font-semibold">
            Explanations always free
          </span>
        </div>
      )}

      {/* Official Exam Slip (.gazette-frame) */}
      <div className="gazette-frame border-rule-strong p-4 sm:p-6 space-y-5">
        <PreparePoolSection
          pool={pool}
          onPoolChange={setPool}
          mixRatio={mixRatio}
          onMixRatioChange={setMixRatio}
          includeBookmarked={includeBookmarked}
          onIncludeBookmarkedChange={setIncludeBookmarked}
          counts={counts}
          countsLoading={countsLoading}
          poolOptions={poolOptions}
        />

        <PrepareCountSection
          count={count}
          customCountInput={customCountInput}
          onSelectPreset={(next) => {
            setCount(next);
            setCustomCountInput("");
          }}
          onCustomCountChange={handleCustomCountChange}
          expectedQuestionCount={expectedQuestionCount}
          needsFallbackNotice={needsFallbackNotice}
          rawPoolAvailable={rawPoolAvailable}
          maxCapByQuota={maxCapByQuota}
          totalBankCount={counts.total}
          fillFallback={fillFallback}
          onFillFallbackChange={setFillFallback}
        />

        <PreparePaceSection
          timeMode={timeMode}
          onTimeModeChange={setTimeMode}
          customMinutes={customMinutes}
          onCustomMinutesChange={setCustomMinutes}
          officialPaceSec={officialPaceSec}
          durationSummaryText={durationSummaryText}
          expectedQuestionCount={expectedQuestionCount}
          isTimed={computedTimeSec !== null}
          pauseOnReveal={pauseOnReveal}
          onPauseOnRevealChange={setPauseOnReveal}
          advancedOpen={advancedOpen}
          onToggleAdvanced={() => setAdvancedOpen((o) => !o)}
          revealAtEnd={revealAtEnd}
          onRevealAtEndChange={setRevealAtEnd}
        />

        <PrepareSubjectsSection
          subjects={subjects}
          selectedSubjectIds={selectedSubjectIds}
          subjectsExpanded={subjectsExpanded}
          onToggleExpanded={() => setSubjectsExpanded((e) => !e)}
          onToggleSubject={toggleSubject}
          onSelectAll={() => setSelectedSubjectIds([])}
        />

        {error && (
          <p
            role="alert"
            className="text-ui font-ui font-medium text-sindoor bg-sindoor-tint border-2 border-sindoor-border rounded-sm px-4 py-3"
          >
            {error}
          </p>
        )}

        {/* Distinct Bottom Action Footer */}
        <div className="rounded-md border-2 border-rule-strong bg-sunk p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-rule-strong text-caption font-mono text-ink">
            <span className="font-semibold uppercase text-ink-soft">
              Paper Summary
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-xs border border-rule-strong bg-sheet font-semibold text-ink">
                {POOL_SHORT_LABEL[pool]}
              </span>
              <span className="px-2 py-0.5 rounded-xs border border-rule-strong bg-sheet font-semibold text-ink">
                {expectedQuestionCount} MCQs
              </span>
              <span className="px-2 py-0.5 rounded-xs border border-rule-strong bg-sheet font-semibold text-ink">
                {durationSummaryText}
              </span>
              <span className="px-2 py-0.5 rounded-xs border border-rule-strong bg-sheet font-semibold text-ink">
                {subjectScopeSummary}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <label className="inline-flex items-center gap-2.5 text-ui font-ui font-medium text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={rememberDefaults}
                onChange={(e) => setRememberDefaults(e.target.checked)}
                className="size-4 accent-lapis shrink-0 cursor-pointer"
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
              className="w-full sm:w-auto ring-1 ring-turmeric-edge shadow-lifted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lapis focus-visible:ring-offset-2 focus-visible:ring-offset-sunk"
            >
              {starting
                ? "Generating Paper..."
                : freeRemaining === 0
                  ? "Daily Free Limit Reached"
                  : `Begin Paper · ${expectedQuestionCount} MCQs · ${durationSummaryText} →`}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
