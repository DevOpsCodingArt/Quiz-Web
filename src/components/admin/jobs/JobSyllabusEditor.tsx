"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { StaffExamRow } from "@/lib/types/admin";
import { Button } from "@/components/ui/Button";

interface JobSyllabusEditorProps {
  exam: StaffExamRow;
  onRefresh: () => void;
}

export function JobSyllabusEditor({ exam, onRefresh }: JobSyllabusEditorProps) {
  const [department, setDepartment] = useState(exam.department || "");
  const [employmentType, setEmploymentType] = useState<"permanent" | "contract">(
    exam.employment_type === "contract" ? "contract" : "permanent"
  );
  const [contractDuration, setContractDuration] = useState(
    exam.contract_duration || ""
  );
  const [applyUrl, setApplyUrl] = useState(exam.apply_url || "");
  const [description, setDescription] = useState(exam.description || "");
  const [syllabusMd, setSyllabusMd] = useState(exam.syllabus_summary_md || "");
  const [cutoffMd, setCutoffMd] = useState(exam.cutoff_guidance_md || "");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("admin_upsert_exam", {
        p_payload: {
          id: exam.id,
          department: department.trim(),
          employment_type: employmentType,
          contract_duration:
            employmentType === "contract" ? contractDuration.trim() : "",
          apply_url: applyUrl.trim(),
          description: description.trim(),
          syllabus_summary_md: syllabusMd.trim(),
          cutoff_guidance_md: cutoffMd.trim(),
        },
      });
      if (rpcErr) throw new Error(rpcErr.message);
      setNotice("Syllabus, description & posting details saved.");
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save details.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="sheet-card p-5 max-w-3xl space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
            Department / Wing
          </label>
          <input
            type="text"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            placeholder="e.g. Ministry of Interior"
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
          />
        </div>
        <div>
          <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
            Official Apply URL
          </label>
          <input
            type="url"
            value={applyUrl}
            onChange={(e) => setApplyUrl(e.target.value)}
            placeholder="https://fpsc.gov.pk/apply"
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
          />
        </div>
        <div>
          <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
            Employment Type
          </label>
          <select
            value={employmentType}
            onChange={(e) =>
              setEmploymentType(
                e.target.value === "contract" ? "contract" : "permanent"
              )
            }
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
          >
            <option value="permanent">Permanent</option>
            <option value="contract">Contract</option>
          </select>
        </div>
        {employmentType === "contract" && (
          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Contract Duration
            </label>
            <input
              type="text"
              value={contractDuration}
              onChange={(e) => setContractDuration(e.target.value)}
              placeholder="e.g. 2 Years (Extendable)"
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
            />
          </div>
        )}
      </div>

      <div>
        <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
          Public Job Overview
        </label>
        <textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Concise overview shown on the public job page and admit card."
          className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-ui font-read text-ink"
        />
      </div>

      <div>
        <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
          Official Syllabus Summary (Markdown)
        </label>
        <textarea
          rows={5}
          value={syllabusMd}
          onChange={(e) => setSyllabusMd(e.target.value)}
          placeholder="- English Grammar & Composition (20%)&#10;- General Intelligence & Reasoning (20%)..."
          className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
        />
      </div>

      <div>
        <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
          Cut-Off &amp; Preparation Guidance (Markdown)
        </label>
        <textarea
          rows={4}
          value={cutoffMd}
          onChange={(e) => setCutoffMd(e.target.value)}
          placeholder="Past merit cut-offs, negative marking strategy, recommended target accuracy."
          className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-rule">
        <Button type="submit" variant="lapis" size="sm" disabled={saving}>
          {saving ? "Saving..." : "Save Syllabus & Details"}
        </Button>
        {notice && <span className="text-caption text-sabz">{notice}</span>}
        {error && <span className="text-caption text-sindoor">{error}</span>}
      </div>
    </form>
  );
}
