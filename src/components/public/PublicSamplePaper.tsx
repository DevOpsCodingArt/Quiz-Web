"use client";

import { useState } from "react";
import Link from "next/link";
import type { PublicSampleMcqItem } from "@/lib/data/public-catalog";
import { OmrOptionRow, type OmrVisualState } from "@/components/quiz/OmrOptionRow";
import { ExaminerStamp } from "@/components/quiz/ExaminerStamp";

interface PublicSamplePaperProps {
  samples: PublicSampleMcqItem[];
  jobSlug: string;
  jobShortTitle: string;
  totalMcqs: number;
}

export function PublicSamplePaper({
  samples,
  jobSlug,
  jobShortTitle,
  totalMcqs,
}: PublicSamplePaperProps) {
  const [picks, setPicks] = useState<Record<number, string>>({});

  if (samples.length === 0) return null;

  const answeredCount = Object.keys(picks).length;
  const correctCount = samples.filter(
    (s) => picks[s.mcq_id] && picks[s.mcq_id] === s.correct_option
  ).length;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-caption font-mono uppercase text-turmeric-ink font-semibold">
            Live Sample Paper · Instant Explanations
          </p>
          <h2 className="font-display text-display-m text-ink mt-0.5">
            Try {samples.length} Verified {jobShortTitle} MCQs
          </h2>
        </div>

        <span className="text-caption font-mono text-ink-soft">
          Sample Score: <strong className="text-ink">{correctCount}</strong> /{" "}
          {answeredCount} answered
        </span>
      </div>

      <div className="space-y-5">
        {samples.map((item, idx) => {
          const picked = picks[item.mcq_id] ?? null;
          const revealed = picked !== null;
          const isCorrect = picked === item.correct_option;

          return (
            <article
              key={item.mcq_id}
              className="sheet-ruled relative pr-4 sm:pr-6 py-5 space-y-4"
            >
              <span
                className="absolute left-2.5 top-5 text-caption font-mono font-semibold text-sindoor/70 select-none"
                aria-hidden="true"
              >
                Q{String(idx + 1).padStart(2, "0")}
              </span>

              <div className="min-h-8 flex items-center justify-between gap-2">
                <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-ui text-ink-soft">
                  {item.subject_name}
                </span>
                {revealed && (
                  <ExaminerStamp
                    verdict={isCorrect ? "correct" : "wrong"}
                    animated
                  />
                )}
              </div>

              <p className="font-read text-stem text-ink leading-relaxed">
                {item.question}
              </p>

              <div role="radiogroup" className="space-y-2">
                {item.options.map((opt) => {
                  let state: OmrVisualState = "idle";
                  let tag: string | undefined;

                  if (revealed) {
                    if (opt.key === item.correct_option) {
                      state = "correct";
                      tag =
                        picked === opt.key
                          ? "Your answer · Correct"
                          : "Correct";
                    } else if (picked === opt.key) {
                      state = "wrong";
                      tag = "Your answer";
                    } else {
                      state = "muted";
                    }
                  }

                  return (
                    <OmrOptionRow
                      key={opt.key}
                      label={opt.label}
                      text={opt.text}
                      state={state}
                      disabled={revealed}
                      statusTag={tag}
                      onSelect={() =>
                        setPicks((prev) => ({
                          ...prev,
                          [item.mcq_id]: opt.key,
                        }))
                      }
                    />
                  );
                })}
              </div>

              {revealed && (item.explanation_why_md || item.explanation_extra_md) && (
                <div className="margin-note px-4 py-3 space-y-2 animate-note">
                  {item.explanation_why_md && (
                    <div>
                      <span className="block text-caption font-mono uppercase text-turmeric-ink font-semibold mb-0.5">
                        Why
                      </span>
                      <p className="font-read text-read text-ink">
                        {item.explanation_why_md}
                      </p>
                    </div>
                  )}
                  {item.explanation_extra_md && (
                    <div className="pt-1.5 border-t border-rule/70">
                      <span className="block text-caption font-mono uppercase text-ink-muted font-semibold mb-0.5">
                        Extra Info
                      </span>
                      <p className="font-read text-ui text-ink-soft">
                        {item.explanation_extra_md}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Bottom Conversion Strip */}
      <div className="gazette-frame p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="font-display text-display-m text-ink">
            Ready for the Full {jobShortTitle} Bank?
          </p>
          <p className="text-ui font-read text-ink-soft">
            Sign in to practice all{" "}
            <strong className="font-mono text-ink">
              {totalMcqs.toLocaleString()}
            </strong>{" "}
            verified MCQs, track spaced mistake recovery, and sit timed Mock
            Tests.
          </p>
        </div>
        <Link
          href={`/login?job=${encodeURIComponent(jobSlug)}`}
          className="btn-turmeric inline-flex items-center justify-center min-h-11 px-5 text-ui font-ui font-semibold whitespace-nowrap"
        >
          Sign In to Start Preparing →
        </Link>
      </div>
    </section>
  );
}
