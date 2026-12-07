"use client";

import { useCallback, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { AdminWhoAmI, StaffExamRow } from "@/lib/types/admin";
import { AdminMcqSubnav } from "@/components/admin/AdminMcqSubnav";
import { FixMcqKeyModal } from "@/components/admin/FixMcqKeyModal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";

export interface StaffMcqRow {
  mcq_id: number;
  exam_id: number;
  subject_id: number;
  subject_name: string;
  subject_seq: number;
  question: string;
  correct_option: string;
  correct_answer: string;
  has_why: boolean;
  has_extra: boolean;
  is_public_sample: boolean;
  is_canary: boolean;
  status: "verified" | "needs_review" | "archived";
  updated_at: string;
}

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

  // Editor modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [editSubjId, setEditSubjId] = useState<number>(
    exams.find((e) => e.id === initialExamId)?.subjects[0]?.id ?? 1
  );
  const [editQ, setEditQ] = useState("");
  const [editA, setEditA] = useState("");
  const [editB, setEditB] = useState("");
  const [editC, setEditC] = useState("");
  const [editD, setEditD] = useState("");
  const [editKey, setEditKey] = useState("A");
  const [editWhy, setEditWhy] = useState("");
  const [editExtra, setEditExtra] = useState("");
  const [editStatus, setEditStatus] = useState<"verified" | "needs_review" | "archived">("verified");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [fixTarget, setFixTarget] = useState<StaffMcqRow | null>(null);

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
      setLoading(true);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data } = await supabase.rpc("staff_list_mcqs", {
          p_exam_id: opts.ex,
          p_subject_id: opts.subj,
          p_status: opts.st || null,
          p_missing_why: opts.mw,
          p_query: opts.q,
          p_limit: PAGE_SIZE,
          p_offset: opts.p * PAGE_SIZE,
        });
        const payload = (data ?? {}) as { total?: number; items?: StaffMcqRow[] };
        setTotal(payload.total ?? 0);
        setItems(Array.isArray(payload.items) ? payload.items : []);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  async function openEditMcq(mcqId: number) {
    setEditError(null);
    const supabase = createSupabaseBrowserClient();
    const { data } = await supabase.rpc("staff_get_mcq_detail", {
      p_mcq_id: mcqId,
    });
    const m = data?.mcq;
    if (!m) return;
    setEditId(m.id);
    setEditSubjId(m.subject_id);
    setEditQ(m.question || "");
    setEditA(m.option_a || "");
    setEditB(m.option_b || "");
    setEditC(m.option_c || "");
    setEditD(m.option_d || "");
    setEditKey(m.correct_option || "A");
    setEditWhy(m.explanation_why_md || "");
    setEditExtra(m.explanation_extra_md || "");
    setEditStatus(m.status || "verified");
    setEditorOpen(true);
  }

  function openNewMcq() {
    setEditId(null);
    setEditSubjId(currentExam?.subjects[0]?.id ?? 1);
    setEditQ("");
    setEditA("");
    setEditB("");
    setEditC("");
    setEditD("");
    setEditKey("A");
    setEditWhy("");
    setEditExtra("");
    setEditStatus("verified");
    setEditError(null);
    setEditorOpen(true);
  }

  async function handleSaveMcq(e: React.FormEvent) {
    e.preventDefault();
    setEditSaving(true);
    setEditError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("staff_upsert_mcq", {
        p_payload: {
          id: editId,
          exam_id: examId,
          subject_id: editSubjId,
          question: editQ,
          option_a: editA,
          option_b: editB,
          option_c: editC,
          option_d: editD,
          option_e: "",
          correct_option: editKey,
          explanation_why_md: editWhy,
          explanation_extra_md: editExtra,
          status: editStatus,
        },
      });
      if (error) throw new Error(error.message);
      setEditorOpen(false);
      setBanner(editId ? `Updated MCQ #${editId}.` : "Created new MCQ.");
      await loadMcqs({
        ex: examId,
        subj: subjectId,
        st: status,
        mw: missingWhy,
        q: query.trim(),
        p: page,
      });
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Could not save MCQ.");
    } finally {
      setEditSaving(false);
    }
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
        <Button variant="lapis" size="sm" onClick={openNewMcq}>
          + Add MCQ
        </Button>
      </div>

      <AdminMcqSubnav />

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
            {items.map((m) => (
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
                    onClick={() => void openEditMcq(m.mcq_id)}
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
            ))}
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

      {/* Create / Edit MCQ Modal */}
      <ConfirmDialog
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editId ? `Edit MCQ #${editId}` : "Add New MCQ"}
        description="For changing an existing answer key with retroactive re-grading, use Fix Key."
      >
        <form onSubmit={handleSaveMcq} className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-caption text-ink-soft mb-1">Subject</label>
              <select
                value={editSubjId}
                onChange={(e) => setEditSubjId(Number(e.target.value))}
                className="w-full h-9 px-2 rounded-sm border border-rule bg-paper text-caption"
              >
                {(currentExam?.subjects ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">Status</label>
              <select
                value={editStatus}
                onChange={(e) =>
                  setEditStatus(e.target.value as typeof editStatus)
                }
                className="w-full h-9 px-2 rounded-sm border border-rule bg-paper text-caption font-mono"
              >
                <option value="verified">verified</option>
                <option value="needs_review">needs_review</option>
                <option value="archived">archived</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-caption text-ink-soft mb-1">Question Stem</label>
            <textarea
              required
              rows={2}
              value={editQ}
              onChange={(e) => setEditQ(e.target.value)}
              className="w-full px-2.5 py-2 rounded-sm border border-rule bg-paper text-caption font-read"
            />
          </div>

          <div className="grid grid-cols-1 gap-2">
            <input required value={editA} onChange={(e) => setEditA(e.target.value)} placeholder="Option A" className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption" />
            <input required value={editB} onChange={(e) => setEditB(e.target.value)} placeholder="Option B" className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption" />
            <input required value={editC} onChange={(e) => setEditC(e.target.value)} placeholder="Option C" className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption" />
            <input required value={editD} onChange={(e) => setEditD(e.target.value)} placeholder="Option D" className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption" />
          </div>

          <div className="flex items-center gap-2">
            <label className="text-caption text-ink-soft">Correct Option:</label>
            <select
              value={editKey}
              onChange={(e) => setEditKey(e.target.value)}
              className="h-9 px-2.5 rounded-sm border border-rule bg-paper font-mono text-caption"
            >
              {["A", "B", "C", "D"].map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-caption text-ink-soft mb-1">Why Explanation</label>
            <textarea
              rows={2}
              value={editWhy}
              onChange={(e) => setEditWhy(e.target.value)}
              className="w-full px-2.5 py-2 rounded-sm border border-rule bg-paper text-caption font-read"
            />
          </div>

          <div>
            <label className="block text-caption text-ink-soft mb-1">Extra Info</label>
            <textarea
              rows={2}
              value={editExtra}
              onChange={(e) => setEditExtra(e.target.value)}
              className="w-full px-2.5 py-2 rounded-sm border border-rule bg-paper text-caption font-read"
            />
          </div>

          {editError && <p className="text-caption text-sindoor">{editError}</p>}

          <div className="flex justify-end gap-2 pt-2 border-t border-rule">
            <Button variant="outline" size="sm" onClick={() => setEditorOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="lapis" size="sm" disabled={editSaving}>
              {editSaving ? "Saving..." : "Save MCQ"}
            </Button>
          </div>
        </form>
      </ConfirmDialog>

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
