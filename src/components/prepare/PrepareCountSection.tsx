"use client";

const PRESET_COUNTS = [10, 20, 30, 50, 100] as const;

interface PrepareCountSectionProps {
  count: number;
  customCountInput: string;
  onSelectPreset: (next: number) => void;
  onCustomCountChange: (raw: string) => void;
  expectedQuestionCount: number;
  needsFallbackNotice: boolean;
  rawPoolAvailable: number;
  maxCapByQuota: number;
  totalBankCount: number;
  fillFallback: boolean;
  onFillFallbackChange: (next: boolean) => void;
}

export function PrepareCountSection({
  count,
  customCountInput,
  onSelectPreset,
  onCustomCountChange,
  expectedQuestionCount,
  needsFallbackNotice,
  rawPoolAvailable,
  maxCapByQuota,
  totalBankCount,
  fillFallback,
  onFillFallbackChange,
}: PrepareCountSectionProps) {
  const customActive = customCountInput.trim() !== "";

  return (
    <fieldset className="rounded-md border border-rule-strong bg-paper p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-strong pb-3">
        <legend className="flex items-center gap-2.5 text-heading font-ui font-semibold text-ink">
          <span
            aria-hidden="true"
            className="inline-flex size-6 items-center justify-center rounded-xs bg-lapis text-on-lapis font-mono text-caption font-bold shrink-0"
          >
            2
          </span>
          <span>How many MCQs?</span>
        </legend>
        <span className="inline-flex items-center px-2.5 py-1 rounded-xs border border-rule-strong bg-sunk text-caption font-mono font-semibold text-ink">
          Paper size: {expectedQuestionCount} MCQs
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {PRESET_COUNTS.map((n) => {
          const active = count === n && !customActive;
          return (
            <button
              key={n}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectPreset(n)}
              className={`min-h-11 min-w-14 px-4 rounded-sm font-mono text-num font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lapis focus-visible:ring-offset-2 focus-visible:ring-offset-paper ${
                active
                  ? "border-2 border-lapis bg-lapis text-on-lapis shadow-stamp"
                  : "border border-rule-strong bg-sheet text-ink hover:bg-paper-hover hover:border-lapis"
              }`}
            >
              {n}
            </button>
          );
        })}

        <div className="inline-flex items-center gap-2 pl-1">
          <label
            htmlFor="custom-mcq-count"
            className="text-caption font-ui font-semibold text-ink"
          >
            Custom:
          </label>
          <input
            id="custom-mcq-count"
            type="number"
            min={1}
            max={200}
            value={customCountInput}
            onChange={(e) => onCustomCountChange(e.target.value)}
            placeholder="1–200"
            className={`w-24 h-11 px-3 rounded-sm text-num font-mono text-ink placeholder:text-ink-soft transition-colors focus:outline-none focus:ring-2 focus:ring-lapis focus:ring-offset-2 focus:ring-offset-paper ${
              customActive
                ? "border-2 border-lapis bg-lapis-tint font-semibold"
                : "border border-rule-strong bg-sheet"
            }`}
          />
        </div>
      </div>

      {/* Smart Pool Fallback Banner */}
      {needsFallbackNotice && (
        <div className="rounded-sm border-2 border-turmeric-border bg-turmeric-tint px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-ui font-ui text-ink">
          <span>
            Only <strong className="font-mono font-bold">{rawPoolAvailable}</strong>{" "}
            MCQs match this pool. Top up remaining from the job bank?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={fillFallback}
              onClick={() => onFillFallbackChange(true)}
              className={`px-3 py-1.5 rounded-xs text-caption font-mono font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lapis focus-visible:ring-offset-2 ${
                fillFallback
                  ? "border-2 border-lapis bg-lapis text-on-lapis shadow-stamp"
                  : "border border-rule-strong bg-sheet text-ink hover:bg-paper-hover hover:border-lapis"
              }`}
            >
              Top up ({Math.min(maxCapByQuota, totalBankCount)})
            </button>
            <button
              type="button"
              aria-pressed={!fillFallback}
              onClick={() => onFillFallbackChange(false)}
              className={`px-3 py-1.5 rounded-xs text-caption font-mono font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lapis focus-visible:ring-offset-2 ${
                !fillFallback
                  ? "border-2 border-lapis bg-lapis text-on-lapis shadow-stamp"
                  : "border border-rule-strong bg-sheet text-ink hover:bg-paper-hover hover:border-lapis"
              }`}
            >
              Just {rawPoolAvailable}
            </button>
          </div>
        </div>
      )}
    </fieldset>
  );
}
