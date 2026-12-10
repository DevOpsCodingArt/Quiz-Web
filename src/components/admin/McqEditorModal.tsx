"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { revalidatePublicCatalog } from "@/lib/admin/revalidate";
import type { StaffSubjectRow } from "@/lib/types/admin";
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

interface McqEditorModalProps {
  open: boolean;
  onClose: () => void;
  examId: number;
  subjects: StaffSubjectRow[];
  mcqId: number | null;
  defaultSubjectId?: number | null;
  onSaved: (message: string) => void;
}

function McqEditorForm({
  onClose,
  examId,
  subjects,
  mcqId,
  defaultSubjectId,
  onSaved,
}: Omit<McqEditorModalProps, "open">) {
  const fallbackSubjId = defaultSubjectId ?? subjects[0]?.id ?? 0;

  const [loading, setLoading] = useState(Boolean(mcqId));
  const [subjId, setSubjId] = useState<number>(fallbackSubjId);
  const [question, setQuestion] = useState("");
  const [optionA, setOptionA] = useState("");
  const [optionB, setOptionB] = useState("");
  const [optionC, setOptionC] = useState("");
  const [optionD, setOptionD] = useState("");
  const [correctKey, setCorrectKey] = useState("A");
  const [whyMd, setWhyMd] = useState("");
  const [extraMd, setExtraMd] = useState("");
  const [status, setStatus] = useState<"verified" | "needs_review" | "archived">(
    "verified"
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mcqId) return;
    let cancelled = false;
    const supabase = createSupabaseBrowserClient();

    void (async () => {
      try {
        const { data, error: rpcError } = await supabase.rpc(
          "staff_get_mcq_detail",
          { p_mcq_id: mcqId }
        );
        if (cancelled) return;
        if (rpcError) throw new Error(rpcError.message);
        const m = data?.mcq;
        if (!m) {
          setError("MCQ not found.");
          return;
        }
        setSubjId(m.subject_id ?? fallbackSubjId);
        setQuestion(m.question || "");
        setOptionA(m.option_a || "");
        setOptionB(m.option_b || "");
        setOptionC(m.option_c || "");
        setOptionD(m.option_d || "");
        setCorrectKey(m.correct_option || "A");
        setWhyMd(m.explanation_why_md || "");
        setExtraMd(m.explanation_extra_md || "");
        setStatus(m.status || "verified");
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load MCQ.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mcqId, fallbackSubjId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!subjId) {
      setError("Add at least one subject to this job before adding MCQs.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: saveError } = await supabase.rpc("staff_upsert_mcq", {
        p_payload: {
          id: mcqId,
          exam_id: examId,
          subject_id: subjId,
          question,
          option_a: optionA,
          option_b: optionB,
          option_c: optionC,
          option_d: optionD,
          option_e: "",
          correct_option: correctKey,
          explanation_why_md: whyMd,
          explanation_extra_md: extraMd,
          status,
        },
      });
      if (saveError) throw new Error(saveError.message);
      revalidatePublicCatalog();
      onSaved(mcqId ? `Updated MCQ #${mcqId}.` : "Created new MCQ.");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save MCQ.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <p className="text-caption font-mono text-ink-muted py-6 text-center">
        Loading MCQ #{mcqId}...
      </p>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 max-h-[70vh] overflow-y-auto pr-1"
    >
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-caption text-ink-soft mb-1">
            Subject
          </label>
          <select
            value={subjId}
            onChange={(e) => setSubjId(Number(e.target.value))}
            className="w-full h-9 px-2 rounded-sm border border-rule bg-paper text-caption text-ink"
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-caption text-ink-soft mb-1">
            Status
          </label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            className="w-full h-9 px-2 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
          >
            <option value="verified">verified</option>
            <option value="needs_review">needs_review</option>
            <option value="archived">archived</option>
          </select>
        </div>
      </div>

      <div>
        <label className="block text-caption text-ink-soft mb-1">
          Question Stem
        </label>
        <textarea
          required
          rows={2}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          className="w-full px-2.5 py-2 rounded-sm border border-rule bg-paper text-caption font-read text-ink"
        />
      </div>

      <div className="grid grid-cols-1 gap-2">
        <input
          required
          value={optionA}
          onChange={(e) => setOptionA(e.target.value)}
          placeholder="Option A"
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption text-ink"
        />
        <input
          required
          value={optionB}
          onChange={(e) => setOptionB(e.target.value)}
          placeholder="Option B"
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption text-ink"
        />
        <input
          required
          value={optionC}
          onChange={(e) => setOptionC(e.target.value)}
          placeholder="Option C"
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption text-ink"
        />
        <input
          required
          value={optionD}
          onChange={(e) => setOptionD(e.target.value)}
          placeholder="Option D"
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption text-ink"
        />
      </div>

      <div className="flex items-center gap-2">
        <label className="text-caption text-ink-soft">Correct Option:</label>
        <select
          value={correctKey}
          onChange={(e) => setCorrectKey(e.target.value)}
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper font-mono text-caption text-ink"
        >
          {["A", "B", "C", "D"].map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-caption text-ink-soft mb-1">
          Why Explanation
        </label>
        <textarea
          rows={2}
          value={whyMd}
          onChange={(e) => setWhyMd(e.target.value)}
          className="w-full px-2.5 py-2 rounded-sm border border-rule bg-paper text-caption font-read text-ink"
        />
      </div>

      <div>
        <label className="block text-caption text-ink-soft mb-1">
          Extra Info
        </label>
        <textarea
          rows={2}
          value={extraMd}
          onChange={(e) => setExtraMd(e.target.value)}
          className="w-full px-2.5 py-2 rounded-sm border border-rule bg-paper text-caption font-read text-ink"
        />
      </div>

      {error && <p className="text-caption text-sindoor">{error}</p>}

      <div className="flex justify-end gap-2 pt-2 border-t border-rule">
        <Button variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="lapis" size="sm" disabled={saving}>
          {saving ? "Saving..." : "Save MCQ"}
        </Button>
      </div>
    </form>
  );
}

export function McqEditorModal(props: McqEditorModalProps) {
  return (
    <ConfirmDialog
      open={props.open}
      onClose={props.onClose}
      title={props.mcqId ? `Edit MCQ #${props.mcqId}` : "Add New MCQ"}
      description="For changing an existing answer key with retroactive re-grading, use Fix Key."
      maxWidthClass="max-w-xl"
    >
      {props.open && (
        <McqEditorForm
          key={`${props.mcqId ?? "new"}-${props.defaultSubjectId ?? 0}`}
          onClose={props.onClose}
          examId={props.examId}
          subjects={props.subjects}
          mcqId={props.mcqId}
          defaultSubjectId={props.defaultSubjectId}
          onSaved={props.onSaved}
        />
      )}
    </ConfirmDialog>
  );
}
