"use client";

import type { SessionItemState } from "@/lib/types/session";

interface OmrPaletteGridProps {
  items: SessionItemState[];
  currentIdx: number;
  onJump: (index: number) => void;
}

export function OmrPaletteGrid({
  items,
  currentIdx,
  onJump,
}: OmrPaletteGridProps) {
  const answeredCount = items.filter((i) => i.selected_option !== null).length;
  const markedCount = items.filter((i) => i.is_marked).length;
  const unansweredCount = items.length - answeredCount;

  return (
    <div className="space-y-4">
      {/* Live Counter Strip */}
      <dl className="grid grid-cols-3 gap-2 text-center border border-rule rounded-sm bg-sunk p-2.5 font-mono">
        <div>
          <dt className="text-caption font-ui text-ink-muted">Answered</dt>
          <dd className="text-num font-semibold text-lapis">{answeredCount}</dd>
        </div>
        <div>
          <dt className="text-caption font-ui text-ink-muted">Marked</dt>
          <dd className="text-num font-semibold text-turmeric-ink">
            {markedCount}
          </dd>
        </div>
        <div>
          <dt className="text-caption font-ui text-ink-muted">Blank</dt>
          <dd className="text-num font-semibold text-ink-soft">
            {unansweredCount}
          </dd>
        </div>
      </dl>

      {/* OMR Bubble Grid */}
      <div
        className="grid grid-cols-5 sm:grid-cols-6 lg:grid-cols-5 gap-2 max-h-80 overflow-y-auto p-1"
        role="navigation"
        aria-label="OMR question navigator"
      >
        {items.map((item, idx) => {
          const isCurrent = idx === currentIdx;
          const isAnswered = item.selected_option !== null;
          const isMarked = item.is_marked;

          let bubbleClasses =
            "border border-rule-strong bg-sheet text-ink-soft hover:border-lapis";
          if (isAnswered) {
            bubbleClasses = "border border-lapis bg-lapis text-on-lapis";
          } else if (isMarked) {
            bubbleClasses =
              "border-2 border-turmeric bg-turmeric-tint text-turmeric-ink";
          }

          return (
            <button
              key={item.seq_no}
              type="button"
              onClick={() => onJump(idx)}
              aria-label={`Question ${item.seq_no}${
                isAnswered ? ", answered" : ", unanswered"
              }${isMarked ? ", marked for review" : ""}`}
              aria-current={isCurrent ? "true" : undefined}
              className={`relative size-9 mx-auto rounded-full font-mono text-caption font-semibold inline-flex items-center justify-center transition-colors cursor-pointer ${bubbleClasses} ${
                isCurrent ? "ring-2 ring-ink ring-offset-2 ring-offset-sheet" : ""
              }`}
            >
              {item.seq_no}
              {isAnswered && isMarked && (
                <span
                  aria-hidden="true"
                  className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-turmeric border border-sheet"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Compact Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption font-ui text-ink-muted pt-1 border-t border-rule">
        <span className="inline-flex items-center gap-1">
          <span className="size-2.5 rounded-full bg-lapis" aria-hidden="true" />
          Answered
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            className="size-2.5 rounded-full border-2 border-turmeric"
            aria-hidden="true"
          />
          Marked
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            className="size-2.5 rounded-full border border-rule-strong"
            aria-hidden="true"
          />
          Blank
        </span>
      </div>
    </div>
  );
}
