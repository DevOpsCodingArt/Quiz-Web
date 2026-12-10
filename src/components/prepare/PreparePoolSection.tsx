"use client";

import type { PoolMode, PreparePoolCounts } from "@/lib/types/session";

const MIX_RATIOS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0.5, label: "50 / 50" },
  { value: 0.7, label: "70% Unseen / 30% Wrong" },
  { value: 0.9, label: "90 / 10" },
];

export interface PoolOptionItem {
  key: PoolMode;
  title: string;
  subtitle: string;
  available: number;
  badge?: string;
  disabled: boolean;
  disabledReason?: string;
}

interface PreparePoolSectionProps {
  pool: PoolMode;
  onPoolChange: (next: PoolMode) => void;
  mixRatio: number;
  onMixRatioChange: (next: number) => void;
  includeBookmarked: boolean;
  onIncludeBookmarkedChange: (next: boolean) => void;
  counts: PreparePoolCounts;
  countsLoading: boolean;
  poolOptions: PoolOptionItem[];
}

export function PreparePoolSection({
  pool,
  onPoolChange,
  mixRatio,
  onMixRatioChange,
  includeBookmarked,
  onIncludeBookmarkedChange,
  counts,
  countsLoading,
  poolOptions,
}: PreparePoolSectionProps) {
  return (
    <fieldset className="rounded-md border border-rule-strong bg-paper p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-strong pb-3">
        <legend className="flex items-center gap-2.5 text-heading font-ui font-semibold text-ink">
          <span
            aria-hidden="true"
            className="inline-flex size-6 items-center justify-center rounded-xs bg-lapis text-on-lapis font-mono text-caption font-bold shrink-0"
          >
            1
          </span>
          <span>Which MCQs?</span>
        </legend>
        <span className="inline-flex items-center px-2.5 py-1 rounded-xs border border-rule-strong bg-sunk text-caption font-mono font-semibold text-ink">
          {countsLoading
            ? "Updating counts..."
            : `${counts.total.toLocaleString()} verified in filter`}
        </span>
      </div>

      <div className="space-y-2.5">
        {poolOptions.map((opt) => {
          const selected = pool === opt.key;
          return (
            <div
              key={opt.key}
              className={`rounded-sm transition-colors ${
                opt.disabled
                  ? "border border-rule bg-sunk"
                  : selected
                    ? "border-2 border-lapis bg-lapis-tint shadow-sheet"
                    : "border border-rule-strong bg-sheet hover:bg-paper-hover hover:border-lapis-border focus-within:ring-2 focus-within:ring-lapis focus-within:ring-offset-2 focus-within:ring-offset-paper"
              }`}
            >
              <label
                className={`flex items-start gap-3 p-3.5 sm:p-4 ${
                  opt.disabled ? "cursor-not-allowed" : "cursor-pointer"
                }`}
              >
                <span className="relative mt-0.5 flex size-5 shrink-0 items-center justify-center">
                  <input
                    type="radio"
                    name="prepare-pool"
                    value={opt.key}
                    checked={selected}
                    disabled={opt.disabled}
                    onChange={() => onPoolChange(opt.key)}
                    className="peer sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={`flex size-5 items-center justify-center rounded-bubble border-2 transition-colors ${
                      opt.disabled
                        ? "border-rule-strong bg-paper"
                        : selected
                          ? "border-lapis bg-lapis"
                          : "border-rule-strong bg-paper peer-focus-visible:ring-2 peer-focus-visible:ring-lapis peer-focus-visible:ring-offset-2"
                    }`}
                  >
                    {selected && !opt.disabled && (
                      <span className="size-2 rounded-bubble bg-on-lapis" />
                    )}
                  </span>
                </span>

                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-ui font-ui font-semibold ${
                          opt.disabled ? "text-ink-soft" : "text-ink"
                        }`}
                      >
                        {opt.title}
                      </span>
                      {opt.badge && !opt.disabled && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-caption font-mono font-semibold text-turmeric-ink uppercase">
                          {opt.badge}
                        </span>
                      )}
                      {selected && !opt.disabled && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-xs bg-lapis text-on-lapis text-caption font-mono font-semibold uppercase">
                          Selected
                        </span>
                      )}
                    </div>

                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold shrink-0 ${
                        opt.disabled
                          ? "border-rule-strong bg-paper text-ink-soft"
                          : selected
                            ? "border-lapis bg-lapis text-on-lapis"
                            : "border-rule-strong bg-sunk text-ink"
                      }`}
                    >
                      {opt.disabled && opt.disabledReason
                        ? opt.disabledReason
                        : `${opt.available.toLocaleString()} available`}
                    </span>
                  </div>

                  <p
                    className={`mt-1 text-caption font-ui ${
                      opt.disabled
                        ? "text-ink-soft"
                        : selected
                          ? "text-ink"
                          : "text-ink-soft"
                    }`}
                  >
                    {opt.subtitle}
                  </p>
                </div>
              </label>

              {/* Inline Mix Ratio Controls */}
              {opt.key === "mix" && selected && !opt.disabled && (
                <div className="px-4 py-3 pl-11 flex flex-wrap items-center gap-2 border-t border-lapis-border bg-paper/70 rounded-b-sm">
                  <span className="text-caption font-ui font-semibold text-ink mr-1">
                    Mix ratio:
                  </span>
                  {MIX_RATIOS.map((r) => {
                    const activeRatio = Math.abs(mixRatio - r.value) < 0.01;
                    return (
                      <button
                        key={r.value}
                        type="button"
                        aria-pressed={activeRatio}
                        onClick={() => onMixRatioChange(r.value)}
                        className={`px-3 py-1.5 rounded-xs text-caption font-mono cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lapis focus-visible:ring-offset-2 focus-visible:ring-offset-paper ${
                          activeRatio
                            ? "border-2 border-lapis bg-lapis text-on-lapis font-semibold shadow-stamp"
                            : "border border-rule-strong bg-sheet text-ink font-medium hover:bg-paper-hover hover:border-lapis"
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <label
        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-sm border text-ui font-ui cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-lapis focus-within:ring-offset-2 focus-within:ring-offset-paper ${
          includeBookmarked
            ? "border-2 border-lapis bg-lapis-tint text-ink font-semibold"
            : "border-rule-strong bg-sheet text-ink hover:bg-paper-hover hover:border-lapis-border"
        }`}
      >
        <span className="inline-flex items-center gap-2.5">
          <input
            type="checkbox"
            checked={includeBookmarked}
            onChange={(e) => onIncludeBookmarkedChange(e.target.checked)}
            className="size-4 accent-lapis cursor-pointer"
          />
          <span>Prioritize Bookmarked MCQs</span>
        </span>
        <span
          className={`px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold ${
            includeBookmarked
              ? "border-lapis bg-lapis text-on-lapis"
              : "border-rule-strong bg-sunk text-ink"
          }`}
        >
          {counts.bookmarked} saved
        </span>
      </label>
    </fieldset>
  );
}
