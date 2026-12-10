"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { classifyError, formatAppError } from "@/lib/errors/mapError";
import type {
  SessionItemState,
  SessionJobMeta,
  SessionStatePayload,
} from "@/lib/types/session";
import { OmrOptionRow } from "@/components/quiz/OmrOptionRow";
import { InvigilatorClock } from "@/components/quiz/InvigilatorClock";
import { OmrPaletteGrid } from "@/components/mock/OmrPaletteGrid";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { ACCENT_BADGE } from "@/components/jobs/accentStyles";

interface MockExamHallProps {
  session: SessionStatePayload;
  job: SessionJobMeta;
}

type SyncState = "saved" | "saving" | "offline";

interface DraftItemPayload {
  seq_no: number;
  selected_option: string | null;
  is_marked: boolean;
  time_spent_ms: number;
}

export function MockExamHall({ session, job }: MockExamHallProps) {
  const router = useRouter();
  const storageKey = `tayyari_mock_draft_${session.session_id}`;

  const [items, setItems] = useState<SessionItemState[]>(session.items);
  const [currentIdx, setCurrentIdx] = useState<number>(() =>
    Math.min(
      Math.max(0, (session.current_seq_no || 1) - 1),
      Math.max(0, session.items.length - 1)
    )
  );
  const [showUrdu, setShowUrdu] = useState(false);
  const [syncState, setSyncState] = useState<SyncState>("saved");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [accessNotice, setAccessNotice] = useState<{
    kind: "revoked" | "auth";
    message: string;
  } | null>(null);

  const itemsRef = useRef<SessionItemState[]>(items);
  const currentIdxRef = useRef<number>(currentIdx);
  const dirtySeqsRef = useRef<Set<number>>(new Set());
  const questionStartRef = useRef<number>(0);
  const submittingRef = useRef<boolean>(false);
  const accessBlockedRef = useRef<boolean>(false);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    currentIdxRef.current = currentIdx;
    questionStartRef.current = performance.now();
  }, [currentIdx]);

  const accumulateCurrentTime = useCallback((): SessionItemState[] => {
    const idx = currentIdxRef.current;
    const now = performance.now();
    const delta =
      questionStartRef.current > 0 ? Math.max(0, Math.round(now - questionStartRef.current)) : 0;
    questionStartRef.current = now;

    if (delta <= 0) return itemsRef.current;

    const updated = itemsRef.current.map((it, i) =>
      i === idx
        ? { ...it, time_spent_ms: Math.min(600000, (it.time_spent_ms || 0) + delta) }
        : it
    );
    itemsRef.current = updated;
    const seq = updated[idx]?.seq_no;
    if (seq !== undefined) dirtySeqsRef.current.add(seq);
    setItems(updated);
    return updated;
  }, []);

  const buildPayload = useCallback(
    (source: SessionItemState[], onlyDirty: boolean): DraftItemPayload[] => {
      const target = onlyDirty
        ? source.filter((it) => dirtySeqsRef.current.has(it.seq_no))
        : source;
      return target.map((it) => ({
        seq_no: it.seq_no,
        selected_option: it.selected_option,
        is_marked: it.is_marked,
        time_spent_ms: Math.min(600000, Math.max(0, it.time_spent_ms || 0)),
      }));
    },
    []
  );

  const flushDraft = useCallback(
    async (forceAll = false) => {
      if (submittingRef.current || accessBlockedRef.current) return;
      const snapshot = itemsRef.current;
      const payload = buildPayload(snapshot, !forceAll);
      if (payload.length === 0) return;

      // Mirror locally for resilience
      try {
        window.sessionStorage.setItem(storageKey, JSON.stringify(payload));
      } catch {
        // Ignore storage quota errors
      }

      setSyncState("saving");
      try {
        const supabase = createSupabaseBrowserClient();
        const { error } = await supabase.rpc("save_mock_draft", {
          p_session_id: session.session_id,
          p_items: payload,
          p_current_seq_no: (currentIdxRef.current || 0) + 1,
        });
        if (error) {
          if (
            error.message?.includes("mock_already_submitted") ||
            error.message?.includes("mock_time_expired")
          ) {
            return;
          }
          const classified = classifyError(error);
          if (classified.kind === "revoked" || classified.kind === "auth") {
            accessBlockedRef.current = true;
            setAccessNotice({
              kind: classified.kind,
              message: classified.message,
            });
            setSyncState("offline");
            return;
          }
          throw error;
        }
        payload.forEach((p) => dirtySeqsRef.current.delete(p.seq_no));
        setSyncState("saved");
      } catch {
        setSyncState("offline");
      }
    },
    [buildPayload, session.session_id, storageKey]
  );

  // Debounced autosave every 4 seconds + immediate flush when tab hides
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (dirtySeqsRef.current.size > 0) {
        void flushDraft(false);
      }
    }, 4000);

    function handleVisibility() {
      if (document.visibilityState === "hidden") {
        accumulateCurrentTime();
        void flushDraft(false);
      }
    }

    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [accumulateCurrentTime, flushDraft]);

  const jumpToIndex = useCallback(
    (nextIdx: number) => {
      accumulateCurrentTime();
      const clamped = Math.max(0, Math.min(itemsRef.current.length - 1, nextIdx));
      setCurrentIdx(clamped);
      setShowUrdu(false);
      setDrawerOpen(false);
    },
    [accumulateCurrentTime]
  );

  const handleToggleOption = useCallback((optionKey: string) => {
    const idx = currentIdxRef.current;
    const seq = itemsRef.current[idx]?.seq_no;
    if (seq === undefined) return;
    dirtySeqsRef.current.add(seq);

    setItems((prev) =>
      prev.map((it, i) =>
        i === idx
          ? {
              ...it,
              selected_option:
                it.selected_option === optionKey ? null : optionKey,
            }
          : it
      )
    );
  }, []);

  const handleClearAnswer = useCallback(() => {
    const idx = currentIdxRef.current;
    const seq = itemsRef.current[idx]?.seq_no;
    if (seq === undefined) return;
    dirtySeqsRef.current.add(seq);

    setItems((prev) =>
      prev.map((it, i) =>
        i === idx ? { ...it, selected_option: null } : it
      )
    );
  }, []);

  const handleToggleMark = useCallback(() => {
    const idx = currentIdxRef.current;
    const seq = itemsRef.current[idx]?.seq_no;
    if (seq === undefined) return;
    dirtySeqsRef.current.add(seq);

    setItems((prev) =>
      prev.map((it, i) =>
        i === idx ? { ...it, is_marked: !it.is_marked } : it
      )
    );
  }, []);

  const handleFinalSubmit = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitModalOpen(false);
    setSubmitError(null);

    const startedAt = performance.now();
    const latestItems = accumulateCurrentTime();
    const finalItems = buildPayload(latestItems, false);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("submit_mock_session", {
        p_session_id: session.session_id,
        p_final_items: finalItems,
      });

      if (error && !error.message?.includes("already_submitted")) {
        throw new Error(error.message);
      }

      try {
        window.sessionStorage.removeItem(storageKey);
      } catch {
        // ignore
      }

      // Minimum 600ms pen-rule "Checking your OMR sheet..." transition
      const elapsed = performance.now() - startedAt;
      if (elapsed < 600) {
        await new Promise((r) => window.setTimeout(r, 600 - elapsed));
      }

      router.replace(`/mock/${session.session_id}/result`);
    } catch (err) {
      submittingRef.current = false;
      setSubmitting(false);
      const classified = classifyError(
        err,
        "Submission failed — check connection and try again."
      );
      if (classified.kind === "revoked" || classified.kind === "auth") {
        accessBlockedRef.current = true;
        setAccessNotice({ kind: classified.kind, message: classified.message });
      }
      setSubmitModalOpen(true);
      setSubmitError(formatAppError(err, "Submission failed — check connection and try again."));
    }
  }, [accumulateCurrentTime, buildPayload, router, session.session_id, storageKey]);

  const currentItem = items[currentIdx];

  // Desktop keyboard shortcuts (1-5/A-E select, ArrowLeft/Right nav, M mark, C clear)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (submitModalOpen || submitting || !currentItem) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (e.key === "ArrowRight") {
        e.preventDefault();
        jumpToIndex(currentIdxRef.current + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        jumpToIndex(currentIdxRef.current - 1);
      } else if (key === "m") {
        e.preventDefault();
        handleToggleMark();
      } else if (key === "c") {
        e.preventDefault();
        handleClearAnswer();
      } else {
        const map: Record<string, number> = {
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
        const optIdx = map[key];
        if (optIdx !== undefined && currentItem.options[optIdx]) {
          e.preventDefault();
          handleToggleOption(currentItem.options[optIdx].key);
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    submitModalOpen,
    submitting,
    currentItem,
    jumpToIndex,
    handleToggleMark,
    handleClearAnswer,
    handleToggleOption,
  ]);

  const stats = useMemo(() => {
    const answered = items.filter((i) => i.selected_option !== null).length;
    const markedItems = items.filter((i) => i.is_marked);
    return {
      answered,
      unanswered: items.length - answered,
      markedItems,
    };
  }, [items]);

  if (!currentItem) return null;

  const penalty = Number(job.negative_marking_penalty || 0);
  const initialRemaining = Math.max(
    0,
    session.remaining_seconds ?? session.time_limit_seconds ?? 0
  );

  return (
    <div className="min-h-dvh flex flex-col bg-paper text-ink">
      {/* Grading Overlay (>=600ms) */}
      {submitting && (
        <div
          role="status"
          aria-live="assertive"
          className="fixed inset-0 z-70 bg-paper/95 flex flex-col items-center justify-center p-6 text-center space-y-3"
        >
          <p className="font-display text-display-m text-ink">
            Checking your OMR sheet...
          </p>
          <p className="text-caption font-mono text-ink-soft">
            Grading {session.title} on server · Calculating subject ledger
          </p>
          <div className="w-56 h-1.5 rounded-xs bg-sunk overflow-hidden">
            <div className="h-full w-full bg-turmeric animate-ink-fill" />
          </div>
        </div>
      )}

      {/* Minimal Top Exam Hall Bar */}
      <header className="sticky top-0 z-30 border-b border-rule bg-sheet/95">
        <div className="mx-auto max-w-app px-3 sm:px-6 h-topbar flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase shrink-0 ${ACCENT_BADGE[job.theme_accent]}`}
            >
              {job.agency_short}
            </span>
            <div className="min-w-0">
              <span className="block text-ui font-ui font-semibold text-ink truncate">
                {session.title}
              </span>
              <span className="hidden sm:block text-caption font-mono text-ink-muted">
                {job.short_title} ·{" "}
                {penalty > 0
                  ? `+1.00 / -${penalty.toFixed(2)} negative`
                  : "No negative marking"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-caption font-mono text-ink-muted">
              {syncState === "saving"
                ? "Saving..."
                : syncState === "offline"
                  ? "Offline — queued"
                  : "Saved"}
            </span>

            {/* Mobile Clock + Drawer Trigger */}
            <div className="lg:hidden flex items-center gap-2">
              <InvigilatorClock
                mode="countdown"
                initialSeconds={initialRemaining}
                onExpire={() => void handleFinalSubmit()}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDrawerOpen(true)}
              >
                OMR ({stats.answered}/{items.length})
              </Button>
            </div>

            <Button
              variant="turmeric"
              size="sm"
              onClick={() => setSubmitModalOpen(true)}
              disabled={submitting}
              className="lg:hidden"
            >
              Submit
            </Button>
          </div>
        </div>
      </header>

      {/* Main 70 / 30 Exam Hall Split */}
      <main className="flex-1 mx-auto w-full max-w-app px-3 sm:px-6 py-6 sm:py-8 space-y-4">
        {accessNotice && (
          <div
            role="alert"
            className="rounded-sm border border-sindoor-border bg-sindoor-tint px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-ui font-ui text-sindoor"
          >
            <span>{accessNotice.message}</span>
            <Button
              href={
                accessNotice.kind === "auth"
                  ? `/login?next=${encodeURIComponent(`/mock/${session.session_id}`)}`
                  : "/my-jobs"
              }
              variant="lapis"
              size="sm"
            >
              {accessNotice.kind === "auth"
                ? "Sign In Again →"
                : "Return to My Jobs →"}
            </Button>
          </div>
        )}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 70% — Ruled Exam Sheet */}
          <div className="lg:col-span-8 space-y-4">
            <article className="sheet-ruled relative pr-4 sm:pr-7 py-6 space-y-5">
              <span
                className="absolute left-2.5 top-6 text-caption font-mono font-semibold text-sindoor/75 select-none"
                aria-hidden="true"
              >
                Q{String(currentItem.seq_no).padStart(2, "0")}
              </span>

              <div className="flex flex-wrap items-center justify-between gap-2 text-caption font-mono">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-ink-soft font-ui">
                    {currentItem.subject_name}
                  </span>
                  <span className="text-ink-muted">
                    Q {String(currentItem.seq_no).padStart(2, "0")} /{" "}
                    {String(items.length).padStart(2, "0")}
                  </span>
                </div>
                <span className="text-ink-muted">
                  +1.00 / {penalty > 0 ? `-${penalty.toFixed(2)}` : "0.00"}
                </span>
              </div>

              <div>
                <h1 className="font-read text-stem text-ink leading-relaxed font-normal">
                  {currentItem.question}
                </h1>

                {currentItem.question_urdu && (
                  <div className="mt-2.5">
                    <button
                      type="button"
                      onClick={() => setShowUrdu((u) => !u)}
                      className="text-caption font-ui font-medium text-lapis underline decoration-dotted cursor-pointer"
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

              {/* OMR Options — Strictly idle or selected (zero answer feedback!) */}
              <div
                role="radiogroup"
                aria-label="Exam answer options"
                className="space-y-2.5"
              >
                {currentItem.options.map((opt) => {
                  const selected = currentItem.selected_option === opt.key;
                  return (
                    <OmrOptionRow
                      key={opt.key}
                      label={opt.label}
                      text={opt.text}
                      state={selected ? "selected" : "idle"}
                      onSelect={() => handleToggleOption(opt.key)}
                      statusTag={selected ? "Selected" : undefined}
                    />
                  );
                })}
              </div>

              {/* Sheet Action Bar */}
              <div className="pt-4 border-t border-rule flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant={currentItem.is_marked ? "turmeric" : "outline"}
                    size="sm"
                    onClick={handleToggleMark}
                  >
                    {currentItem.is_marked
                      ? "⚑ Marked for Review"
                      : "⚑ Mark for Review"}
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={currentItem.selected_option === null}
                    onClick={handleClearAnswer}
                  >
                    Clear Answer
                  </Button>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="md"
                    disabled={currentIdx === 0}
                    onClick={() => jumpToIndex(currentIdx - 1)}
                  >
                    ← Prev
                  </Button>
                  {currentIdx < items.length - 1 ? (
                    <Button
                      variant="lapis"
                      size="md"
                      onClick={() => jumpToIndex(currentIdx + 1)}
                    >
                      Next →
                    </Button>
                  ) : (
                    <Button
                      variant="turmeric"
                      size="md"
                      onClick={() => setSubmitModalOpen(true)}
                    >
                      Review &amp; Submit →
                    </Button>
                  )}
                </div>
              </div>
            </article>

            <p className="hidden md:block text-caption font-mono text-ink-muted">
              Shortcuts: 1–4 / A–D select · ← / → navigate · M mark · C clear
            </p>
          </div>

          {/* Right 30% — Sticky Desktop Invigilator & OMR Palette */}
          <aside className="hidden lg:block lg:col-span-4 sticky top-20">
            <div className="sheet-card p-5 space-y-5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-rule">
                <span className="text-caption font-mono uppercase text-ink-muted">
                  Exam Clock
                </span>
                <InvigilatorClock
                  mode="countdown"
                  initialSeconds={initialRemaining}
                  onExpire={() => void handleFinalSubmit()}
                />
              </div>

              <OmrPaletteGrid
                items={items}
                currentIdx={currentIdx}
                onJump={jumpToIndex}
              />

              <Button
                variant="turmeric"
                size="lg"
                onClick={() => setSubmitModalOpen(true)}
                disabled={submitting}
                className="w-full"
              >
                Submit Paper
              </Button>
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile OMR Palette Drawer */}
      <ConfirmDialog
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="OMR Question Palette"
        description="Tap any question bubble to jump directly."
      >
        <div className="space-y-4">
          <OmrPaletteGrid
            items={items}
            currentIdx={currentIdx}
            onJump={jumpToIndex}
          />
          <Button
            variant="turmeric"
            size="md"
            onClick={() => {
              setDrawerOpen(false);
              setSubmitModalOpen(true);
            }}
            className="w-full"
          >
            Submit Paper
          </Button>
        </div>
      </ConfirmDialog>

      {/* Submit Confirmation Modal */}
      <ConfirmDialog
        open={submitModalOpen}
        onClose={() => {
          if (!submitting) setSubmitModalOpen(false);
        }}
        title={`Submit ${session.title}?`}
        description="Once submitted, your OMR paper is graded on the server and cannot be changed."
      >
        <div className="space-y-4">
          <dl className="grid grid-cols-3 gap-2 text-center rounded-sm border border-rule bg-sunk p-3 font-mono">
            <div>
              <dt className="text-caption font-ui text-ink-muted">Answered</dt>
              <dd className="text-num font-semibold text-lapis">
                {stats.answered}
              </dd>
            </div>
            <div>
              <dt className="text-caption font-ui text-ink-muted">
                Blank (0 pen.)
              </dt>
              <dd className="text-num font-semibold text-ink-soft">
                {stats.unanswered}
              </dd>
            </div>
            <div>
              <dt className="text-caption font-ui text-ink-muted">Marked</dt>
              <dd className="text-num font-semibold text-turmeric-ink">
                {stats.markedItems.length}
              </dd>
            </div>
          </dl>

          {stats.markedItems.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-caption font-ui text-ink-soft">
                Jump back to marked questions:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {stats.markedItems.map((it) => (
                  <button
                    key={it.seq_no}
                    type="button"
                    onClick={() => {
                      setSubmitModalOpen(false);
                      jumpToIndex(it.seq_no - 1);
                    }}
                    className="px-2 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink text-caption font-mono font-semibold cursor-pointer"
                  >
                    Q{it.seq_no}
                  </button>
                ))}
              </div>
            </div>
          )}

          {submitError && (
            <p
              role="alert"
              className="text-caption font-ui text-sindoor bg-sindoor-tint border border-sindoor-border rounded-sm px-3 py-2"
            >
              {submitError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-rule">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSubmitModalOpen(false)}
              disabled={submitting}
            >
              Return to Paper
            </Button>
            <Button
              variant="turmeric"
              size="sm"
              onClick={() => void handleFinalSubmit()}
              disabled={submitting}
            >
              Submit Final Paper
            </Button>
          </div>
        </div>
      </ConfirmDialog>
    </div>
  );
}
