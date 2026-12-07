import type { CSSProperties } from "react";

interface InkProgressBarProps {
  value: number;
  tone?: "lapis" | "firoza" | "sabz" | "turmeric" | "sindoor";
  index?: number;
  label?: string;
}

const TONE_VARS: Record<NonNullable<InkProgressBarProps["tone"]>, string> = {
  lapis: "var(--lapis)",
  firoza: "var(--firoza)",
  sabz: "var(--sabz)",
  turmeric: "var(--turmeric)",
  sindoor: "var(--sindoor)",
};

export function InkProgressBar({
  value,
  tone = "lapis",
  index = 0,
  label,
}: InkProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));

  return (
    <div
      className="ink-bar w-full"
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <i
        style={
          {
            width: `${clamped}%`,
            "--bar-fill": TONE_VARS[tone],
            "--i": index,
          } as CSSProperties
        }
      />
    </div>
  );
}

interface CoverageStackBarProps {
  total: number;
  mastered: number;
  correct1: number;
  wrongPool: number;
  unseen: number;
}

export function CoverageStackBar({
  total,
  mastered,
  correct1,
  wrongPool,
  unseen,
}: CoverageStackBarProps) {
  const denom = Math.max(1, total);
  const wMastered = (mastered / denom) * 100;
  const wCorrect1 = (correct1 / denom) * 100;
  const wWrong = (wrongPool / denom) * 100;
  const wUnseen = Math.max(0, 100 - wMastered - wCorrect1 - wWrong);

  return (
    <div className="space-y-2">
      <div
        className="h-2.5 w-full rounded-xs bg-sunk overflow-hidden flex"
        aria-label={`Syllabus coverage: ${mastered} mastered, ${correct1} correct once, ${wrongPool} wrong pool, ${unseen} unseen`}
      >
        {wMastered > 0 && (
          <span
            className="bg-state-mastered h-full"
            style={{ width: `${wMastered}%` }}
          />
        )}
        {wCorrect1 > 0 && (
          <span
            className="bg-state-correct1 h-full"
            style={{ width: `${wCorrect1}%` }}
          />
        )}
        {wWrong > 0 && (
          <span
            className="bg-state-wrong h-full"
            style={{ width: `${wWrong}%` }}
          />
        )}
        {wUnseen > 0 && (
          <span
            className="bg-state-unseen/35 h-full"
            style={{ width: `${wUnseen}%` }}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption font-mono text-ink-soft">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-xs bg-state-mastered" aria-hidden="true" />
          Mastered {mastered}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-xs bg-state-correct1" aria-hidden="true" />
          Correct 1x {correct1}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-xs bg-state-wrong" aria-hidden="true" />
          Wrong Pool {wrongPool}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-xs bg-state-unseen/50" aria-hidden="true" />
          Unseen {unseen}
        </span>
      </div>
    </div>
  );
}
