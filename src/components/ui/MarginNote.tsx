interface MarginNoteProps {
  why: string;
  extraInfo?: string;
  sourceLabel?: string;
  animated?: boolean;
}

export function MarginNote({
  why,
  extraInfo,
  sourceLabel,
  animated = true,
}: MarginNoteProps) {
  return (
    <div
      className={`margin-note px-4 py-3.5 space-y-3 ${animated ? "animate-note" : ""}`}
    >
      <div>
        <p className="text-caption font-ui font-bold uppercase text-turmeric-ink mb-1">
          Why
        </p>
        <p className="text-read font-read text-ink">{why}</p>
      </div>

      {extraInfo && (
        <div className="pt-2.5 border-t border-rule">
          <p className="text-caption font-ui font-bold uppercase text-ink-soft mb-1">
            Extra Info
          </p>
          <p className="text-read font-read text-ink-soft">{extraInfo}</p>
        </div>
      )}

      {sourceLabel && (
        <p className="pt-1 text-caption font-mono text-ink-muted">
          Ref: {sourceLabel}
        </p>
      )}
    </div>
  );
}
