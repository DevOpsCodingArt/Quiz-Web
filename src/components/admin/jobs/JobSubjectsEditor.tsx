"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { StaffSubjectRow } from "@/lib/types/admin";
import { Button } from "@/components/ui/Button";

interface JobSubjectsEditorProps {
  examId: number;
  subjects: StaffSubjectRow[];
  onRefresh: () => void;
  onOpenMcqsForSubject: (subjectId: number) => void;
}

function slugifySubject(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function JobSubjectsEditor({
  examId,
  subjects,
  onRefresh,
  onOpenMcqsForSubject,
}: JobSubjectsEditorProps) {
  const [editId, setEditId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugManual, setSlugManual] = useState(false);
  const [weightPct, setWeightPct] = useState(20);
  const [mockAlloc, setMockAlloc] = useState(20);
  const [displayOrder, setDisplayOrder] = useState(subjects.length + 1);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeSubjects = subjects.filter((s) => s.is_active);
  const totalWeight = activeSubjects.reduce((acc, s) => acc + Number(s.weight_pct || 0), 0);
  const totalAlloc = activeSubjects.reduce((acc, s) => acc + Number(s.mock_allocation || 0), 0);
  const totalMcqs = subjects.reduce((acc, s) => acc + Number(s.question_count || 0), 0);

  function startNew() {
    setEditId(null);
    setName("");
    setSlug("");
    setSlugManual(false);
    setWeightPct(20);
    setMockAlloc(20);
    setDisplayOrder(subjects.length + 1);
    setIsActive(true);
    setError(null);
  }

  function startEdit(s: StaffSubjectRow) {
    setEditId(s.id);
    setName(s.name);
    setSlug(s.slug);
    setSlugManual(true);
    setWeightPct(s.weight_pct);
    setMockAlloc(s.mock_allocation);
    setDisplayOrder(s.display_order);
    setIsActive(s.is_active);
    setError(null);
    setNotice(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanSlug = (slug.trim() || slugifySubject(cleanName)).toLowerCase();
    if (!cleanName || !cleanSlug) {
      setError("Subject name and slug are required.");
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("admin_upsert_subject", {
        p_payload: {
          ...(editId ? { id: editId } : {}),
          exam_id: examId,
          name: cleanName,
          slug: cleanSlug,
          syllabus_weight_label: `${weightPct}%`,
          weight_pct: weightPct,
          mock_allocation: mockAlloc,
          display_order: displayOrder,
          is_active: isActive,
        },
      });
      if (rpcErr) throw new Error(rpcErr.message);

      setNotice(editId ? `Updated subject "${cleanName}".` : `Added subject "${cleanName}".`);
      startNew();
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save subject.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(s: StaffSubjectRow) {
    setError(null);
    const supabase = createSupabaseBrowserClient();
    const { error: rpcErr } = await supabase.rpc("admin_upsert_subject", {
      p_payload: {
        id: s.id,
        exam_id: examId,
        is_active: !s.is_active,
      },
    });
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    onRefresh();
  }

  return (
    <div className="space-y-4">
      <div className="sheet-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-caption font-mono">
          <span
            className={`px-2 py-0.5 rounded-sm border font-semibold ${
              Math.round(totalWeight) === 100
                ? "bg-sabz-tint border-sabz-border text-sabz"
                : "bg-turmeric-tint border-turmeric-border text-turmeric-ink"
            }`}
          >
            Active Weight: {totalWeight}% {Math.round(totalWeight) === 100 ? "✓" : "(target 100%)"}
          </span>
          <span className="text-ink-soft">
            Mock Allocation Sum: <strong className="text-ink">{totalAlloc}</strong> Qs
          </span>
          <span className="text-ink-soft">
            Verified Bank: <strong className="text-ink">{totalMcqs}</strong> MCQs
          </span>
        </div>
        {editId && (
          <Button type="button" variant="outline" size="sm" onClick={startNew}>
            + Switch to New Subject
          </Button>
        )}
      </div>

      {notice && (
        <div className="rounded-sm border border-sabz-border bg-sabz-tint px-4 py-2 text-caption font-ui text-sabz font-medium">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-sm border border-sindoor-border bg-sindoor-tint px-4 py-2 text-caption font-ui text-sindoor font-medium">
          {error}
        </div>
      )}

      <div className="sheet-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
              <th className="py-2.5 px-4">Ord</th>
              <th className="py-2.5 px-4">Subject</th>
              <th className="py-2.5 px-3 text-right">Weight</th>
              <th className="py-2.5 px-3 text-right">Mock Alloc</th>
              <th className="py-2.5 px-3 text-right">Bank MCQs</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {subjects.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-6 px-4 text-center text-caption text-ink-muted">
                  No subjects yet. Add your first subject below before adding MCQs.
                </td>
              </tr>
            ) : (
              subjects.map((s) => (
                <tr key={s.id} className="hover:bg-paper-hover">
                  <td className="py-2.5 px-4 font-mono text-caption text-ink-muted">
                    {s.display_order}
                  </td>
                  <td className="py-2.5 px-4 font-medium text-ink">
                    {s.name}{" "}
                    <span className="text-caption font-mono text-ink-muted">
                      ({s.slug})
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">{s.weight_pct}%</td>
                  <td className="py-2.5 px-3 text-right font-mono">{s.mock_allocation}</td>
                  <td className="py-2.5 px-3 text-right font-mono">{s.question_count}</td>
                  <td className="py-2.5 px-3 text-caption font-mono uppercase">
                    <span className={s.is_active ? "text-sabz" : "text-ink-muted"}>
                      {s.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-3">
                    <button
                      type="button"
                      onClick={() => onOpenMcqsForSubject(s.id)}
                      className="text-caption font-semibold text-lapis hover:underline cursor-pointer"
                    >
                      MCQs →
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(s)}
                      className="text-caption font-semibold text-turmeric-ink hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleActive(s)}
                      className="text-caption font-semibold text-ink-soft hover:text-ink cursor-pointer"
                    >
                      {s.is_active ? "Deactivate" : "Activate"}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <form onSubmit={handleSubmit} className="sheet-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-ui font-semibold text-ink">
            {editId ? `Edit Subject #${editId}` : "Add Subject"}
          </h3>
          {editId && (
            <button
              type="button"
              onClick={startNew}
              className="text-caption font-ui text-ink-muted hover:text-ink cursor-pointer"
            >
              Cancel edit
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-44">
            <label className="block text-caption text-ink-soft mb-1">
              Subject Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => {
                const v = e.target.value;
                setName(v);
                if (!slugManual) setSlug(slugifySubject(v));
              }}
              placeholder="e.g. Pakistan Studies"
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
            />
          </div>
          <div className="w-40">
            <label className="block text-caption text-ink-soft mb-1">Slug</label>
            <input
              type="text"
              required
              value={slug}
              onChange={(e) => {
                setSlugManual(true);
                setSlug(e.target.value);
              }}
              placeholder="pakistan-studies"
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono text-caption text-ink"
            />
          </div>
          <div className="w-24">
            <label className="block text-caption text-ink-soft mb-1">Weight %</label>
            <input
              type="number"
              min={0}
              max={100}
              value={weightPct}
              onChange={(e) => setWeightPct(Number(e.target.value) || 0)}
              className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper font-mono text-ink"
            />
          </div>
          <div className="w-24">
            <label className="block text-caption text-ink-soft mb-1">Mock Qs</label>
            <input
              type="number"
              min={0}
              max={300}
              value={mockAlloc}
              onChange={(e) => setMockAlloc(Number(e.target.value) || 0)}
              className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper font-mono text-ink"
            />
          </div>
          <div className="w-20">
            <label className="block text-caption text-ink-soft mb-1">Order</label>
            <input
              type="number"
              min={1}
              value={displayOrder}
              onChange={(e) => setDisplayOrder(Number(e.target.value) || 1)}
              className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper font-mono text-ink"
            />
          </div>
          {editId && (
            <label className="inline-flex items-center gap-1.5 h-9 text-caption text-ink-soft cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="accent-lapis"
              />
              <span>Active</span>
            </label>
          )}
          <Button type="submit" variant="lapis" size="sm" disabled={saving}>
            {saving ? "Saving..." : editId ? "Save Subject" : "+ Add Subject"}
          </Button>
        </div>
      </form>
    </div>
  );
}
