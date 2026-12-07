interface ExaminerStampProps {
  verdict: "correct" | "wrong" | "skipped";
  animated?: boolean;
  newlyMastered?: boolean;
}

export function ExaminerStamp({
  verdict,
  animated = false,
  newlyMastered = false,
}: ExaminerStampProps) {
  const toneClass =
    verdict === "correct"
      ? "text-sabz"
      : verdict === "wrong"
        ? "text-sindoor"
        : "text-ink-muted";

  const label =
    verdict === "correct"
      ? "✓ CORRECT"
      : verdict === "wrong"
        ? "✗ INCORRECT"
        : "SKIPPED";

  return (
    <div className="inline-flex items-center gap-2">
      {newlyMastered && verdict === "correct" && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink text-caption font-mono font-semibold uppercase">
          ★ Mastered 2x
        </span>
      )}
      <span
        className={`examiner-stamp ${toneClass} ${
          animated ? "animate-stamp" : ""
        }`}
      >
        {label}
      </span>
    </div>
  );
}
