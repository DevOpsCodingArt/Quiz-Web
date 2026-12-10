"use client";

import type { TimeMode } from "@/lib/types/session";

const TIME_MODES: ReadonlyArray<{ value: TimeMode; label: string }> = [
  { value: "none", label: "No limit" },
  { value: "relaxed", label: "Relaxed (1.5x)" },
  { value: "exam", label: "Exam pace (1x)" },
  { value: "speed", label: "Speed (0.75x)" },
  { value: "custom", label: "Custom" },
];

interface PreparePaceSectionProps {
  timeMode: TimeMode;
  onTimeModeChange: (next: TimeMode) => void;
  customMinutes: number;
  onCustomMinutesChange: (next: number) => void;
  officialPaceSec: number;
  durationSummaryText: string;
  expectedQuestionCount: number;
  isTimed: boolean;
  pauseOnReveal: boolean;
  onPauseOnRevealChange: (next: boolean) => void;
  advancedOpen: boolean;
  onToggleAdvanced: () => void;
  revealAtEnd: boolean;
  onRevealAtEndChange: (next: boolean) => void;
}

export function PreparePaceSection({
  timeMode,
  onTimeModeChange,
  customMinutes,
  onCustomMinutesChange,
  officialPaceSec,
  durationSummaryText,
  expectedQuestionCount,
  isTimed,
  pauseOnReveal,
  onPauseOnRevealChange,
  advancedOpen,
  onToggleAdvanced,
  revealAtEnd,
  onRevealAtEndChange,
}: PreparePaceSectionProps) {
  return (
    <fieldset className="rounded-md border border-rule-strong bg-paper p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-strong pb-3">
        <legend className="flex items-center gap-2.5 text-heading font-ui font-semibold text-ink">
          <span
            aria-hidden="true"
            className="inline-flex size-6 items-center justify-center rounded-xs bg-lapis text-on-lapis font-mono text-caption font-bold shrink-0"
          >
            3
          </span>
          <span>Time &amp; Pace</span>
        </legend>
        <span className="inline-flex items-center px-2.5 py-1 rounded-xs border border-rule-strong bg-sunk text-caption font-mono font-semibold text-ink">
          Official pace: {Math.round(officialPaceSec)}s / MCQ
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {TIME_MODES.map((m) => {
          const active = timeMode === m.value;
          return (
            <button
              key={m.value}
              type="button"
              aria-pressed={active}
              onClick={() => onTimeModeChange(m.value)}
              className={`min-h-10 px-3.5 rounded-sm text-caption font-ui font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lapis focus-visible:ring-offset-2 focus-visible:ring-offset-paper ${
                active
                  ? "border-2 border-lapis bg-lapis text-on-lapis shadow-stamp"
                  : "border border-rule-strong bg-sheet text-ink hover:bg-paper-hover hover:border-lapis"
              }`}
            >
              {m.label}
            </button>
          );
        })}

        {timeMode === "custom" && (
          <div className="inline-flex items-center gap-1.5 pl-1">
            <input
              type="number"
              min={1}
              max={300}
              value={customMinutes}
              onChange={(e) =>
                onCustomMinutesChange(
                  Math.min(300, Math.max(1, parseInt(e.target.value, 10) || 1))
                )
              }
              aria-label="Custom minutes"
              className="w-20 h-10 px-2.5 rounded-sm border-2 border-lapis bg-lapis-tint text-num font-mono font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-lapis focus:ring-offset-2 focus:ring-offset-paper"
            />
            <span className="text-caption font-mono font-semibold text-ink">
              min
            </span>
          </div>
        )}
      </div>

      {/* High-Contrast Computed Time Readout */}
      <div className="rounded-sm border border-lapis-border bg-lapis-tint px-3.5 py-2.5 text-ui font-mono font-semibold text-ink">
        {isTimed
          ? `Estimated timer: ${durationSummaryText} for ${expectedQuestionCount} MCQs`
          : "Untimed stopwatch — study at your own pace with no countdown"}
      </div>

      <div className="space-y-2.5 pt-0.5">
        {timeMode !== "none" && (
          <label className="flex items-start gap-2.5 rounded-sm border border-rule-strong bg-sheet px-3.5 py-2.5 text-ui font-ui text-ink cursor-pointer hover:bg-paper-hover transition-colors focus-within:ring-2 focus-within:ring-lapis focus-within:ring-offset-2 focus-within:ring-offset-paper">
            <input
              type="checkbox"
              checked={pauseOnReveal}
              onChange={(e) => onPauseOnRevealChange(e.target.checked)}
              className="mt-0.5 size-4 accent-lapis shrink-0 cursor-pointer"
            />
            <span>
              <span className="font-semibold text-ink">
                Pause clock while reading explanation
              </span>{" "}
              <span className="block sm:inline text-caption font-ui text-ink-soft">
                (recommended — measures thinking time only)
              </span>
            </span>
          </label>
        )}

        <div>
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={onToggleAdvanced}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs border border-rule-strong bg-sheet hover:bg-paper-hover hover:border-lapis text-caption font-ui font-semibold text-lapis cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lapis focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
          >
            <span>{advancedOpen ? "Hide advanced options" : "Advanced options"}</span>
            <span aria-hidden="true">{advancedOpen ? "▴" : "▾"}</span>
          </button>

          {advancedOpen && (
            <label className="mt-2.5 flex items-start gap-2.5 rounded-sm border border-rule-strong bg-sheet px-3.5 py-2.5 text-ui font-ui text-ink cursor-pointer hover:bg-paper-hover transition-colors focus-within:ring-2 focus-within:ring-lapis focus-within:ring-offset-2 focus-within:ring-offset-paper">
              <input
                type="checkbox"
                checked={revealAtEnd}
                onChange={(e) => onRevealAtEndChange(e.target.checked)}
                className="mt-0.5 size-4 accent-lapis shrink-0 cursor-pointer"
              />
              <span>
                <span className="font-semibold text-ink">
                  Reveal answers only at end of session
                </span>{" "}
                <span className="block sm:inline text-caption font-ui text-ink-soft">
                  (quiz-drill mode — hides immediate feedback until finish)
                </span>
              </span>
            </label>
          )}
        </div>
      </div>
    </fieldset>
  );
}
