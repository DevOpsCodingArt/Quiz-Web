"use client";

import { useMemo, useState } from "react";
import type {
  ReviewFilter,
  SessionReviewItem,
  SessionReviewPayload,
} from "@/lib/types/session";
import { OmrOptionRow, type OmrVisualState } from "@/components/quiz/OmrOptionRow";
import { ExaminerStamp } from "@/components/quiz/ExaminerStamp";
import { MarginNote } from "@/components/quiz/MarginNote";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";

interface CheckedPaperReviewProps {
  review: SessionReviewPayload;
  showMarkedTab?: boolean;
  showMarksDelta?: boolean;
}

export function CheckedPaperReview({
  review,
  showMarkedTab = false,
  showMarksDelta = false,
}: CheckedPaperReviewProps) {
  const safeItems = useMemo(
    () => (Array.isArray(review.items) ? review.items : []),
    [review.items]
  );

  const counts = useMemo(() => {
    if (review.filter_counts) return review.filter_counts;
    return {
      all: safeItems.length,
      wrong: safeItems.filter((it) => it.is_correct === false).length,
      skipped: safeItems.filter((it) => it.selected_option === null).length,
      correct: safeItems.filter((it) => it.is_correct === true).length,
      marked: safeItems.filter((it) => it.is_marked).length,
    };
  }, [review.filter_counts, safeItems]);

  const defaultTab: ReviewFilter = counts.wrong > 0 ? "wrong" : "all";
  const [activeTab, setActiveTab] = useState<ReviewFilter>(defaultTab);
  const [urduVisible, setUrduVisible] = useState<Record<number, boolean>>({});

  const tabs: Array<{ key: ReviewFilter; label: string; count: number }> = [
    { key: "wrong", label: "✗ Wrong", count: counts.wrong },
    { key: "skipped", label: "Skipped", count: counts.skipped },
    { key: "correct", label: "✓ Correct", count: counts.correct },
    ...(showMarkedTab
      ? [{ key: "marked" as const, label: "⚑ Marked", count: counts.marked }]
      : []),
    { key: "all", label: "All", count: counts.all },
  ];

  const filteredItems = useMemo(() => {
    return safeItems.filter((item) => {
      if (activeTab === "all") return true;
      if (activeTab === "wrong") return item.is_correct === false;
      if (activeTab === "skipped") return item.selected_option === null;
      if (activeTab === "correct") return item.is_correct === true;
      if (activeTab === "marked") return item.is_marked;
      return true;
    });
  }, [safeItems, activeTab]);

  return (
    <section className="space-y-4">
      {/* Paper Index Filter Tabs */}
      <div
        role="tablist"
        aria-label="Filter checked paper questions"
        className="flex items-center gap-1 overflow-x-auto border-b border-rule"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.key)}
              className={`px-3.5 py-2.5 text-ui font-ui whitespace-nowrap border-t-2 border-x rounded-t-xs transition-colors cursor-pointer -mb-px ${
                active
                  ? "border-t-turmeric border-x-rule bg-sheet text-ink font-semibold"
                  : "border-t-transparent border-x-transparent text-ink-soft hover:text-ink"
              }`}
            >
              {tab.label}{" "}
              <span className="font-mono text-caption text-ink-muted ml-1">
                ({tab.count})
              </span>
            </button>
          );
        })}
      </div>

      {/* Filtered Ruled Sheets */}
      {filteredItems.length === 0 ? (
        <JaaliEmptyState
          title={
            activeTab === "wrong"
              ? "Zero Wrong Answers in This Paper"
              : "No Questions in This Filter"
          }
          description={
            activeTab === "wrong"
              ? "Clean sheet — switch to All or Correct to review your explanations."
              : "Select another index tab above to inspect the rest of the paper."
          }
        />
      ) : (
        <div className="space-y-5">
          {filteredItems.map((item) => (
            <CheckedQuestionCard
              key={item.seq_no}
              item={item}
              sessionId={review.session_id}
              showMarksDelta={showMarksDelta}
              showUrdu={Boolean(urduVisible[item.seq_no])}
              onToggleUrdu={() =>
                setUrduVisible((prev) => ({
                  ...prev,
                  [item.seq_no]: !prev[item.seq_no],
                }))
              }
            />
          ))}
        </div>
      )}
    </section>
  );
}

