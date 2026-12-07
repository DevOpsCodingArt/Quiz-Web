"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { CatalogJobOption, MyJobSummary } from "@/lib/types/candidate";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EnrolledAdmitCard } from "./EnrolledAdmitCard";
import { JobOnboardingPicker } from "./JobOnboardingPicker";

interface MyJobsWorkspaceProps {
  userId: string;
  initialJobs: MyJobSummary[];
  catalog: CatalogJobOption[];
  initialEnrollSlug?: string;
}

export function MyJobsWorkspace({
  userId,
  initialJobs,
  catalog,
  initialEnrollSlug,
}: MyJobsWorkspaceProps) {
  const router = useRouter();
  const [jobs, setJobs] = useState<MyJobSummary[]>(initialJobs);
  const [showPicker, setShowPicker] = useState<boolean>(
    Boolean(initialEnrollSlug)
  );
  const [editingJob, setEditingJob] = useState<MyJobSummary | null>(null);
  const [editDate, setEditDate] = useState<string>("");
  const [editTarget, setEditTarget] = useState<number>(80);
  const [archivingJob, setArchivingJob] = useState<MyJobSummary | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const activeJobs = useMemo(
    () => jobs.filter((j) => j.status === "active"),
    [jobs]
  );
  const archivedJobs = useMemo(
    () => jobs.filter((j) => j.status === "archived"),
    [jobs]
  );
  const activeEnrolledIds = useMemo(
    () => new Set(activeJobs.map((j) => j.exam_id)),
    [activeJobs]
  );

  // First-time user with zero active enrollments goes straight to onboarding picker
  if (activeJobs.length === 0 || showPicker) {
    return (
      <div className="space-y-8">
        <JobOnboardingPicker
          catalog={catalog}
          enrolledIds={activeEnrolledIds}
          initialEnrollSlug={initialEnrollSlug}
          isFirstJob={activeJobs.length === 0 && archivedJobs.length === 0}
          onCancel={
            activeJobs.length > 0 ? () => setShowPicker(false) : undefined
          }
        />

        {activeJobs.length === 0 && archivedJobs.length > 0 && (
          <div className="pt-4 border-t border-rule space-y-3">
            <p className="text-caption font-mono uppercase text-ink-muted">
              Previously Archived Tracks ({archivedJobs.length})
            </p>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {archivedJobs.map((job) => (
                <EnrolledAdmitCard
                  key={job.exam_id}
                  job={job}
                  onEditGoal={openEditModal}
                  onArchive={setArchivingJob}
                  onRestore={handleRestore}
                  busy={busy}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  function openEditModal(job: MyJobSummary) {
    setEditingJob(job);
    setEditDate(job.test_date ?? "");
    setEditTarget(job.target_score);
    setFeedbackError(null);
  }

  async function handleSaveGoal() {
    if (!editingJob) return;
    setBusy(true);
    setFeedbackError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase
        .from("user_exam_enrollments")
        .update({
          test_date: editDate ? editDate : null,
          target_score: Math.max(33, Math.min(100, editTarget)),
        })
        .eq("user_id", userId)
        .eq("exam_id", editingJob.exam_id);

      if (error) {
        setFeedbackError(error.message);
        return;
      }

      setJobs((prev) =>
        prev.map((j) =>
          j.exam_id === editingJob.exam_id
            ? { ...j, test_date: editDate || null, target_score: editTarget }
            : j
        )
      );
      setEditingJob(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmArchive() {
    if (!archivingJob) return;
    setBusy(true);
    setFeedbackError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const fallbackActive =
        activeJobs.find((j) => j.exam_id !== archivingJob.exam_id)?.exam_id ??
        null;

      // Clear/switch profiles.active_exam_id BEFORE archiving to respect profiles_active_exam_chk
      const { error: profErr } = await supabase
        .from("profiles")
        .update({ active_exam_id: fallbackActive })
        .eq("id", userId);

      if (profErr) {
        setFeedbackError(profErr.message);
        return;
      }

      const { error: enrErr } = await supabase
        .from("user_exam_enrollments")
        .update({ status: "archived" })
        .eq("user_id", userId)
        .eq("exam_id", archivingJob.exam_id);

      if (enrErr) {
        setFeedbackError(enrErr.message);
        return;
      }

      setJobs((prev) =>
        prev.map((j) =>
          j.exam_id === archivingJob.exam_id ? { ...j, status: "archived" } : j
        )
      );
      setArchivingJob(null);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore(job: MyJobSummary) {
    setBusy(true);
    setFeedbackError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("enroll_in_job", {
        p_exam_id: job.exam_id,
        p_test_date: job.test_date,
        p_target_score: job.target_score,
      });

      if (error) {
        setFeedbackError(
          error.message.includes("free_plan_job_limit")
            ? "Free accounts support 1 active job at a time. Archive your active job first to restore this track."
            : error.message
        );
        return;
      }

      setJobs((prev) =>
        prev.map((j) =>
          j.exam_id === job.exam_id ? { ...j, status: "active" } : j
        )
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8 reveal-stagger">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-caption font-mono uppercase text-turmeric-ink">
            Admit-Card Deck · Isolated Progress
          </p>
          <h1 className="font-display text-display-l text-ink">My Jobs</h1>
        </div>

        <Button
          variant="outline"
          size="md"
          onClick={() => setShowPicker(true)}
        >
          + Add a Job
        </Button>
      </div>

      {feedbackError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 px-4 py-3 rounded-sheet bg-sindoor-tint border border-sindoor-border text-ui text-sindoor"
        >
          <span aria-hidden="true" className="font-mono font-bold">
            ✗
          </span>
          <span>{feedbackError}</span>
        </div>
      )}

      {/* Active Enrolled Job Admit Cards */}
      <div
        className={`grid grid-cols-1 gap-5 ${
          activeJobs.length > 1 ? "xl:grid-cols-2" : "max-w-3xl"
        }`}
      >
        {activeJobs.map((job) => (
          <EnrolledAdmitCard
            key={job.exam_id}
            job={job}
            onEditGoal={openEditModal}
            onArchive={setArchivingJob}
            busy={busy}
          />
        ))}
      </div>

      {/* Archived Jobs Collapsible Ledger */}
      {archivedJobs.length > 0 && (
        <section className="pt-4 border-t border-rule space-y-4">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            aria-expanded={showArchived}
            className="inline-flex items-center gap-2 text-caption font-mono uppercase text-ink-soft hover:text-ink cursor-pointer"
          >
            <span>{showArchived ? "▾" : "▸"}</span>
            <span>Archived Job Tracks ({archivedJobs.length})</span>
          </button>

          {showArchived && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {archivedJobs.map((job) => (
                <EnrolledAdmitCard
                  key={job.exam_id}
                  job={job}
                  onEditGoal={openEditModal}
                  onArchive={setArchivingJob}
                  onRestore={handleRestore}
                  busy={busy}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Edit Test Date & Target Dialog */}
      <ConfirmDialog
        open={editingJob !== null}
        title={
          editingJob
            ? `Target & Date · ${editingJob.short_title}`
            : "Edit Target"
        }
        description="Your exam date powers the daily pace calculator; your target score sets your Readiness benchmark."
        onClose={() => {
          if (!busy) setEditingJob(null);
        }}
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="edit-test-date"
              className="block text-caption font-ui font-semibold uppercase text-ink-soft"
            >
              Test Date
            </label>
            <input
              id="edit-test-date"
              type="date"
              value={editDate}
              onChange={(e) => setEditDate(e.target.value)}
              className="w-full min-h-tap px-3 rounded-sm bg-sunk border border-rule-strong text-ui font-mono text-ink"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="edit-target-score"
              className="block text-caption font-ui font-semibold uppercase text-ink-soft"
            >
              Target Score ({editTarget}%)
            </label>
            <input
              id="edit-target-score"
              type="range"
              min={40}
              max={98}
              value={editTarget}
              onChange={(e) => setEditTarget(Number(e.target.value))}
              className="w-full accent-lapis cursor-pointer"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditingJob(null)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              variant="lapis"
              size="sm"
              onClick={handleSaveGoal}
              disabled={busy}
            >
              {busy ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </div>
      </ConfirmDialog>

      {/* Archive Job Dialog */}
      <ConfirmDialog
        open={archivingJob !== null}
        title={
          archivingJob ? `Archive ${archivingJob.short_title}?` : "Archive Job"
        }
        description="Your progress, mastery history, and past mock results are preserved and can be restored anytime."
        onClose={() => {
          if (!busy) setArchivingJob(null);
        }}
      >
        <div className="flex justify-end gap-2 pt-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setArchivingJob(null)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button
            variant="lapis"
            size="sm"
            onClick={handleConfirmArchive}
            disabled={busy}
          >
            {busy ? "Archiving..." : "Archive Job"}
          </Button>
        </div>
      </ConfirmDialog>
    </div>
  );
}
