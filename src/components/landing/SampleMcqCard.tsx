"use client";

import { useState } from "react";
import type { SampleMcq } from "@/lib/data/featured-jobs";
import {
  OmrOptionRow,
  type OmrVisualState,
} from "@/components/quiz/OmrOptionRow";
import { ExaminerStamp } from "@/components/quiz/ExaminerStamp";
import { MarginNote } from "@/components/quiz/MarginNote";

interface SampleMcqCardProps {
  mcq: SampleMcq;
}

export function SampleMcqCard({ mcq }: SampleMcqCardProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const revealed = selected !== null;
  const isCorrect = selected === mcq.correctKey;

  function getOptionState(key: string): OmrVisualState {
    if (!revealed) return "idle";
    if (key === mcq.correctKey) return "correct";
    if (key === selected) return "wrong";
    return "muted";
  }

  return (
    <div className="sheet-ruled relative border border-rule pr-5 py-6 sm:pr-7 sm:py-7">
      {/* Margin Question Number */}
      <span
        aria-hidden="true"
        className="absolute left-2.5 top-6 text-caption font-mono font-bold text-sindoor/75"
      >
        Q01
      </span>

      {/* Top Meta Row + Stamp Slot */}
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="space-y-0.5">
          <p className="text-caption font-mono uppercase text-ink-muted">
            Interactive Sample · {mcq.subjectName}
          </p>
          <p className="text-caption font-ui text-ink-soft">{mcq.jobLabel}</p>
        </div>

        {revealed && (
          <ExaminerStamp
            verdict={isCorrect ? "correct" : "wrong"}
            animated
          />
        )}
      </div>

      {/* Question Stem (Literata Serif) */}
      <p className="text-stem font-read font-medium text-ink mb-5">
        {mcq.question}
      </p>

      {/* OMR Option Rows */}
      <div
        role="radiogroup"
        aria-label="Sample MCQ options"
        className="space-y-2.5"
      >
        {mcq.options.map((opt) => {
          const optState = getOptionState(opt.key);
          return (
            <OmrOptionRow
              key={opt.key}
              label={opt.label}
              text={opt.text}
              state={optState}
              disabled={revealed}
              statusTag={
                optState === "correct"
                  ? "Correct"
                  : optState === "wrong"
                    ? "Your answer"
                    : undefined
              }
              onSelect={() => setSelected(opt.key)}
            />
          );
        })}
      </div>

      {/* Screen-Reader Live Feedback */}
      <div aria-live="polite" className="sr-only">
        {revealed
          ? isCorrect
            ? `Correct. ${mcq.why}`
            : `Incorrect. Correct answer is ${mcq.correctKey}. ${mcq.why}`
          : ""}
      </div>

      {/* Instant Prepare Feedback (Examiner's Margin Note) */}
      {revealed ? (
        <div className="mt-5 space-y-3">
          <MarginNote
            explanationWhy={mcq.why}
            explanationExtra={mcq.extraInfo}
            sourceLabel={mcq.sourceLabel}
            showTools={false}
            animated
          />
          <div className="flex items-center justify-between pt-1">
            <span className="text-caption font-mono text-ink-muted">
              Prepare Mode reveals answers immediately
            </span>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="text-caption font-ui font-semibold text-lapis underline decoration-dotted underline-offset-4 hover:decoration-solid cursor-pointer"
            >
              Reset sample
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-caption font-mono text-ink-muted">
          Tap an OMR bubble above to test instant Prepare Mode feedback.
        </p>
      )}
    </div>
  );
}
