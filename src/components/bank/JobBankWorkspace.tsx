"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import type { JobProgressPayload } from "@/lib/types/candidate";
import type { SessionOption } from "@/lib/types/session";
import { OmrOptionRow } from "@/components/quiz/OmrOptionRow";
import { MarginNote } from "@/components/quiz/MarginNote";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";
import { Button } from "@/components/ui/Button";
import { ACCENT_BADGE } from "@/components/jobs/accentStyles";

export type BankStateFilter =
  | "all"
  | "wrong"
  | "bookmarked"
  | "mastered"
  | "unseen";

export interface BankItem {
  mcq_id: number;
  subject_id: number;
  subject_name: string;
  subject_seq: number;
  question: string;
  question_urdu: string;
  options: SessionOption[];
  correct_option: string | null;
  explanation_why_md: string | null;
  explanation_extra_md: string | null;
  state: "unseen" | "wrong" | "recovering" | "correct1" | "mastered";
  bookmarked: boolean;
  user_note: string;
}

export interface InitialBankPayload {
  locked: boolean;
  total: number;
  items: BankItem[];
}

interface JobBankWorkspaceProps {
  progress: JobProgressPayload;
  initial: InitialBankPayload;
  initialStateFilter: BankStateFilter;
}

const STATE_PILLS: Array<{ key: BankStateFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "wrong", label: "Wrong Pool" },
  { key: "bookmarked", label: "Bookmarked" },
  { key: "mastered", label: "Mastered" },
  { key: "unseen", label: "Unseen" },
];

const PAGE_SIZE = 20;

