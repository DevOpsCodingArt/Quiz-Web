"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { CatalogJobOption } from "@/lib/types/candidate";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";
import { ACCENT_BADGE, ACCENT_TOP_BORDER } from "./accentStyles";

interface JobOnboardingPickerProps {
  catalog: CatalogJobOption[];
  enrolledIds: Set<number>;
  initialEnrollSlug?: string;
  isFirstJob: boolean;
  onCancel?: () => void;
}

const TARGET_PRESETS = [70, 75, 80, 85, 90] as const;

export function JobOnboardingPicker({
  catalog,
  enrolledIds,
  initialEnrollSlug,
  isFirstJob,
  onCancel,
}: JobOnboardingPickerProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [agencyFilter, setAgencyFilter] = useState<string>("ALL");

  const preselected = useMemo(
    () =>
      initialEnrollSlug
        ? catalog.find((j) => j.slug === initialEnrollSlug) ?? null
        : null,
    [catalog, initialEnrollSlug]
  );

  const [selectedJob, setSelectedJob] = useState<CatalogJobOption | null>(
    preselected
  );
  const [testDate, setTestDate] = useState<string>(
    preselected?.official_test_date ?? ""
  );
  const [targetScore, setTargetScore] = useState<number>(80);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const agencies = useMemo(() => {
    const unique = Array.from(new Set(catalog.map((j) => j.agency_short)));
    return ["ALL", ...unique];
  }, [catalog]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.filter((job) => {
      if (agencyFilter !== "ALL" && job.agency_short !== agencyFilter) {
        return false;
      }
      if (!q) return true;
      return (
        job.title.toLowerCase().includes(q) ||
        job.agency_name.toLowerCase().includes(q) ||
        job.agency_short.toLowerCase().includes(q) ||
        job.bps_scale.toLowerCase().includes(q) ||
        job.department.toLowerCase().includes(q)
      );
    });
  }, [catalog, agencyFilter, query]);

  function openEnrollModal(job: CatalogJobOption) {
    setSelectedJob(job);
    setTestDate(job.official_test_date ?? "");
    setTargetScore(80);
    setErrorMsg(null);
  }

  async function handleConfirmEnroll() {
    if (!selectedJob) return;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("enroll_in_job", {
        p_exam_id: selectedJob.id,
        p_test_date: testDate ? testDate : null,
        p_target_score: targetScore,
      });

      if (error) {
        if (error.message.includes("free_plan_job_limit")) {
          setErrorMsg(
            "Free accounts support 1 active job track at a time. Archive your current job on My Jobs (zero progress is lost), or contact an administrator to activate an All-Access Pass."
          );
        } else {
          setErrorMsg(error.message);
        }
        return;
      }

      const suffix = isFirstJob ? "?onboarding=1" : "";
      router.push(`/jobs/${selectedJob.slug}/home${suffix}`);
      router.refresh();
    } catch {
      setErrorMsg("Unable to enroll right now. Check your connection and retry.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="text-caption font-mono uppercase text-turmeric-ink">
            {isFirstJob ? "Step 1 · Pick Your Target Post" : "Exam Catalog"}
          </p>
          <h2 className="font-display text-display-l text-ink">
            {isFirstJob
              ? "Which job test are you preparing for?"
              : "Add a Job Track"}
          </h2>
          <p className="text-ui font-read text-ink-soft max-w-xl">
            Every job maintains its own verified MCQ bank, mock pattern, and
            strictly isolated readiness ledger.
          </p>
        </div>

        {onCancel && (
          <Button variant="outline" size="sm" onClick={onCancel}>
            Back to My Jobs
          </Button>
        )}
      </div>

      {/* Search & Agency Filter Strip */}
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search post, agency, or BPS scale..."
          aria-label="Search available job tracks"
          className="flex-1 min-h-tap px-3.5 rounded-sm bg-sheet border border-rule-strong text-ui text-ink placeholder:text-ink-muted focus:border-lapis"
        />

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by agency">
          {agencies.map((ag) => {
            const active = agencyFilter === ag;
            return (
              <button
                key={ag}
                type="button"
                onClick={() => setAgencyFilter(ag)}
                className={`min-h-10 px-3 rounded-sm border text-caption font-mono uppercase cursor-pointer transition-colors ${
                  active
                    ? "bg-lapis-tint text-lapis border-lapis-border font-semibold"
                    : "bg-sheet text-ink-soft border-rule hover:text-ink"
                }`}
              >
                {ag === "ALL" ? "All Agencies" : ag}
              </button>
            );
          })}
        </div>
      </div>

      {/* Catalog Grid */}
      {catalog.length === 0 ? (
        <JaaliEmptyState
          title="No Published Job Tracks Available"
          description="Ask an administrator to publish a job track in Admin Jobs Studio or assign you direct access."
        />
      ) : filtered.length === 0 ? (
        <JaaliEmptyState
          title="No Matching Job Tracks"
          description="Try clearing your search filter or switching to All Agencies."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filtered.map((job) => {
            const alreadyEnrolled = enrolledIds.has(job.id);
            const negLabel =
              job.negative_marking_penalty > 0
                ? `-${job.negative_marking_penalty.toFixed(2)} negative`
                : "No negative marking";

            return (
              <div
                key={job.id}
                className={`sheet-card border-t-3 ${ACCENT_TOP_BORDER[job.theme_accent]} p-5 sm:p-6 flex flex-col justify-between gap-4`}
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase ${ACCENT_BADGE[job.theme_accent]}`}
                      >
                        {job.agency_short}
                      </span>
                      <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-mono uppercase text-ink-soft">
                        {job.employment_type === "contract"
                          ? `Contract${job.contract_duration ? ` · ${job.contract_duration}` : ""}`
                          : "Permanent"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-caption font-mono">
                      <span
                        className={
                          (job.access_price_pkr ?? 0) === 0
                            ? "text-sabz font-semibold uppercase"
                            : "text-lapis font-semibold uppercase"
                        }
                      >
                        {(job.access_price_pkr ?? 0) === 0
                          ? "Free Open"
                          : `PKR ${job.access_price_pkr}`}
                      </span>
                      <span className="text-ink-muted uppercase">
                        {job.bps_scale || "Competitive"}
                      </span>
                    </div>
                  </div>

                  <div>
                    <p className="text-caption font-ui uppercase text-ink-soft">
                      {job.agency_name}
                    </p>
                    <h3 className="font-display text-display-m text-ink mt-0.5">
                      {job.title}
                    </h3>
                  </div>

                  <dl className="grid grid-cols-3 gap-2 pt-3 border-t border-rule text-num font-mono">
                    <div>
                      <dt className="text-caption font-ui uppercase text-ink-muted">
                        Verified Bank
                      </dt>
                      <dd className="text-ink font-semibold mt-0.5">
                        {job.total_mcqs.toLocaleString()} MCQs
                      </dd>
                    </div>
                    <div>
                      <dt className="text-caption font-ui uppercase text-ink-muted">
                        Full Mock
                      </dt>
                      <dd className="text-ink font-semibold mt-0.5">
                        {job.mock_total_questions}Q · {job.mock_duration_minutes}m
                      </dd>
                    </div>
                    <div>
                      <dt className="text-caption font-ui uppercase text-ink-muted">
                        Syllabus
                      </dt>
                      <dd className="text-ink font-semibold mt-0.5">
                        {job.subjects_count} subjects
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-rule-subtle">
                  <span className="text-caption font-mono text-ink-soft">
                    {negLabel}
                  </span>

                  {alreadyEnrolled ? (
                    <Button
                      href={`/jobs/${job.slug}/home`}
                      variant="outline"
                      size="sm"
                    >
                      Open Enrolled Hub →
                    </Button>
                  ) : (
                    <Button
                      variant="lapis"
                      size="sm"
                      onClick={() => openEnrollModal(job)}
                    >
                      Select Track →
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Step 2 Enrollment Slip Dialog */}
      <ConfirmDialog
        open={selectedJob !== null}
        title={selectedJob ? `Enroll: ${selectedJob.short_title}` : "Enroll"}
        description="Set your optional test date and target score. Both can be changed anytime from your Job Hub."
        onClose={() => {
          if (!submitting) setSelectedJob(null);
        }}
      >
        <div className="space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 px-3 py-2.5 rounded-sm bg-sindoor-tint border border-sindoor-border text-ui text-sindoor"
            >
              <span aria-hidden="true" className="font-mono font-bold">
                ✗
              </span>
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="enroll-test-date"
              className="block text-caption font-ui font-semibold uppercase text-ink-soft"
            >
              Expected Test Date (Optional)
            </label>
            <input
              id="enroll-test-date"
              type="date"
              value={testDate}
              onChange={(e) => setTestDate(e.target.value)}
              className="w-full min-h-tap px-3 rounded-sm bg-sunk border border-rule-strong text-ui font-mono text-ink"
            />
            <p className="text-caption font-ui text-ink-muted">
              Leave blank if the official date is not announced yet.
            </p>
          </div>

          <div className="space-y-1.5">
            <span className="block text-caption font-ui font-semibold uppercase text-ink-soft">
              Target Score (%)
            </span>
            <div className="flex flex-wrap gap-2">
              {TARGET_PRESETS.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setTargetScore(val)}
                  className={`min-h-10 px-3.5 rounded-sm border font-mono text-num cursor-pointer transition-colors ${
                    targetScore === val
                      ? "bg-lapis text-on-lapis border-lapis font-semibold"
                      : "bg-sunk text-ink border-rule-strong hover:border-ink"
                  }`}
                >
                  {val}%
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedJob(null)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              variant="turmeric"
              size="md"
              onClick={handleConfirmEnroll}
              disabled={submitting}
            >
              {submitting ? "Issuing Roll No..." : "Issue Roll No & Start →"}
            </Button>
          </div>
        </div>
      </ConfirmDialog>
    </section>
  );
}
