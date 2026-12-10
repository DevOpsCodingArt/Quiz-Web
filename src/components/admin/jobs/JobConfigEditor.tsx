"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { revalidatePublicCatalog } from "@/lib/admin/revalidate";
import type { StaffAgencyRow, StaffExamRow } from "@/lib/types/admin";
import { Button } from "@/components/ui/Button";

interface JobConfigEditorProps {
  exam: StaffExamRow;
  agencies: StaffAgencyRow[];
  onRefresh: () => void;
}

export function JobConfigEditor({
  exam,
  agencies,
  onRefresh,
}: JobConfigEditorProps) {
  const router = useRouter();
  const [agencyName, setAgencyName] = useState(
    exam.agency_name || exam.agency_short || ""
  );
  const [title, setTitle] = useState(exam.title);
  const [shortTitle, setShortTitle] = useState(exam.short_title);
  const [slug, setSlug] = useState(exam.slug);
  const [rollPrefix, setRollPrefix] = useState(exam.roll_prefix);
  const [employmentType, setEmploymentType] = useState<"permanent" | "contract">(
    exam.employment_type === "contract" ? "contract" : "permanent"
  );
  const [contractDuration, setContractDuration] = useState(
    exam.contract_duration || ""
  );
  const [bps, setBps] = useState(exam.bps_scale || "");
  const [applyUrl, setApplyUrl] = useState(exam.apply_url || "");
  const [testDate, setTestDate] = useState(exam.official_test_date ?? "");
  const [mockQ, setMockQ] = useState(exam.mock_total_questions);
  const [mockMin, setMockMin] = useState(exam.mock_duration_minutes);
  const [negPen, setNegPen] = useState(Number(exam.negative_marking_penalty));
  const [passPct, setPassPct] = useState(Number(exam.passing_percentage));
  const [accessPricePkr, setAccessPricePkr] = useState(
    Number(exam.access_price_pkr ?? 0)
  );
  const [accessPolicy, setAccessPolicy] = useState<
    "approval_required" | "open_free"
  >(exam.access_policy === "open_free" ? "open_free" : "approval_required");
  const [freeDaily, setFreeDaily] = useState(exam.free_daily_mcq_limit);
  const [freeMocks, setFreeMocks] = useState(exam.free_mock_limit);
  const [published, setPublished] = useState(exam.is_published);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeSubjectCount = exam.subjects.filter((s) => s.is_active).length;
  const incompleteForPublish = activeSubjectCount === 0 || exam.total_mcqs === 0;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const cleanSlug = slug.trim().toLowerCase();
    if (!agencyName.trim() || !title.trim() || !cleanSlug) {
      setError("Agency, title, and slug are required.");
      return;
    }

    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("admin_upsert_exam", {
        p_payload: {
          id: exam.id,
          agency_name: agencyName.trim(),
          title: title.trim(),
          short_title: shortTitle.trim() || title.trim(),
          slug: cleanSlug,
          roll_prefix: rollPrefix.trim() || "JOB",
          employment_type: employmentType,
          contract_duration:
            employmentType === "contract" ? contractDuration.trim() : "",
          bps_scale: bps.trim(),
          apply_url: applyUrl.trim(),
          official_test_date: testDate || null,
          mock_total_questions: mockQ,
          mock_duration_minutes: mockMin,
          negative_marking_penalty: negPen,
          passing_percentage: passPct,
          access_price_pkr: Math.max(0, Math.round(accessPricePkr)),
          access_policy: accessPolicy,
          free_daily_mcq_limit: freeDaily,
          free_mock_limit: freeMocks,
          is_published: published,
        },
      });
      if (rpcErr) throw new Error(rpcErr.message);

      if (cleanSlug !== exam.slug) {
        revalidatePublicCatalog(exam.slug);
        revalidatePublicCatalog(cleanSlug);
        router.push(`/admin/jobs/${cleanSlug}?tab=config`);
      } else {
        setNotice("Job configuration, pricing & publish state saved.");
        onRefresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save configuration.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="sheet-card p-5 max-w-3xl space-y-4">
      <datalist id="job-config-agency-options">
        {agencies.map((a) => (
          <option key={a.id} value={a.name}>
            {a.short_name}
          </option>
        ))}
      </datalist>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
            Agency / Organization (Free Text)
          </label>
          <input
            type="text"
            required
            list="job-config-agency-options"
            value={agencyName}
            onChange={(e) => setAgencyName(e.target.value)}
            placeholder="e.g. FPSC, PPSC, NADRA..."
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
          />
        </div>
        <div>
          <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
            BPS / Pay Scale
          </label>
          <input
            type="text"
            value={bps}
            onChange={(e) => setBps(e.target.value)}
            placeholder="e.g. BPS-16"
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
          />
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
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
          />
        </div>
        <div>
          <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
            Short Title
          </label>
          <input
            type="text"
            value={shortTitle}
            onChange={(e) => setShortTitle(e.target.value)}
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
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
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
          />
        </div>
        <div>
          <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
            Roll Prefix
          </label>
          <input
            type="text"
            value={rollPrefix}
            onChange={(e) => setRollPrefix(e.target.value)}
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
        {employmentType === "contract" ? (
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
        ) : (
          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Official Test Date
            </label>
            <input
              type="date"
              value={testDate}
              onChange={(e) => setTestDate(e.target.value)}
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
            Official Apply URL
          </label>
          <input
            type="url"
            value={applyUrl}
            onChange={(e) => setApplyUrl(e.target.value)}
            placeholder="https://..."
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
          />
        </div>
        {employmentType === "contract" && (
          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Official Test Date
            </label>
            <input
              type="date"
              value={testDate}
              onChange={(e) => setTestDate(e.target.value)}
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-rule">
        <div>
          <label className="block text-caption text-ink-soft mb-1">
            Mock Questions
          </label>
          <input
            type="number"
            min={1}
            value={mockQ}
            onChange={(e) => setMockQ(Number(e.target.value) || 100)}
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono text-ink"
          />
        </div>
        <div>
          <label className="block text-caption text-ink-soft mb-1">
            Duration (mins)
          </label>
          <input
            type="number"
            min={1}
            value={mockMin}
            onChange={(e) => setMockMin(Number(e.target.value) || 90)}
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono text-ink"
          />
        </div>
        <div>
          <label className="block text-caption text-ink-soft mb-1">
            Negative Penalty
          </label>
          <input
            type="number"
            step="0.05"
            min={0}
            value={negPen}
            onChange={(e) => setNegPen(Number(e.target.value))}
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono text-ink"
          />
        </div>
        <div>
          <label className="block text-caption text-ink-soft mb-1">
            Passing %
          </label>
          <input
            type="number"
            min={0}
            max={100}
            value={passPct}
            onChange={(e) => setPassPct(Number(e.target.value) || 50)}
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono text-ink"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-rule">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-caption text-ink-soft">
              Access Price (PKR)
            </label>
            <button
              type="button"
              onClick={() => setAccessPricePkr(0)}
              className="text-caption font-mono text-sabz hover:underline cursor-pointer"
            >
              Set Free (0)
            </button>
          </div>
          <input
            type="number"
            min={0}
            value={accessPricePkr}
            onChange={(e) => setAccessPricePkr(Math.max(0, Number(e.target.value) || 0))}
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono text-ink"
          />
          <p className="text-caption text-ink-muted mt-1">
            {accessPolicy === "open_free"
              ? "Open Free: any logged-in user can start immediately."
              : accessPricePkr === 0
                ? "Approval Required: admin grants access manually."
                : `Approval Required: candidate pays PKR ${accessPricePkr} and requests unlock.`}
          </p>
        </div>
        <div>
          <label className="block text-caption text-ink-soft mb-1">
            Job RBAC Access Policy
          </label>
          <select
            value={accessPolicy}
            onChange={(e) =>
              setAccessPolicy(
                e.target.value === "open_free"
                  ? "open_free"
                  : "approval_required"
              )
            }
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
          >
            <option value="approval_required">
              Approval Required (Locked by Default)
            </option>
            <option value="open_free">Open Free (Self-Enroll Allowed)</option>
          </select>
        </div>
        <div>
          <label className="block text-caption text-ink-soft mb-1">
            Free Daily MCQs
          </label>
          <input
            type="number"
            min={0}
            value={freeDaily}
            onChange={(e) => setFreeDaily(Math.max(0, Number(e.target.value) || 0))}
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono text-ink"
          />
        </div>
        <div>
          <label className="block text-caption text-ink-soft mb-1">
            Free Full Mocks
          </label>
          <input
            type="number"
            min={0}
            value={freeMocks}
            onChange={(e) => setFreeMocks(Math.max(0, Number(e.target.value) || 0))}
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono text-ink"
          />
        </div>
      </div>

      <label className="flex items-center gap-2 text-ui text-ink cursor-pointer pt-2">
        <input
          type="checkbox"
          checked={published}
          onChange={(e) => setPublished(e.target.checked)}
          className="accent-lapis"
        />
        <span>Published on Public Catalog</span>
      </label>

      {published && incompleteForPublish && (
        <div className="rounded-sm border border-turmeric-border bg-turmeric-tint px-3.5 py-2.5 text-caption text-turmeric-ink">
          Readiness notice: this job currently has{" "}
          <strong>{activeSubjectCount} active subject(s)</strong> and{" "}
          <strong>{exam.total_mcqs} verified MCQ(s)</strong>. Add subjects &amp; MCQs before promoting publicly.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-rule">
        <Button type="submit" variant="lapis" size="sm" disabled={saving}>
          {saving ? "Saving..." : "Save Configuration"}
        </Button>
        {notice && <span className="text-caption text-sabz">{notice}</span>}
        {error && <span className="text-caption text-sindoor">{error}</span>}
      </div>
    </form>
  );
}
