import type { CSSProperties } from "react";

export type OmrOptionState = "idle" | "selected" | "correct" | "wrong" | "muted";

interface OmrOptionRowProps {
  label: string;
  text: string;
  state: OmrOptionState;
  disabled?: boolean;
  onSelect: () => void;
}

const ROW_STYLES: Record<OmrOptionState, string> = {
  idle: "bg-sheet border-rule hover:bg-lapis-tint hover:border-lapis-border text-ink",
  selected: "bg-lapis-tint border-lapis text-ink",
  correct: "bg-sabz-tint border-sabz-border border-l-3 border-l-sabz text-ink",
  wrong: "bg-sindoor-tint border-sindoor-border border-l-3 border-l-sindoor text-ink",
  muted: "bg-sheet border-rule text-ink-muted opacity-70",
};

function getBubbleVars(state: OmrOptionState): CSSProperties {
  if (state === "correct") {
    return {
      "--bubble-fill": "var(--sabz)",
      "--bubble-ring": "var(--sabz)",
      "--bubble-filled-fg": "var(--on-sabz)",
    } as CSSProperties;
  }
  if (state === "wrong") {
    return {
      "--bubble-fill": "var(--sindoor)",
      "--bubble-ring": "var(--sindoor)",
      "--bubble-filled-fg": "var(--on-sindoor)",
    } as CSSProperties;
  }
  return {};
}

export function OmrOptionRow({
  label,
  text,
  state,
  disabled = false,
  onSelect,
}: OmrOptionRowProps) {
  const isFilled =
    state === "selected" || state === "correct" || state === "wrong";

  const bubbleGlyph =
    state === "correct" ? "✓" : state === "wrong" ? "✗" : label;

  return (
    <button
      type="button"
      role="radio"
      aria-checked={isFilled}
      disabled={disabled}
      onClick={onSelect}
      style={getBubbleVars(state)}
      className={`group w-full min-h-option px-3.5 py-2.5 rounded-sheet border text-left flex items-center gap-3.5 transition-colors cursor-pointer disabled:cursor-default ${ROW_STYLES[state]}`}
    >
      <span
        className="omr-bubble"
        data-filled={isFilled ? "true" : "false"}
        aria-hidden="true"
      >
        <span>{bubbleGlyph}</span>
      </span>

      <span className="flex-1 text-option font-ui font-medium">{text}</span>

      {state === "correct" && (
        <span className="shrink-0 text-caption font-mono font-semibold uppercase text-sabz">
          Correct
        </span>
      )}
      {state === "wrong" && (
        <span className="shrink-0 text-caption font-mono font-semibold uppercase text-sindoor">
          Your answer
        </span>
      )}
    </button>
  );
}
