"use client";

import { useState } from "react";
import { McqTools } from "./McqTools";

interface MarginNoteProps {
  mcqId?: number;
  sessionId?: string;
  explanationWhy: string;
  explanationExtra?: string;
  sourceLabel?: string;
  initialNote?: string;
  initialBookmarked?: boolean;
  showBookmarkButton?: boolean;
  showTools?: boolean;
  onBookmarkChange?: (bookmarked: boolean) => void;
  onNoteSaved?: (note: string) => void;
  animated?: boolean;
}

export function MarginNote({
  mcqId,
  sessionId,
  explanationWhy,
  explanationExtra = "",
  sourceLabel = "",
  initialNote = "",
  initialBookmarked = false,
  showBookmarkButton = false,
  showTools = true,
  onBookmarkChange,
  onNoteSaved,
  animated = false,
}: MarginNoteProps) {
  const hasLongExtra = explanationExtra.trim().length > 320;
  const [extraExpanded, setExtraExpanded] = useState(!hasLongExtra);
  const [flagReport, setFlagReport] = useState(false);

  const whyClean = explanationWhy.trim();
  const extraClean = explanationExtra.trim();

  return (
    <div
      className={`margin-note px-4 py-3.5 text-ink space-y-2.5 ${
        animated ? "animate-note" : ""
      }`}
    >
      <div>
        <span className="block text-caption font-mono font-semibold uppercase tracking-wider text-turmeric-ink mb-1">
          Why
        </span>
        {whyClean ? (
          <p className="font-read text-read text-ink whitespace-pre-line">
            {whyClean}
          </p>
        ) : showTools && typeof mcqId === "number" ? (
          <p className="font-ui text-ui text-ink-soft">
            No verified explanation added yet —{" "}
            <button
              type="button"
              onClick={() => setFlagReport(true)}
              className="text-lapis underline decoration-dotted cursor-pointer"
            >
              flag to prioritize
            </button>
            .
          </p>
        ) : (
          <p className="font-ui text-ui text-ink-soft">
            No verified explanation added yet.
          </p>
        )}
      </div>

      {extraClean && (
        <div className="pt-2 border-t border-rule/70">
          <span className="block text-caption font-mono font-semibold uppercase tracking-wider text-ink-muted mb-1">
            Extra Info
          </span>
          <p className="font-read text-ui text-ink-soft whitespace-pre-line">
            {extraExpanded ? extraClean : `${extraClean.slice(0, 300)}...`}
          </p>
          {hasLongExtra && (
            <button
              type="button"
              onClick={() => setExtraExpanded((e) => !e)}
              className="mt-1 text-caption font-ui font-medium text-lapis underline decoration-dotted underline-offset-4 cursor-pointer"
            >
              {extraExpanded ? "Show less" : "Read more"}
            </button>
          )}
        </div>
      )}

      {sourceLabel.trim() && (
        <p className="text-caption font-mono text-ink-muted">
          Ref: {sourceLabel.trim()}
        </p>
      )}

      {showTools && typeof mcqId === "number" && (
        <McqTools
          mcqId={mcqId}
          sessionId={sessionId}
          initialNote={initialNote}
          initialBookmarked={initialBookmarked}
          showBookmarkButton={showBookmarkButton}
          onBookmarkChange={onBookmarkChange}
          onNoteSaved={onNoteSaved}
          defaultOpenReport={flagReport}
        />
      )}
    </div>
  );
}
