interface ExaminerStampProps {
  variant: "correct" | "wrong";
  animated?: boolean;
  className?: string;
}

export function ExaminerStamp({
  variant,
  animated = true,
  className = "",
}: ExaminerStampProps) {
  const isCorrect = variant === "correct";
  const toneClass = isCorrect
    ? "text-sabz bg-sabz-tint"
    : "text-sindoor bg-sindoor-tint";

  return (
    <span
      aria-hidden="true"
      className={`examiner-stamp ${toneClass} ${animated ? "animate-stamp" : ""} ${className}`}
    >
      <span className="inline-flex items-center gap-1.5">
        <span>{isCorrect ? "✓" : "✗"}</span>
        <span>{isCorrect ? "Correct" : "Incorrect"}</span>
      </span>
    </span>
  );
}
