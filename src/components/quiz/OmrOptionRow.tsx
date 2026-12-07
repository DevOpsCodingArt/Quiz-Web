"use client";

import type { CSSProperties } from "react";

export type OmrVisualState =
  | "idle"
  | "selected"
  | "correct"
  | "wrong"
  | "muted";

interface OmrOptionRowProps {
  label: string; // 'A' | 'B' | 'C' | 'D' | 'E'
  text: string;
  state: OmrVisualState;
  disabled?: boolean;
  onSelect?: () => void;
  statusTag?: string; // e.g., "Correct", "Your answer"
}

export function OmrOptionRow({
  label,
  text,
  state,
  disabled = false,
  onSelect,
  statusTag,
}: OmrOptionRowProps) {
  const isFilled =
    state === "selected" || state === "correct" || state === "wrong";

  const rowClasses = {
    idle: "bg-sheet border-rule hover:border-lapis hover:bg-lapis-tint/40 text-ink",
    selected: "bg-lapis-tint border-lapis border-l-3 text-ink",
    correct: "bg-sabz-tint border-sabz-border border-l-3 border-l-sabz text-ink",
    wrong:
      "bg-sindoor-tint border-sindoor-border border-l-3 border-l-sindoor text-ink",
    muted: "bg-sheet/70 border-rule text-ink-soft opacity-65",
  }[state];

  const bubbleVars: CSSProperties =
    state === "correct"
      ? ({
          "--bubble-fill": "var(--sabz)",
          "--bubble-ring": "var(--sabz)",
          "--bubble-filled-fg": "var(--on-sabz)",
        } as CSSProperties)
      : state === "wrong"
        ? ({
            "--bubble-fill": "var(--sindoor)",
            "--bubble-ring": "var(--sindoor)",
            "--bubble-filled-fg": "var(--on-sindoor)",
          } as CSSProperties)
        : ({
            "--bubble-fill": "var(--lapis)",
            "--bubble-ring":
              state === "selected" ? "var(--lapis)" : "var(--ink-soft)",
            "--bubble-filled-fg": "var(--on-lapis)",
          } as CSSProperties);

  const bubbleChar =
    state === "correct" ? "✓" : state === "wrong" ? "✗" : label;

  const interactive = Boolean(onSelect) && !disabled;

  return (
    <button
      type="button"
      role="radio"
      aria-checked={state === "selected" || state === "wrong"}
      disabled={!interactive}
      onClick={interactive ? onSelect : undefined}
      className={`w-full min-h-option px-3.5 py-3 rounded-sm border text-left flex items-center gap-3.5 transition-colors ${rowClasses} ${
        interactive ? "cursor-pointer" : "cursor-default"
      }`}
    >
      <span
        className="omr-bubble"
        data-filled={isFilled ? "true" : "false"}
        style={bubbleVars}
        aria-hidden="true"
      >
        <span>{bubbleChar}</span>
      </span>

      <span className="flex-1 min-w-0 font-ui text-option leading-snug">
        {text}
      </span>

      {statusTag && (
        <span
          className={`shrink-0 text-caption font-mono font-semibold uppercase px-2 py-0.5 rounded-xs border ${
            state === "correct"
              ? "bg-sabz-tint text-sabz border-sabz-border"
              : state === "wrong"
                ? "bg-sindoor-tint text-sindoor border-sindoor-border"
                : "bg-lapis-tint text-lapis border-lapis-border"
          }`}
        >
          {statusTag}
        </span>
      )}
    </button>
  );
}