export function JobBankWorkspace({
  progress,
  initial,
  initialStateFilter,
}: JobBankWorkspaceProps) {
  const { job, subjects } = progress;
  const base = `/jobs/${job.slug}`;

  const [locked, setLocked] = useState(initial.locked);
  const [items, setItems] = useState<BankItem[]>(initial.items);
  const [total, setTotal] = useState(initial.total);
  const [stateFilter, setStateFilter] =
    useState<BankStateFilter>(initialStateFilter);
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const [queryInput, setQueryInput] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedNotes, setExpandedNotes] = useState<Record<number, boolean>>(
    {}
  );
  const requestSeqRef = useRef(0);

  const fetchBank = useCallback(
    async (
      nextState: BankStateFilter,
      nextSubject: number | null,
      nextQuery: string,
      nextPage: number
    ) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: rpcErr } = await supabase.rpc(
          "search_job_bank_paginated",
          {
            p_exam_id: job.exam_id,
            p_subject_id: nextSubject,
            p_state_filter: nextState,
            p_query: nextQuery,
            p_limit: PAGE_SIZE,
            p_offset: nextPage * PAGE_SIZE,
          }
        );

        if (seq !== requestSeqRef.current) return;

        if (rpcErr) {
          if (rpcErr.message?.includes("bank_locked_during_active_mock")) {
            setLocked(true);
            return;
          }
          throw new Error(rpcErr.message);
        }

        setLocked(false);
        const payload = data as { total?: number; items?: BankItem[] };
        setTotal(payload.total ?? 0);
        setItems(Array.isArray(payload.items) ? payload.items : []);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setError(formatAppError(err, "Could not load Question Bank."));
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [job.exam_id]
  );

  // Debounce search text changes via timer callback
  useEffect(() => {
    const trimmed = queryInput.trim();
    if (trimmed === "" && stateFilter === initialStateFilter && subjectId === null && page === 0) {
      return;
    }
    const t = window.setTimeout(() => {
      void fetchBank(stateFilter, subjectId, trimmed, 0);
    }, 250);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryInput]);

  if (locked) {
    return (
      <div className="max-w-narrow space-y-6">
        <JaaliEmptyState
          title="Question Bank Locked During Active Mock"
          description={`To keep exam conditions fair, the ${job.short_title} Question Bank stays locked while your Mock Test clock is running. Submit or finish your active mock first.`}
          action={
            <Link
              href={`${base}/mock`}
              className="btn-turmeric inline-flex items-center min-h-11 px-5 text-ui font-ui font-semibold"
            >
              Return to Mock Hall →
            </Link>
          }
        />
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase ${ACCENT_BADGE[job.theme_accent]}`}
            >
              {job.agency_short}
            </span>
            <span className="text-caption font-mono uppercase text-ink-muted">
              Reference Lookup · Retrieval-First
            </span>
          </div>
          <h1 className="font-display text-display-m text-ink">
            Question Bank &amp; Notes
          </h1>
          <p className="text-ui font-read text-ink-soft">
            Review your bookmarked items, personal study notes, and past
            explanations. Unseen answer keys stay hidden until attempted in
            Prepare Mode.
          </p>
        </div>

        <Link
          href={`${base}/prepare`}
          className="btn-lapis inline-flex items-center justify-center min-h-10 px-4 text-ui font-ui font-semibold whitespace-nowrap self-start sm:self-auto"
        >
          Open Prepare Mode →
        </Link>
      </div>

      {/* Filter Bar */}
      <section className="sheet-card p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="search"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder={`Search ${job.short_title} MCQs...`}
            aria-label="Search questions"
            className="flex-1 h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink placeholder:text-ink-muted"
          />

          <select
            aria-label="Filter by subject"
            value={subjectId ?? ""}
            onChange={(e) => {
              const val = e.target.value;
              const nextSubj = val ? Number(val) : null;
              setSubjectId(nextSubj);
              setPage(0);
              void fetchBank(stateFilter, nextSubj, queryInput.trim(), 0);
            }}
            className="h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink sm:w-64"
          >
            <option value="">All {subjects.length} Subjects</option>
            {subjects.map((s) => (
              <option key={s.subject_id} value={s.subject_id}>
                {s.name} ({s.total_mcqs})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {STATE_PILLS.map((pill) => {
              const active = stateFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => {
                    setStateFilter(pill.key);
                    setPage(0);
                    void fetchBank(pill.key, subjectId, queryInput.trim(), 0);
                  }}
                  className={`px-3 py-1 rounded-xs border text-caption font-ui font-semibold cursor-pointer transition-colors ${
                    active
                      ? "border-lapis bg-lapis text-on-lapis"
                      : "border-rule bg-sunk text-ink-soft hover:text-ink"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <span className="text-caption font-mono text-ink-muted">
            {loading ? "Loading..." : `${total} MCQ${total === 1 ? "" : "s"}`}
          </span>
        </div>
      </section>

      {error && (
        <p
          role="alert"
          className="text-caption font-ui text-sindoor bg-sindoor-tint border border-sindoor-border rounded-sm px-4 py-3"
        >
          {error}
        </p>
      )}

      {/* Results List */}
      {items.length === 0 ? (
        <JaaliEmptyState
          title="No Matching MCQs"
          description="Try clearing your search text or choosing a different mastery state filter."
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setQueryInput("");
                setStateFilter("all");
                setSubjectId(null);
                setPage(0);
                void fetchBank("all", null, "", 0);
              }}
            >
              Reset Filters
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const isUnseen = item.state === "unseen" || !item.correct_option;
            const noteVisible = Boolean(expandedNotes[item.mcq_id]);

            const badgeClass =
              item.state === "mastered"
                ? "border-sabz-border bg-sabz-tint text-sabz"
                : item.state === "wrong" || item.state === "recovering"
                  ? "border-sindoor-border bg-sindoor-tint text-sindoor"
                  : item.state === "correct1"
                    ? "border-firoza-border bg-firoza-tint text-firoza-ink"
                    : "border-rule bg-sunk text-ink-muted";

            const badgeLabel =
              item.state === "mastered"
                ? "Mastered"
                : item.state === "wrong" || item.state === "recovering"
                  ? "Wrong Pool"
                  : item.state === "correct1"
                    ? "Correct 1x"
                    : "Unseen";

            return (
              <article
                key={item.mcq_id}
                className="sheet-card p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-caption font-mono">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-ink-soft font-ui">
                      {item.subject_name}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-xs border uppercase font-semibold ${badgeClass}`}
                    >
                      {badgeLabel}
                    </span>
                    {item.bookmarked && (
                      <span className="text-turmeric-ink font-semibold">
                        ★ Saved
                      </span>
                    )}
                  </div>
                  <span className="text-ink-muted">#{item.mcq_id}</span>
                </div>

                <p className="font-read text-stem text-ink leading-relaxed">
                  {item.question}
                </p>

                <div className="space-y-2">
                  {item.options.map((opt) => {
                    const isCorrect =
                      !isUnseen && opt.key === item.correct_option;
                    return (
                      <OmrOptionRow
                        key={opt.key}
                        label={opt.label}
                        text={opt.text}
                        state={isCorrect ? "correct" : "idle"}
                        disabled
                        statusTag={isCorrect ? "Correct" : undefined}
                      />
                    );
                  })}
                </div>

                {isUnseen ? (
                  <div className="rounded-sm border border-dashed border-rule-strong bg-sunk px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-caption font-ui text-ink-soft">
                    <span>
                      Answer key &amp; explanation unlock automatically after
                      you attempt this question.
                    </span>
                    <Link
                      href={`${base}/prepare?subject=${item.subject_id}&pool=unseen&count=10`}
                      className="font-semibold text-lapis hover:underline whitespace-nowrap"
                    >
                      Drill {item.subject_name} in Prepare →
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedNotes((prev) => ({
                          ...prev,
                          [item.mcq_id]: !prev[item.mcq_id],
                        }))
                      }
                      className="text-caption font-ui font-semibold text-lapis hover:underline cursor-pointer"
                    >
                      {noteVisible
                        ? "Hide explanation & tools ▴"
                        : "Show explanation, personal note & report ▾"}
                    </button>

                    {noteVisible && (
                      <MarginNote
                        mcqId={item.mcq_id}
                        explanationWhy={item.explanation_why_md ?? ""}
                        explanationExtra={item.explanation_extra_md ?? ""}
                        initialNote={item.user_note}
                        initialBookmarked={item.bookmarked}
                        showBookmarkButton
                        onBookmarkChange={(val) =>
                          setItems((prev) =>
                            prev.map((it) =>
                              it.mcq_id === item.mcq_id
                                ? { ...it, bookmarked: val }
                                : it
                            )
                          )
                        }
                        onNoteSaved={(note) =>
                          setItems((prev) =>
                            prev.map((it) =>
                              it.mcq_id === item.mcq_id
                                ? { ...it, user_note: note }
                                : it
                            )
                          )
                        }
                      />
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between gap-3 pt-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0 || loading}
            onClick={() => {
              const next = Math.max(0, page - 1);
              setPage(next);
              void fetchBank(stateFilter, subjectId, queryInput.trim(), next);
            }}
          >
            ← Previous
          </Button>
          <span className="text-caption font-mono text-ink-muted">
            Page {page + 1} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page + 1 >= totalPages || loading}
            onClick={() => {
              const next = page + 1;
              setPage(next);
              void fetchBank(stateFilter, subjectId, queryInput.trim(), next);
            }}
          >
            Next →
          </Button>
        </div>
      )}
    </div>
  );
}
