import type { ReactNode } from "react";

interface JaaliEmptyStateProps {
  title: string;
  description: string;
  action?: ReactNode;
}

export function JaaliEmptyState({
  title,
  description,
  action,
}: JaaliEmptyStateProps) {
  return (
    <div className="sheet-card px-6 py-10 flex flex-col items-center text-center gap-4 max-w-lg mx-auto">
      {/* Minimalist Jaali Arch Lattice Mark */}
      <svg
        width="56"
        height="56"
        viewBox="0 0 56 56"
        fill="none"
        aria-hidden="true"
        className="text-firoza/70"
      >
        <path
          d="M10 48V24C10 14 28 6 28 6C28 6 46 14 46 24V48H10Z"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M17 48V26C17 19.5 28 13 28 13C28 13 39 19.5 39 26V48"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        <rect
          x="23.5"
          y="25.5"
          width="9"
          height="9"
          transform="rotate(45 28 30)"
          stroke="currentColor"
          strokeWidth="1.25"
        />
      </svg>

      <div className="space-y-1.5">
        <h2 className="font-display text-display-m text-ink">{title}</h2>
        <p className="text-ui font-read text-ink-soft max-w-md">{description}</p>
      </div>

      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
