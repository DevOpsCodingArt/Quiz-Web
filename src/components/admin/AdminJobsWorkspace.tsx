"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { revalidatePublicCatalog } from "@/lib/admin/revalidate";
import type { StaffAgencyRow, StaffExamRow } from "@/lib/types/admin";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";

interface AdminJobsWorkspaceProps {
  agencies: StaffAgencyRow[];
  exams: StaffExamRow[];
}

function slugifyJobTitle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function AdminJobsWorkspace({
  agencies,
  exams,
}: AdminJobsWorkspaceProps) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);

  const [agencyText, setAgencyText] = useState("");
  const [title, setTitle] = useState("");
  const [shortTitle, setShortTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [rollPrefix, setRollPrefix] = useState("JOB");
  const [employmentType, setEmploymentType] = useState<"permanent" | "contract">(
    "permanent"
  );
  const [contractDuration, setContractDuration] = useState("");
  const [bpsScale, setBpsScale] = useState("BS-16");
  const [applyUrl, setApplyUrl] = useState("");
  const [mockQ, setMockQ] = useState(100);
  const [mockMin, setMockMin] = useState(90);
  const [negPenalty, setNegPenalty] = useState(0.25);
  const [accessPricePkr, setAccessPricePkr] = useState(0);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function resetForm() {
    setAgencyText("");
    setTitle("");
    setShortTitle("");
    setSlug("");
    setSlugTouched(false);
    setRollPrefix("JOB");
    setEmploymentType("permanent");
    setContractDuration("");
    setBpsScale("BS-16");
    setApplyUrl("");
    setMockQ(100);
    setMockMin(90);
    setNegPenalty(0.25);
    setAccessPricePkr(0);
    setError(null);
  }

  function handleTitleChange(nextTitle: string) {
    setTitle(nextTitle);
    if (!slugTouched) {
      setSlug(slugifyJobTitle(nextTitle));
    }
  }

  async function handleCreateExam(e: React.FormEvent) {
    e.preventDefault();
    const cleanAgency = agencyText.trim();
    const cleanTitle = title.trim();
    const cleanSlug = slug.trim().toLowerCase();
    const cleanApply = applyUrl.trim();

    if (!cleanAgency) {
      setError("Agency / department name is required.");
      return;
    }
    if (!cleanTitle || !cleanSlug) {
      setError("Full title and URL slug are required.");
      return;
    }
    if (cleanApply && !/^https?:\/\//i.test(cleanApply)) {
      setError("Apply URL must start with http:// or https://");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("admin_upsert_exam", {
        p_payload: {
          agency_name: cleanAgency,
          title: cleanTitle,
          short_title: shortTitle.trim() || cleanTitle,
          slug: cleanSlug,
          roll_prefix: rollPrefix.trim().toUpperCase() || "JOB",
          employment_type: employmentType,
          contract_duration:
            employmentType === "contract" ? contractDuration.trim() : "",
          bps_scale: bpsScale.trim(),
          apply_url: cleanApply,
          mock_total_questions: mockQ,
          mock_duration_minutes: mockMin,
          negative_marking_penalty: negPenalty,
          access_price_pkr: Math.max(0, accessPricePkr),
          is_published: false,
        },
      });
      if (rpcErr) throw new Error(rpcErr.message);

      revalidatePublicCatalog(cleanSlug);
      setCreateOpen(false);
      resetForm();
      router.push(`/admin/jobs/${cleanSlug}?tab=subjects`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create job.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 text-admin">
      {/* Top User Provisioning Link Above Jobs Catalog */}
      <section className="sheet-card p-3.5 flex flex-wrap items-center justify-between gap-3 bg-sunk">
        <span className="text-caption font-ui text-ink-soft">
          Need to enroll candidates or grant Free / Paid access first?
        </span>
        <Link
          href="/admin/users"
          className="text-caption font-ui font-semibold text-lapis hover:underline"
        >
          Go to Users &amp; Access Control →
        </Link>
      </section>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-display-m text-ink">
            Jobs &amp; Syllabus Studio
          </h1>
          <p className="text-caption font-mono text-ink-muted">
            {exams.length} job tracks ({agencies.length} agencies)
          </p>
        </div>
        <Button
          variant="lapis"
          size="sm"
          onClick={() => {
            resetForm();
            setCreateOpen(true);
          }}
        >
          + New Job Track
        </Button>
      </div>

      <div className="sheet-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
              <th className="py-2.5 px-4">Job Track</th>
              <th className="py-2.5 px-3">Agency</th>
              <th className="py-2.5 px-3">Type / Scale</th>
              <th className="py-2.5 px-3">Access Price</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3 text-right">Subjects / MCQs</th>
              <th className="py-2.5 px-3 text-right">Mock Pattern</th>
              <th className="py-2.5 px-4 text-right">Studio</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule font-ui">
            {exams.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="py-10 px-4 text-center text-caption text-ink-muted"
                >
                  No job tracks created yet. Click &ldquo;+ Add Job Track&rdquo; above to create your first job.
                </td>
              </tr>
            ) : (
              exams.map((ex) => (
              <tr key={ex.id} className="hover:bg-paper-hover">
                <td className="py-2.5 px-4">
                  <span className="font-semibold text-ink">{ex.title}</span>
                  <span className="block text-caption font-mono text-ink-muted">
                    {ex.short_title} · /{ex.slug} · {ex.roll_prefix}
                  </span>
                </td>
                <td className="py-2.5 px-3 font-mono text-caption">
                  {ex.agency_short}
                </td>
                <td className="py-2.5 px-3 text-caption">
                  <span className="font-mono uppercase text-ink">
                    {ex.employment_type === "contract"
                      ? `Contract${ex.contract_duration ? ` (${ex.contract_duration})` : ""}`
                      : "Permanent"}
                  </span>
                  {ex.bps_scale && (
                    <span className="block font-mono text-ink-muted">
                      {ex.bps_scale}
                    </span>
                  )}
                </td>
                <td className="py-2.5 px-3 font-mono text-caption whitespace-nowrap">
                  {(ex.access_price_pkr ?? 0) === 0 ? (
                    <span className="text-sabz font-semibold">Free</span>
                  ) : (
                    `PKR ${ex.access_price_pkr}`
                  )}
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
                  {ex.subjects.length} / {ex.total_mcqs}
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
                    Open Studio →
                  </Link>
                </td>
              </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={createOpen}
        onClose={() => {
          if (!saving) setCreateOpen(false);
        }}
        title="Add Job Track (Quick Config)"
        description="Save core job details first, then immediately add Subjects, Syllabus, MCQs & Notices inside the Job Studio."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleCreateExam} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="job-agency-text"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                Agency (Type any agency)
              </label>
              <input
                id="job-agency-text"
                type="text"
                required
                list="agency-suggestions"
                value={agencyText}
                onChange={(e) => setAgencyText(e.target.value)}
                placeholder="e.g. PPSC, FPSC, KPPSC, NADRA..."
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
              />
              <datalist id="agency-suggestions">
                {agencies.map((a) => (
                  <option key={a.id} value={a.short_name}>
                    {a.name}
                  </option>
                ))}
              </datalist>
            </div>

            <div>
              <label
                htmlFor="job-roll-prefix"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                Roll Number Prefix
              </label>
              <input
                id="job-roll-prefix"
                type="text"
                maxLength={16}
                value={rollPrefix}
                onChange={(e) => setRollPrefix(e.target.value.toUpperCase())}
                placeholder="PPSC-IO"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="job-full-title"
              className="block text-caption font-semibold uppercase text-ink-soft mb-1"
            >
              Full Job Title
            </label>
            <input
              id="job-full-title"
              type="text"
              required
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="e.g. FPSC Inspector Customs (BS-16)"
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="job-short-title"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                Short Title
              </label>
              <input
                id="job-short-title"
                type="text"
                value={shortTitle}
                onChange={(e) => setShortTitle(e.target.value)}
                placeholder="Inspector Customs"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="job-url-slug"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                URL Slug
              </label>
              <input
                id="job-url-slug"
                type="text"
                required
                pattern="[a-z0-9-]+"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value.toLowerCase());
                }}
                placeholder="fpsc-inspector-customs-bs16"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
            </div>
          </div>

          {/* Permanent vs Contract + Duration + Scale */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <span className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Employment Type
              </span>
              <div className="flex gap-1.5">
                {(["permanent", "contract"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setEmploymentType(t)}
                    className={`flex-1 h-9 rounded-sm border text-caption font-ui capitalize cursor-pointer ${
                      employmentType === t
                        ? "border-lapis bg-lapis text-on-lapis font-semibold"
                        : "border-rule bg-paper text-ink-soft"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="job-contract-duration"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                {employmentType === "contract"
                  ? "Contract Duration"
                  : "Duration (N/A)"}
              </label>
              <input
                id="job-contract-duration"
                type="text"
                maxLength={80}
                disabled={employmentType !== "contract"}
                value={employmentType === "contract" ? contractDuration : ""}
                onChange={(e) => setContractDuration(e.target.value)}
                placeholder={
                  employmentType === "contract" ? "e.g. 2 Years" : "Permanent"
                }
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper disabled:bg-sunk text-caption text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="job-bps-scale"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                Scale / Grade
              </label>
              <input
                id="job-bps-scale"
                type="text"
                value={bpsScale}
                onChange={(e) => setBpsScale(e.target.value)}
                placeholder="BS-16"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="job-apply-url"
              className="block text-caption font-semibold uppercase text-ink-soft mb-1"
            >
              Official Apply URL
            </label>
            <input
              id="job-apply-url"
              type="url"
              value={applyUrl}
              onChange={(e) => setApplyUrl(e.target.value)}
              placeholder="https://www.ppsc.gop.pk/..."
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Mock Qs
              </label>
              <input
                type="number"
                min={10}
                max={300}
                value={mockQ}
                onChange={(e) => setMockQ(Number(e.target.value) || 100)}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Mins
              </label>
              <input
                type="number"
                min={10}
                max={300}
                value={mockMin}
                onChange={(e) => setMockMin(Number(e.target.value) || 90)}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Neg. Penalty
              </label>
              <input
                type="number"
                min={0}
                max={2}
                step="0.05"
                value={negPenalty}
                onChange={(e) => setNegPenalty(Number(e.target.value) || 0)}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Access Price (PKR)
              </label>
              <input
                type="number"
                min={0}
                value={accessPricePkr}
                onChange={(e) =>
                  setAccessPricePkr(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
          </div>

          <p className="text-caption font-mono text-ink-muted">
            {accessPricePkr === 0
              ? "Access: 0 PKR = Open Free Access for all enrolled users."
              : `Access: PKR ${accessPricePkr} Full Pass (or Superadmin Free Access grant).`}
          </p>

          {error && (
            <p role="alert" className="text-caption text-sindoor">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-rule">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCreateOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" variant="lapis" size="sm" disabled={saving}>
              {saving ? "Creating..." : "Create Draft & Open Studio →"}
            </Button>
          </div>
        </form>
      </ConfirmDialog>
    </div>
  );
}