function CheckedQuestionCard({
  item,
  sessionId,
  showMarksDelta,
  showUrdu,
  onToggleUrdu,
}: {
  item: SessionReviewItem;
  sessionId: string;
  showMarksDelta: boolean;
  showUrdu: boolean;
  onToggleUrdu: () => void;
}) {
  const verdict =
    item.selected_option === null
      ? "skipped"
      : item.is_correct
        ? "correct"
        : "wrong";

  const timeSec = Math.round((item.time_spent_ms || 0) / 1000);
  const deltaNum = Number(item.marks_delta || 0);
  const deltaText =
    deltaNum > 0
      ? `+${deltaNum.toFixed(2)}`
      : deltaNum < 0
        ? deltaNum.toFixed(2)
        : "0.00";

  return (
    <article className="sheet-ruled relative pr-4 sm:pr-6 py-5 space-y-4">
      {/* Margin Q number */}
      <span
        className="absolute left-2.5 top-5 text-caption font-mono font-semibold text-sindoor/70 select-none"
        aria-hidden="true"
      >
        Q{String(item.seq_no).padStart(2, "0")}
      </span>

      {/* Top Metadata + Stamp */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-caption font-mono text-ink-muted">
          <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-ink-soft font-ui">
            {item.subject_name}
          </span>
          {showMarksDelta && (
            <span
              className={`font-semibold ${
                deltaNum > 0
                  ? "text-sabz"
                  : deltaNum < 0
                    ? "text-sindoor"
                    : "text-ink-muted"
              }`}
            >
              {deltaText} marks
            </span>
          )}
          {timeSec > 0 && <span>· {timeSec}s</span>}
          {item.answer_changes > 0 && (
            <span className="px-1.5 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink">
              Changed answer ({item.answer_changes}x)
            </span>
          )}
        </div>

        <ExaminerStamp verdict={verdict} animated={false} />
      </div>

      {/* Stem */}
      <div>
        <p className="font-read text-stem text-ink leading-relaxed">
          {item.question}
        </p>

        {item.question_urdu && (
          <div className="mt-2">
            <button
              type="button"
              onClick={onToggleUrdu}
              className="text-caption font-ui text-lapis underline decoration-dotted cursor-pointer"
            >
              {showUrdu ? "Hide Urdu stem" : "Show Urdu stem"}
            </button>
            {showUrdu && (
              <p
                lang="ur"
                dir="rtl"
                className="font-urdu text-urdu text-ink mt-2 leading-loose"
              >
                {item.question_urdu}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Options */}
      <div className="space-y-2">
        {item.options.map((opt) => {
          const isCorrectKey = opt.key === item.correct_option;
          const isUserPick = opt.key === item.selected_option;

          let state: OmrVisualState = "muted";
          let statusTag: string | undefined;

          if (isCorrectKey) {
            state = "correct";
            statusTag = isUserPick ? "Your answer · Correct" : "Correct";
          } else if (isUserPick) {
            state = "wrong";
            statusTag = "Your answer";
          }

          return (
            <OmrOptionRow
              key={opt.key}
              label={opt.label}
              text={opt.text}
              state={state}
              disabled
              statusTag={statusTag}
            />
          );
        })}
      </div>

      {/* Margin Note */}
      <MarginNote
        mcqId={item.mcq_id}
        sessionId={sessionId}
        explanationWhy={item.explanation_why_md}
        explanationExtra={item.explanation_extra_md}
        sourceLabel={item.source_label}
        initialNote={item.user_note}
        initialBookmarked={item.bookmarked}
        showBookmarkButton
      />
    </article>
  );
}
