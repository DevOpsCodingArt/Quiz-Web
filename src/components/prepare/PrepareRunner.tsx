"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { classifyError, type AppErrorKind } from "@/lib/errors/mapError";
import type {
  AnswerConfidence,
  PrepareReveal,
  SessionItemState,
  SessionJobMeta,
  SessionStatePayload,
} from "@/lib/types/session";
import { FocusSessionBar } from "@/components/layout/FocusSessionBar";
import { OmrOptionRow, type OmrVisualState } from "@/components/quiz/OmrOptionRow";
import { ExaminerStamp } from "@/components/quiz/ExaminerStamp";
import { MarginNote } from "@/components/quiz/MarginNote";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";

interface PrepareRunnerProps {
  session: SessionStatePayload;
  job: SessionJobMeta;
}

export function PrepareRunner({ session, job }: PrepareRunnerProps) {
  const router = useRouter();
  const [items, setItems] = useState<SessionItemState[]>(session.items);
  const [currentIdx, setCurrentIdx] = useState<number>(() => {
    // Resume at first unanswered item, or clamped current_seq_no - 1
    const firstUnanswered = session.items.findIndex(
      (it) => it.selected_option === null
    );
    if (firstUnanswered >= 0) return firstUnanswered;
    return Math.min(
      Math.max(0, session.current_seq_no - 1),
      Math.max(0, session.items.length - 1)
    );
  });

  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [retryState, setRetryState] = useState<{
    seqNo: number;
    key: string;
    timeMs: number;
    confidence: AnswerConfidence | null;
    message: string;
    kind: AppErrorKind;
  } | null>(null);

  const [confidence, setConfidence] = useState<AnswerConfidence | null>(null);
  const [showUrdu, setShowUrdu] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [exitOpen, setExitOpen] = useState(false);
  const [timeUpOpen, setTimeUpOpen] = useState(false);
  const [continueUntimed, setContinueUntimed] = useState(false);
  const [finishing, setFinishing] = useState(false);

  const questionStartRef = useRef<number>(0);

  const currentItem = items[currentIdx];
  const revealAtEnd = Boolean(session.config.reveal_at_end);
  const pauseOnReveal =
    session.config.pause_on_reveal !== undefined
      ? Boolean(session.config.pause_on_reveal)
      : true;

  const isTimed =
    session.time_limit_seconds !== null &&
    session.time_limit_seconds > 0 &&
    !continueUntimed;

  const answeredCount = useMemo(
    () => items.filter((it) => it.selected_option !== null).length,
    [items]
  );

  const isCurrentAnswered = currentItem?.selected_option !== null;
  const isCurrentRevealed = Boolean(currentItem?.reveal);
  const isLastQuestion = currentIdx >= items.length - 1;

  // Compute initial clock seconds safely without calling Date.now() during render
  const initialClockSeconds = useMemo(() => {
    if (!isTimed) return Math.max(0, session.active_seconds || 0);
    if (pauseOnReveal) {
      return Math.max(
        0,
        (session.time_limit_seconds ?? 0) - (session.active_seconds || 0)
      );
    }
    return Math.max(
      0,
      session.remaining_seconds ?? session.time_limit_seconds ?? 0
    );
  }, [
    isTimed,
    pauseOnReveal,
    session.active_seconds,
    session.remaining_seconds,
    session.time_limit_seconds,
  ]);

  // Reset per-question timer ref when moving to a new question
  useEffect(() => {
    questionStartRef.current = performance.now();
  }, [currentIdx]);

  const navigateToIndex = useCallback(
    (nextIdx: number) => {
      setCurrentIdx(Math.max(0, Math.min(items.length - 1, nextIdx)));
      setConfidence(null);
      setShowUrdu(false);
      setRetryState(null);
      setPendingKey(null);
    },
    [items.length]
  );

  const submitAnswer = useCallback(
    async (
      seqNo: number,
      optionKey: string,
      elapsedMs: number,
      conf: AnswerConfidence | null
    ) => {
      setChecking(true);
      setPendingKey(optionKey);
      setRetryState(null);

      try {
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
          navigator.vibrate?.(8);
        }

        const supabase = createSupabaseBrowserClient();
        const { data, error } = await supabase.rpc("check_prepare_answer", {
          p_session_id: session.session_id,
          p_seq_no: seqNo,
          p_selected_option: optionKey,
          p_time_spent_ms: Math.min(300000, Math.max(0, Math.round(elapsedMs))),
          p_confidence: conf,
        });

        if (error || !data) {
          throw new Error(error?.message || "Connection dropped");
        }

        const revealed = Boolean(data.revealed);
        const revealPayload: PrepareReveal | null = revealed
          ? {
              is_correct: Boolean(data.is_correct),
              correct_option: String(data.correct_option || ""),
              correct_answer: String(data.correct_answer || ""),
              explanation_why_md: String(data.explanation_why_md || ""),
              explanation_extra_md: String(data.explanation_extra_md || ""),
              source_label: String(data.source_label || ""),
              prev_state: data.prev_state,
              new_state: data.new_state,
              newly_mastered: Boolean(data.newly_mastered),
            }
          : null;

        setItems((prev) =>
          prev.map((it) =>
            it.seq_no === seqNo
              ? {
                  ...it,
                  selected_option: optionKey,
                  time_spent_ms: Math.round(elapsedMs),
                  reveal: revealPayload,
                }
              : it
          )
        );

        if (revealPayload) {
          const correctOpt = currentItem?.options.find(
            (o) => o.key === revealPayload.correct_option
          );
          setLiveAnnouncement(
            `${revealPayload.is_correct ? "Correct." : "Incorrect."} Correct answer ${
              correctOpt ? `${correctOpt.label}: ${correctOpt.text}` : revealPayload.correct_option
            }. ${revealPayload.explanation_why_md || ""}`
          );
        }
      } catch (err) {
        const classified = classifyError(
          err,
          "Connection dropped — tap to retry reveal."
        );
        setRetryState({
          seqNo,
          key: optionKey,
          timeMs: elapsedMs,
          confidence: conf,
          message: classified.message,
          kind: classified.kind,
        });
      } finally {
        setChecking(false);
        setPendingKey(null);
      }
    },
    [session.session_id, currentItem]
  );

  const handleSelectOption = useCallback(
    (optionKey: string) => {
      if (!currentItem || checking || currentItem.selected_option !== null) {
        return;
      }
      const elapsed =
        questionStartRef.current > 0
          ? performance.now() - questionStartRef.current
          : 0;
      void submitAnswer(currentItem.seq_no, optionKey, elapsed, confidence);
    },
    [currentItem, checking, confidence, submitAnswer]
  );

  const handleToggleBookmark = useCallback(async () => {
    if (!currentItem) return;
    const targetId = currentItem.mcq_id;
    const nextVal = !currentItem.bookmarked;

    setItems((prev) =>
      prev.map((it) =>
        it.mcq_id === targetId ? { ...it, bookmarked: nextVal } : it
      )
    );

    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.rpc("toggle_mcq_bookmark", {
        p_mcq_id: targetId,
        p_bookmarked: nextVal,
      });
      if (error) throw error;
      setItems((prev) =>
        prev.map((it) =>
          it.mcq_id === targetId ? { ...it, bookmarked: Boolean(data) } : it
        )
      );
    } catch {
      setItems((prev) =>
        prev.map((it) =>
          it.mcq_id === targetId ? { ...it, bookmarked: !nextVal } : it
        )
      );
    }
  }, [currentItem]);

  const handleFinishSession = useCallback(async () => {
    setFinishing(true);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.rpc("finish_prepare_session", {
        p_session_id: session.session_id,
      });
    } catch {
      // Summary page calls idempotent finish_prepare_session on server as fallback
    }
    router.push(`/prepare/session/${session.session_id}/summary`);
  }, [router, session.session_id]);

  const handleNext = useCallback(() => {
    if (isLastQuestion) {
      void handleFinishSession();
    } else {
      navigateToIndex(currentIdx + 1);
    }
  }, [isLastQuestion, handleFinishSession, navigateToIndex, currentIdx]);

  // Desktop keyboard shortcuts (1-5 / A-E answer, Enter/ArrowRight next, B bookmark)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (exitOpen || timeUpOpen) return;

      const key = e.key.toLowerCase();

      if (key === "b") {
        e.preventDefault();
        void handleToggleBookmark();
        return;
      }

      if ((e.key === "Enter" || e.key === "ArrowRight") && isCurrentAnswered) {
        e.preventDefault();
        handleNext();
        return;
      }

      if (!isCurrentAnswered && !checking && currentItem) {
        const indexMap: Record<string, number> = {
          "1": 0,
          a: 0,
          "2": 1,
          b: 1,
          "3": 2,
          c: 2,
          "4": 3,
          d: 3,
          "5": 4,
          e: 4,
        };
        const idx = indexMap[key];
        if (idx !== undefined && currentItem.options[idx]) {
          e.preventDefault();
          handleSelectOption(currentItem.options[idx].key);
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    exitOpen,
    timeUpOpen,
    isCurrentAnswered,
    checking,
    currentItem,
    handleToggleBookmark,
    handleNext,
    handleSelectOption,
  ]);

  if (!currentItem) {
    return null;
  }

  const clockPaused =
    isTimed && pauseOnReveal && (isCurrentRevealed || timeUpOpen || exitOpen);

  return (
    <div className="min-h-dvh flex flex-col bg-paper text-ink">
      <FocusSessionBar
        currentSeq={currentItem.seq_no}
        totalQuestions={session.total_questions}
        answeredCount={answeredCount}
        subjectName={currentItem.subject_name}
        clockMode={isTimed ? "countdown" : "stopwatch"}
        clockInitialSeconds={initialClockSeconds}
        clockPaused={clockPaused}
        onClockExpire={() => {
          if (isTimed) setTimeUpOpen(true);
        }}
        bookmarked={currentItem.bookmarked}
        onToggleBookmark={handleToggleBookmark}
        onRequestExit={() => setExitOpen(true)}
      />

      {/* Screen-reader live reveal region */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Main Ruled Question Sheet */}
      <main className="flex-1 mx-auto w-full max-w-reading px-3 sm:px-6 py-6 sm:py-8 pb-28">
        <article
          key={currentItem.seq_no}
          className="sheet-ruled relative pr-4 sm:pr-7 py-6 space-y-5 animate-page-enter"
        >
          {/* Left-margin Q number */}
          <span
            className="absolute left-2.5 top-6 text-caption font-mono font-semibold text-sindoor/75 select-none"
            aria-hidden="true"
          >
            Q{String(currentItem.seq_no).padStart(2, "0")}
          </span>

          {/* Top-right reserved ExaminerStamp slot (prevents layout shift!) */}
          <div className="min-h-9 flex items-center justify-between gap-2">
            <span className="text-caption font-mono uppercase text-ink-muted">
              {job.short_title} · {session.title}
            </span>

            {currentItem.reveal && (
              <ExaminerStamp
                verdict={currentItem.reveal.is_correct ? "correct" : "wrong"}
                animated
                newlyMastered={currentItem.reveal.newly_mastered}
              />
            )}
          </div>

          {/* Question Stem */}
          <div>
            <h1 className="font-read text-stem text-ink leading-relaxed font-normal">
              {currentItem.question}
            </h1>

            {currentItem.question_urdu && (
              <div className="mt-2.5">
                <button
                  type="button"
                  onClick={() => setShowUrdu((u) => !u)}
                  className="text-caption font-ui font-medium text-lapis underline decoration-dotted underline-offset-4 cursor-pointer"
                >
                  {showUrdu ? "Hide Urdu stem" : "Show Urdu stem"}
                </button>
                {showUrdu && (
                  <p
                    lang="ur"
                    dir="rtl"
                    className="font-urdu text-urdu text-ink mt-2 leading-loose"
                  >
                    {currentItem.question_urdu}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Optional non-blocking Confidence tag (before answering) */}
          {!isCurrentAnswered && (
            <div className="flex items-center gap-2 text-caption font-ui text-ink-muted">
              <span>Confidence (optional):</span>
              <button
                type="button"
                onClick={() =>
                  setConfidence((c) => (c === "sure" ? null : "sure"))
                }
                className={`px-2 py-0.5 rounded-xs border cursor-pointer transition-colors ${
                  confidence === "sure"
                    ? "border-lapis bg-lapis-tint text-lapis font-semibold"
                    : "border-rule bg-sunk text-ink-soft hover:text-ink"
                }`}
              >
                Sure
              </button>
              <button
                type="button"
                onClick={() =>
                  setConfidence((c) => (c === "guess" ? null : "guess"))
                }
                title="Lucky guesses stay in your revision cycle instead of counting as mastered"
                className={`px-2 py-0.5 rounded-xs border cursor-pointer transition-colors ${
                  confidence === "guess"
                    ? "border-turmeric-border bg-turmeric-tint text-turmeric-ink font-semibold"
                    : "border-rule bg-sunk text-ink-soft hover:text-ink"
                }`}
              >
                Guess
              </button>
            </div>
          )}

          {/* OMR Options */}
          <div
            role="radiogroup"
            aria-label="Answer options"
            className="space-y-2.5"
          >
            {currentItem.options.map((opt) => {
              let state: OmrVisualState = "idle";
              let statusTag: string | undefined;

              if (currentItem.reveal) {
                const isCorrectKey =
                  opt.key === currentItem.reveal.correct_option;
                const isUserPick = opt.key === currentItem.selected_option;

                if (isCorrectKey) {
                  state = "correct";
                  statusTag = isUserPick ? "Your answer · Correct" : "Correct";
                } else if (isUserPick) {
                  state = "wrong";
                  statusTag = "Your answer";
                } else {
                  state = "muted";
                }
              } else if (
                currentItem.selected_option === opt.key ||
                pendingKey === opt.key ||
                retryState?.key === opt.key
              ) {
                state = "selected";
                if (revealAtEnd && currentItem.selected_option === opt.key) {
                  statusTag = "Saved";
                }
              }

              return (
                <OmrOptionRow
                  key={opt.key}
                  label={opt.label}
                  text={opt.text}
                  state={state}
                  disabled={checking || isCurrentAnswered}
                  onSelect={() => handleSelectOption(opt.key)}
                  statusTag={statusTag}
                />
              );
            })}
          </div>

          {/* Error / Access / Offline Retry Pill */}
          {retryState && (
            <div
              role="alert"
              className={`rounded-sm border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-caption font-ui ${
                retryState.kind === "revoked" || retryState.kind === "auth"
                  ? "border-sindoor-border bg-sindoor-tint text-sindoor"
                  : "border-turmeric-border bg-turmeric-tint text-ink"
              }`}
            >
              <span>{retryState.message}</span>
              {retryState.kind === "revoked" ? (
                <Button href="/my-jobs" variant="lapis" size="sm">
                  Return to My Jobs →
                </Button>
              ) : retryState.kind === "auth" ? (
                <Button
                  href={`/login?next=${encodeURIComponent(`/prepare/session/${session.session_id}`)}`}
                  variant="lapis"
                  size="sm"
                >
                  Sign In Again →
                </Button>
              ) : (
                <Button
                  variant="lapis"
                  size="sm"
                  onClick={() =>
                    void submitAnswer(
                      retryState.seqNo,
                      retryState.key,
                      retryState.timeMs,
                      retryState.confidence
                    )
                  }
                  disabled={checking}
                >
                  Retry Reveal
                </Button>
              )}
            </div>
          )}

          {/* Choreographed Margin Note Reveal */}
          {currentItem.reveal && (
            <MarginNote
              mcqId={currentItem.mcq_id}
              sessionId={session.session_id}
              explanationWhy={currentItem.reveal.explanation_why_md}
              explanationExtra={currentItem.reveal.explanation_extra_md}
              sourceLabel={currentItem.reveal.source_label}
              initialNote={currentItem.user_note ?? ""}
              onNoteSaved={(note) =>
                setItems((prev) =>
                  prev.map((it) =>
                    it.mcq_id === currentItem.mcq_id
                      ? { ...it, user_note: note }
                      : it
                  )
                )
              }
              animated
            />
          )}
        </article>
      </main>

      {/* Sticky Thumb-Zone Bottom Bar */}
      <footer className="fixed bottom-0 inset-x-0 z-30 border-t border-rule bg-paper/95">
        <div className="mx-auto max-w-reading px-3 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {currentIdx > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigateToIndex(currentIdx - 1)}
              >
                ← Prev
              </Button>
            )}
            <span className="hidden md:inline text-caption font-mono text-ink-muted">
              {isCurrentAnswered
                ? "Enter / → for next · B bookmark"
                : "1–4 or A–D to answer · B bookmark"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!isCurrentAnswered ? (
              <Button
                variant="ghost"
                size="md"
                onClick={handleNext}
                disabled={checking}
              >
                {isLastQuestion ? "Finish Paper →" : "Skip Question →"}
              </Button>
            ) : (
              <Button
                variant={isLastQuestion ? "turmeric" : "lapis"}
                size="md"
                onClick={handleNext}
                disabled={finishing}
              >
                {finishing
                  ? "Preparing Summary..."
                  : isLastQuestion
                    ? "Finish Paper →"
                    : "Next Question →"}
              </Button>
            )}
          </div>
        </div>
      </footer>

      {/* Exit Confirmation Dialog */}
      <ConfirmDialog
        open={exitOpen}
        onClose={() => setExitOpen(false)}
        title="Leave Prepare Session?"
        description={`Your ${answeredCount} answered MCQ${
          answeredCount === 1 ? "" : "s"
        } are already saved. Resume anytime from your ${job.short_title} Job Hub.`}
      >
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-rule">
          <Button variant="outline" size="sm" onClick={() => setExitOpen(false)}>
            Stay on Paper
          </Button>
          {answeredCount > 0 && (
            <Button
              variant="lapis"
              size="sm"
              onClick={handleFinishSession}
              disabled={finishing}
            >
              Finish &amp; Summary
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/jobs/${job.slug}/home`)}
          >
            Save &amp; Exit
          </Button>
        </div>
      </ConfirmDialog>

      {/* Non-Punitive Timer Expired Dialog */}
      <ConfirmDialog
        open={timeUpOpen}
        onClose={() => {
          setContinueUntimed(true);
          setTimeUpOpen(false);
        }}
        title="Prepare Timer Reached 00:00"
        description={`You answered ${answeredCount} of ${session.total_questions} MCQs. Unanswered items stay unseen and are never marked wrong in Prepare Mode.`}
      >
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-rule">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setContinueUntimed(true);
              setTimeUpOpen(false);
            }}
          >
            Continue Remaining Untimed
          </Button>
          <Button
            variant="turmeric"
            size="sm"
            onClick={handleFinishSession}
            disabled={finishing}
          >
            Finish &amp; View Summary
          </Button>
        </div>
      </ConfirmDialog>
    </div>
  );
}
