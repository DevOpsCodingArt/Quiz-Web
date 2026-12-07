"use client";

import type { ReactNode } from "react";
import { InvigilatorClock } from "@/components/quiz/InvigilatorClock";

interface FocusSessionBarProps {
  currentSeq: number;
  totalQuestions: number;
  answeredCount: number;
  subjectName: string;
  clockMode: "countdown" | "stopwatch";
  clockInitialSeconds: number;
  clockPaused?: boolean;
  onClockExpire?: () => void;
  bookmarked?: boolean;
  onToggleBookmark?: () => void;
  onRequestExit: () => void;
  rightSlot?: ReactNode;
}

export function FocusSessionBar({
  currentSeq,
  totalQuestions,
  answeredCount,
  subjectName,
  clockMode,
  clockInitialSeconds,
  clockPaused = false,
  onClockExpire,
  bookmarked = false,
  onToggleBookmark,
  onRequestExit,
  rightSlot,
}: FocusSessionBarProps) {
  const progressPct = Math.min(
    100,
    Math.round((answeredCount / Math.max(1, totalQuestions)) * 100)
  );
  const seqLabel = String(currentSeq).padStart(2, "0");
  const totalLabel = String(totalQuestions).padStart(2, "0");

  return (
    <header className="sticky top-0 z-30 bg-sheet/95 border-b border-rule">
      <div className="mx-auto max-w-reading px-3 sm:px-6 h-topbar flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onRequestExit}
            aria-label="Leave session"
            className="size-10 inline-flex items-center justify-center rounded-sm border border-rule bg-sunk text-ink-soft hover:text-ink hover:bg-paper-hover cursor-pointer shrink-0"
          >
            ✕
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-num font-mono font-semibold text-ink whitespace-nowrap">
                Q {seqLabel} / {totalLabel}
              </span>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-ui text-ink-soft truncate max-w-44">
                {subjectName}
              </span>
            </div>
            <span className="sm:hidden block text-caption font-ui text-ink-muted truncate max-w-36">
              {subjectName}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <InvigilatorClock
            mode={clockMode}
            initialSeconds={clockInitialSeconds}
            paused={clockPaused}
            onExpire={onClockExpire}
          />

          {onToggleBookmark && (
            <button
              type="button"
              onClick={onToggleBookmark}
              aria-label={bookmarked ? "Remove bookmark" : "Bookmark question"}
              aria-pressed={bookmarked}
              title="Bookmark (B)"
              className={`size-10 inline-flex items-center justify-center rounded-sm border text-option transition-colors cursor-pointer ${
                bookmarked
                  ? "border-turmeric-border bg-turmeric-tint text-turmeric-ink"
                  : "border-rule bg-sunk text-ink-soft hover:text-ink"
              }`}
            >
              {bookmarked ? "★" : "☆"}
            </button>
          )}

          {rightSlot}
        </div>
      </div>

      {/* 2px Bottom Turmeric Progress Thread */}
      <div className="h-0.5 w-full bg-sunk" aria-hidden="true">
        <div
          className="h-full bg-turmeric transition-[width] duration-300 ease-ink"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </header>
  );
}
