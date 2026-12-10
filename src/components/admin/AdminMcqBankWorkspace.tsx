"use client";

import { useCallback, useRef, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import type { AdminWhoAmI, StaffExamRow } from "@/lib/types/admin";
import { AdminMcqSubnav } from "@/components/admin/AdminMcqSubnav";
import { FixMcqKeyModal } from "@/components/admin/FixMcqKeyModal";
import { McqEditorModal, type StaffMcqRow } from "@/components/admin/McqEditorModal";
import { Button } from "@/components/ui/Button";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";

export type { StaffMcqRow };

interface AdminMcqBankWorkspaceProps {
  whoami: AdminWhoAmI;
  exams: StaffExamRow[];
  initialExamId: number;
  initialItems: StaffMcqRow[];
  initialTotal: number;
}

const PAGE_SIZE = 30;

export function AdminMcqBankWorkspace({
  whoami,
  exams,
  initialExamId,
  initialItems,
  initialTotal,
}: AdminMcqBankWorkspaceProps) {
  const [examId, setExamId] = useState<number>(initialExamId);
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const [status, setStatus] = useState<string>("");
  const [missingWhy, setMissingWhy] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<StaffMcqRow[]>(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Editor modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);

  const [fixTarget, setFixTarget] = useState<StaffMcqRow | null>(null);
  const requestSeqRef = useRef(0);

  const currentExam = exams.find((e) => e.id === examId) ?? exams[0];

  const loadMcqs = useCallback(
    async (opts: {
      ex: number;
      subj: number | null;
      st: string;
      mw: boolean;
      q: string;
      p: number;
    }) => {
      const reqId = ++requestSeqRef.current;
      if (opts.ex <= 0) {
        setTotal(0);
        setItems([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError(null);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: rpcErr } = await supabase.rpc("staff_list_mcqs", {
          p_exam_id: opts.ex,
          p_subject_id: opts.subj,
          p_status: opts.st || null,
          p_missing_why: opts.mw,
          p_query: opts.q,
          p_limit: PAGE_SIZE,
          p_offset: opts.p * PAGE_SIZE,
        });
        if (reqId !== requestSeqRef.current) return;
        if (rpcErr) {
          setLoadError(formatAppError(rpcErr, "Could not load MCQs."));
          return;
        }
        const payload = (data ?? {}) as { total?: number; items?: StaffMcqRow[] };
        setTotal(payload.total ?? 0);
        setItems(Array.isArray(payload.items) ? payload.items : []);
      } catch (err) {
        if (reqId === requestSeqRef.current) {
          setLoadError(formatAppError(err, "Could not load MCQs."));
        }
      } finally {
        if (reqId === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  function openEditMcq(mcqId: number) {
    setEditId(mcqId);
    setEditorOpen(true);
  }

  function openNewMcq() {
    setEditId(null);
    setEditorOpen(true);
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-5 text-admin">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-display-m text-ink">
            MCQ Bank &amp; Content Moderation
          </h1>
          <p className="text-caption font-mono text-ink-muted">
            {loading ? "Loading..." : `${total} MCQs in selected job`}
          </p>
        </div>
        <Button
          variant="lapis"
          size="sm"
          disabled={exams.length === 0}
          onClick={openNewMcq}
        >
          + Add MCQ
        </Button>
      </div>

      <AdminMcqSubnav />

      {loadError && (
        <div
          role="alert"
          className="rounded-sm border border-sindoor-border bg-sindoor-tint px-4 py-2.5 text-caption font-ui text-sindoor font-medium flex items-center justify-between"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setLoadError(null)}
            className="cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {banner && (
        <div className="rounded-sm border border-sabz-border bg-sabz-tint px-4 py-2.5 text-caption font-ui text-sabz font-medium flex items-center justify-between">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {exams.length === 0 ? (
        <JaaliEmptyState
          title="No Job Tracks Created Yet"
          description="Create your first job track and syllabus subjects in Admin Jobs Studio before adding MCQs."
          action={
            <Button href="/admin/jobs" variant="lapis" size="sm">
              Open Jobs Studio →
            </Button>
          }
        />
      ) : (
        <>
          {/* Filters */}
          <section className="sheet-card p-3.5 flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Job"
          value={examId}
          onChange={(e) => {
            const nextEx = Number(e.target.value);
            setExamId(nextEx);
            setSubjectId(null);
            setPage(0);
            void loadMcqs({
              ex: nextEx,
              subj: null,
              st: status,
              mw: missingWhy,
              q: query.trim(),
              p: 0,
            });
          }}
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui"
        >
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.short_title} ({ex.total_mcqs})
            </option>
          ))}
        </select>

        <select
          aria-label="Subject"
          value={subjectId ?? ""}
          onChange={(e) => {
            const nextSubj = e.target.value ? Number(e.target.value) : null;
            setSubjectId(nextSubj);
            setPage(0);
            void loadMcqs({
              ex: examId,
              subj: nextSubj,
              st: status,
              mw: missingWhy,
              q: query.trim(),
              p: 0,
            });
          }}
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui"
        >
          <option value="">All Subjects</option>
          {(currentExam?.subjects ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.question_count})
            </option>
          ))}
        </select>

        <select
          aria-label="Status"
          value={status}
          onChange={(e) => {
            const nextSt = e.target.value;
            setStatus(nextSt);
            setPage(0);
            void loadMcqs({
              ex: examId,
              subj: subjectId,
              st: nextSt,
              mw: missingWhy,
              q: query.trim(),
              p: 0,
            });
          }}
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui"
        >
          <option value="">All Status</option>
          <option value="verified">Verified</option>
          <option value="needs_review">Needs Review</option>
          <option value="archived">Archived</option>
        </select>

        <label className="inline-flex items-center gap-1.5 text-caption text-ink-soft cursor-pointer px-1">
          <input
            type="checkbox"
            checked={missingWhy}
            onChange={(e) => {
              const nextMw = e.target.checked;
              setMissingWhy(nextMw);
              setPage(0);
              void loadMcqs({
                ex: examId,
                subj: subjectId,
                st: status,
                mw: nextMw,
                q: query.trim(),
                p: 0,
              });
            }}
            className="accent-lapis"
          />
          <span>Missing Why</span>
        </label>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(0);
            void loadMcqs({
              ex: examId,
              subj: subjectId,
              st: status,
              mw: missingWhy,
              q: query.trim(),
              p: 0,
            });
          }}
          className="flex-1 min-w-48 flex gap-1.5"
        >
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search stem..."
            className="flex-1 h-9 px-3 rounded-sm border border-rule bg-paper text-caption"
          />
          <Button type="submit" variant="outline" size="sm">
            Search
          </Button>
        </form>
      </section>

      {/* MCQ Table */}
      <div className="sheet-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
              <th className="py-2.5 px-3">ID</th>
              <th className="py-2.5 px-3">Subject</th>
              <th className="py-2.5 px-3">Stem</th>
              <th className="py-2.5 px-3">Key</th>
              <th className="py-2.5 px-3">Why</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {items.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="py-8 px-4 text-center text-caption text-ink-muted"
                >
                  No MCQs found for the current filters.
                </td>
              </tr>
            ) : (
              items.map((m) => (
              <tr key={m.mcq_id} className="hover:bg-paper-hover">
                <td className="py-2.5 px-3 font-mono text-caption text-ink-muted">
                  #{m.mcq_id}
                </td>
                <td className="py-2.5 px-3 text-caption whitespace-nowrap">
                  {m.subject_name}
                </td>
                <td className="py-2.5 px-3 max-w-md truncate font-read text-ink">
                  {m.question}
                </td>
                <td className="py-2.5 px-3 font-mono font-semibold text-lapis">
                  {m.correct_option}
                </td>
                <td className="py-2.5 px-3 font-mono text-caption">
                  {m.has_why ? (
                    <span className="text-sabz">✓</span>
                  ) : (
                    <span className="text-sindoor">Missing</span>
                  )}
                </td>
                <td className="py-2.5 px-3 font-mono text-caption uppercase">
                  {m.status}
                </td>
                <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-2">
                  <button
                    type="button"
                    onClick={() => openEditMcq(m.mcq_id)}
                    className="text-caption font-semibold text-lapis hover:underline cursor-pointer"
                  >
                    Edit
                  </button>
                  {whoami.is_superadmin && (
                    <button
                      type="button"
                      onClick={() => setFixTarget(m)}
                      className="text-caption font-semibold text-turmeric-ink hover:underline cursor-pointer"
                    >
                      Fix Key
                    </button>
                  )}
                </td>
              </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0 || loading}
            onClick={() => {
              const next = Math.max(0, page - 1);
              setPage(next);
              void loadMcqs({
                ex: examId,
                subj: subjectId,
                st: status,
                mw: missingWhy,
                q: query.trim(),
                p: next,
              });
            }}
          >
            ← Prev
          </Button>
          <span className="text-caption font-mono text-ink-muted">
            Page {page + 1} / {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page + 1 >= totalPages || loading}
            onClick={() => {
              const next = page + 1;
              setPage(next);
              void loadMcqs({
                ex: examId,
                subj: subjectId,
                st: status,
                mw: missingWhy,
                q: query.trim(),
                p: next,
              });
            }}
          >
            Next →
          </Button>
        </div>
      )}
        </>
      )}

      {/* Create / Edit MCQ Modal */}
      <McqEditorModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        examId={examId}
        subjects={currentExam?.subjects ?? []}
        mcqId={editId}
        defaultSubjectId={subjectId}
        onSaved={(msg) => {
          setBanner(msg);
          void loadMcqs({
            ex: examId,
            subj: subjectId,
            st: status,
            mw: missingWhy,
            q: query.trim(),
            p: page,
          });
        }}
      />

      {/* Retroactive Key Fix Modal */}
      <FixMcqKeyModal
        mcq={fixTarget}
        onClose={() => setFixTarget(null)}
        onFixed={(res) => {
          setBanner(
            `Answer key fixed to ${res.new_correct_option} — re-graded ${res.regraded_users} candidate(s) & ${res.regraded_attempts} attempt(s).`
          );
          void loadMcqs({
            ex: examId,
            subj: subjectId,
            st: status,
            mw: missingWhy,
            q: query.trim(),
            p: page,
          });
        }}
      />
    </div>
  );
}
