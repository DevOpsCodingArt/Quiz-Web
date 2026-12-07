"use client";

import { useState } from "react";

interface FormulaBreakdown {
  mastery_weighted_pct: number;
  mock_avg_last3_pct: number | null;
  recent_accuracy_pct: number;
}

interface ReadinessSealProps {
  score: number;
  band: string;
  isUnlocked: boolean;
  answersTotal?: number;
  targetScore?: number;
  size?: "sm" | "md" | "lg";
  formula?: FormulaBreakdown;
}

const SIZE_MAP = {
  sm: { box: 72, stroke: 5, textClass: "text-num-l" },
  md: { box: 108, stroke: 6, textClass: "text-display-m" },
  lg: { box: 128, stroke: 7, textClass: "text-display-l" },
} as const;

export function ReadinessSeal({
  score,
  band,
  isUnlocked,
  answersTotal = 0,
  targetScore = 80,
  size = "md",
  formula,
}: ReadinessSealProps) {
  const [showFormula, setShowFormula] = useState(false);
  const { box, stroke, textClass } = SIZE_MAP[size];
  const radius = (box - stroke * 2 - 8) / 2;
  const circumference = 2 * Math.PI * radius;

  const pct = isUnlocked
    ? Math.max(0, Math.min(100, Number(score) || 0))
    : Math.max(0, Math.min(100, (answersTotal / 20) * 100));
  const dashOffset = circumference - (pct / 100) * circumference;

  const isExamReady = isUnlocked && pct >= Math.max(80, targetScore);
  const ringStrokeClass = !isUnlocked
    ? "stroke-rule-strong"
    : isExamReady
      ? "stroke-lapis"
      : "stroke-turmeric";

  return (
    <div className="relative inline-flex flex-col items-center gap-1.5">
      <div
        className="relative inline-grid place-items-center"
        style={{ width: box, height: box }}
      >
        <svg
          width={box}
          height={box}
          viewBox={`0 0 ${box} ${box}`}
          aria-hidden="true"
          className="-rotate-90"
        >
          {/* Outer stamped stationery ring */}
          <circle
            cx={box / 2}
            cy={box / 2}
            r={radius + 3}
            fill="none"
            className="stroke-rule"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          {/* Track */}
          <circle
            cx={box / 2}
            cy={box / 2}
            r={radius}
            fill="none"
            className="stroke-sunk"
            strokeWidth={stroke}
          />
          {/* Progress arc */}
          <circle
            cx={box / 2}
            cy={box / 2}
            r={radius}
            fill="none"
            className={`${ringStrokeClass} transition-[stroke-dashoffset] duration-700 ease-ink`}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
          {isUnlocked ? (
            <>
              <span className={`font-display leading-none text-ink ${textClass}`}>
                {Math.round(pct)}
              </span>
              <span className="text-caption font-mono uppercase text-ink-muted mt-0.5">
                {size === "sm" ? "%" : "READY"}
              </span>
            </>
          ) : (
            <>
              <span className="font-mono font-bold text-num text-ink">
                {Math.min(answersTotal, 20)}/20
              </span>
              {size !== "sm" && (
                <span className="text-caption font-mono uppercase text-ink-muted">
                  LOCKED
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {size !== "sm" && (
        <div className="flex flex-col items-center text-center gap-0.5">
          <span
            className={`text-caption font-mono uppercase font-semibold ${
              isExamReady
                ? "text-lapis"
                : isUnlocked
                  ? "text-turmeric-ink"
                  : "text-ink-muted"
            }`}
          >
            {isExamReady ? "✦ " : ""}
            {band}
          </span>

          {formula && (
            <button
              type="button"
              onClick={() => setShowFormula((v) => !v)}
              aria-expanded={showFormula}
              className="text-caption font-ui text-lapis underline decoration-dotted underline-offset-4 hover:decoration-solid cursor-pointer"
            >
              {showFormula ? "Hide formula" : "How is this scored?"}
            </button>
          )}
        </div>
      )}

      {formula && showFormula && (
        <div
          role="region"
          aria-label="Readiness formula breakdown"
          className="z-20 mt-1 w-64 p-3 rounded-sheet bg-sheet border border-rule-strong shadow-lifted text-left space-y-1.5"
        >
          <p className="text-caption font-mono uppercase text-ink-muted">
            {formula.mock_avg_last3_pct !== null
              ? "Formula: 45% Mastery + 35% Mocks + 20% Recent"
              : "Formula: 65% Mastery + 35% Recent (No Full Mock yet)"}
          </p>
          <dl className="space-y-1 text-caption font-mono">
            <div className="flex justify-between">
              <dt className="text-ink-soft">Weighted Mastery</dt>
              <dd className="text-ink font-semibold">
                {Number(formula.mastery_weighted_pct).toFixed(1)}%
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-soft">Last-3 Full Mocks</dt>
              <dd className="text-ink font-semibold">
                {formula.mock_avg_last3_pct !== null
                  ? `${Number(formula.mock_avg_last3_pct).toFixed(1)}%`
                  : "—"}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-soft">Recent-200 Accuracy</dt>
              <dd className="text-ink font-semibold">
                {Number(formula.recent_accuracy_pct).toFixed(1)}%
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}
