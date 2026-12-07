"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { StaffAgencyRow, StaffExamRow } from "@/lib/types/admin";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";

interface AdminJobsWorkspaceProps {
  agencies: StaffAgencyRow[];
  exams: StaffExamRow[];
}

export function AdminJobsWorkspace({
  agencies,
  exams,
}: AdminJobsWorkspaceProps) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [agencyId, setAgencyId] = useState<number>(agencies[0]?.id ?? 1);
  const [title, setTitle] = useState("");
  const [shortTitle, setShortTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [rollPrefix, setRollPrefix] = useState("JOB");
  const [bpsScale, setBpsScale] = useState("BS-16");
  const [mockQ, setMockQ] = useState(100);
  const [mockMin, setMockMin] = useState(90);
  const [negPenalty, setNegPenalty] = useState(0.25);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreateExam(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !slug.trim()) {
      setError("Title and slug are required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("admin_upsert_exam", {
        p_payload: {
          agency_id: agencyId,
          title: title.trim(),
          short_title: shortTitle.trim() || title.trim(),
          slug: slug.trim().toLowerCase(),
          roll_prefix: rollPrefix.trim().toUpperCase() || "JOB",
          bps_scale: bpsScale.trim(),
          mock_total_questions: mockQ,
          mock_duration_minutes: mockMin,
          negative_marking_penalty: negPenalty,
          is_published: false,
        },
      });
      if (rpcErr) throw new Error(rpcErr.message);
      setCreateOpen(false);
      setTitle("");
      setShortTitle("");
      setSlug("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create job.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 text-admin">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-display-m text-ink">
            Jobs &amp; Syllabus CMS
          </h1>
          <p className="text-caption font-mono text-ink-muted">
            {exams.length} job tracks ({agencies.length} agencies)
          </p>
        </div>
        <Button variant="lapis" size="sm" onClick={() => setCreateOpen(true)}>
          + New Job Track
        </Button>
      </div>

      <div className="sheet-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
              <th className="py-2.5 px-4">Job Track</th>
              <th className="py-2.5 px-3">Agency</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3 text-right">Subjects</th>
              <th className="py-2.5 px-3 text-right">MCQs</th>
              <th className="py-2.5 px-3 text-right">Mock Pattern</th>
              <th className="py-2.5 px-4 text-right">Manage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule font-ui">
            {exams.map((ex) => (
              <tr key={ex.id} className="hover:bg-paper-hover">
                <td className="py-2.5 px-4">
                  <span className="font-semibold text-ink">{ex.title}</span>
                  <span className="block text-caption font-mono text-ink-muted">
                    /{ex.slug} · {ex.roll_prefix} · {ex.bps_scale}
                  </span>
                </td>
                <td className="py-2.5 px-3 font-mono text-caption">
                  {ex.agency_short}
                </td>
                <td className="py-2.5 px-3">
                  <span
                    className={`px-2 py-0.5 rounded-xs border text-caption font-mono uppercase ${
                      ex.is_published
                        ? "border-sabz-border bg-sabz-tint text-sabz"
                        : "border-rule bg-sunk text-ink-muted"
                    }`}
                  >
                    {ex.is_published ? "Published" : "Draft"}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-right font-mono">
                  {ex.subjects.length}
                </td>
                <td className="py-2.5 px-3 text-right font-mono">
                  {ex.total_mcqs}
                </td>
                <td className="py-2.5 px-3 text-right font-mono text-caption text-ink-soft whitespace-nowrap">
                  {ex.mock_total_questions}Q · {ex.mock_duration_minutes}m · -
                  {Number(ex.negative_marking_penalty).toFixed(2)}
                </td>
                <td className="py-2.5 px-4 text-right whitespace-nowrap">
                  <Link
                    href={`/admin/jobs/${ex.slug}`}
                    className="text-caption font-semibold text-lapis hover:underline"
                  >
                    Analytics &amp; Edit →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Draft Job Track"
        description="New jobs start as Draft so you can configure subjects and MCQs before publishing."
      >
        <form onSubmit={handleCreateExam} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Agency
              </label>
              <select
                value={agencyId}
                onChange={(e) => setAgencyId(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui"
              >
                {agencies.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.short_name} — {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Roll Prefix
              </label>
              <input
                type="text"
                value={rollPrefix}
                onChange={(e) => setRollPrefix(e.target.value)}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Full Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. FPSC Inspector Customs (BS-16)"
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Short Title
              </label>
              <input
                type="text"
                value={shortTitle}
                onChange={(e) => setShortTitle(e.target.value)}
                placeholder="Inspector Customs"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption"
              />
            </div>
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                URL Slug
              </label>
              <input
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="fpsc-inspector-customs-bs16"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <div>
              <label className="block text-caption text-ink-soft mb-1">BPS</label>
              <input
                type="text"
                value={bpsScale}
                onChange={(e) => setBpsScale(e.target.value)}
                className="w-full h-9 px-2 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">Mock Q</label>
              <input
                type="number"
                value={mockQ}
                onChange={(e) => setMockQ(Number(e.target.value) || 100)}
                className="w-full h-9 px-2 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">Mins</label>
              <input
                type="number"
                value={mockMin}
                onChange={(e) => setMockMin(Number(e.target.value) || 90)}
                className="w-full h-9 px-2 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">Neg.</label>
              <input
                type="number"
                step="0.05"
                value={negPenalty}
                onChange={(e) => setNegPenalty(Number(e.target.value) || 0)}
                className="w-full h-9 px-2 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
          </div>

          {error && <p className="text-caption text-sindoor">{error}</p>}

          <div className="flex justify-end gap-2 pt-2 border-t border-rule">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="lapis" size="sm" disabled={saving}>
              {saving ? "Creating..." : "Create Job"}
            </Button>
          </div>
        </form>
      </ConfirmDialog>
    </div>
  );
}
