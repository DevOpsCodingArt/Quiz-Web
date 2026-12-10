"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import type {
  CatalogJobStatusItem,
  JobAccessRequestSummary,
  MyJobSummary,
} from "@/lib/types/candidate";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";
import { EnrolledAdmitCard } from "./EnrolledAdmitCard";
import { JobAccessRequestModal } from "./JobAccessRequestModal";
import { ACCENT_BADGE, ACCENT_TOP_BORDER } from "./accentStyles";

interface MyJobsWorkspaceProps {
  userId: string;
  initialJobs: MyJobSummary[];
  initialCatalog: CatalogJobStatusItem[];
  initialRequestSlug?: string;
}

export function MyJobsWorkspace({
  userId,
  initialJobs,
  initialCatalog,
  initialRequestSlug,
}: MyJobsWorkspaceProps) {
  const router = useRouter();
  const [jobs, setJobs] = useState<MyJobSummary[]>(initialJobs);
  const [catalog, setCatalog] =
    useState<CatalogJobStatusItem[]>(initialCatalog);
  const [editingJob, setEditingJob] = useState<MyJobSummary | null>(null);
  const [editDate, setEditDate] = useState<string>("");
  const [editTarget, setEditTarget] = useState<number>(80);
  const [busy, setBusy] = useState(false);
  const [activatingId, setActivatingId] = useState<number | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  const preselectedLocked = useMemo(() => {
    if (!initialRequestSlug) return null;
    const match = catalog.find((c) => c.slug === initialRequestSlug) ?? null;
    if (!match || match.has_access || match.pending_request) return null;
    return match;
  }, [catalog, initialRequestSlug]);

  const [requestJob, setRequestJob] = useState<CatalogJobStatusItem | null>(
    preselectedLocked
  );

  const activeExamIds = useMemo(
    () => new Set(jobs.map((j) => j.exam_id)),
    [jobs]
  );

  const otherJobs = useMemo(
    () => catalog.filter((c) => !activeExamIds.has(c.id)),
    [catalog, activeExamIds]
  );

  const blockedSlugItem = useMemo(() => {
    if (!initialRequestSlug) return null;
    const match = catalog.find((c) => c.slug === initialRequestSlug);
    if (!match || match.has_access) return null;
    return match;
  }, [catalog, initialRequestSlug]);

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
        setFeedbackError(formatAppError(error, "Could not update job goal."));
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
    } catch (err) {
      setFeedbackError(formatAppError(err, "Could not update job goal."));
    } finally {
      setBusy(false);
    }
  }

  async function handleActivateAuthorizedJob(item: CatalogJobStatusItem) {
    setActivatingId(item.id);
    setFeedbackError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("enroll_in_job", {
        p_exam_id: item.id,
        p_test_date: item.official_test_date,
        p_target_score: 80,
      });
      if (error) {
        setFeedbackError(formatAppError(error, "Could not activate job track."));
        return;
      }
      router.push(`/jobs/${item.slug}/home`);
    } catch (err) {
      setFeedbackError(formatAppError(err, "Could not activate job track."));
    } finally {
      setActivatingId(null);
    }
  }

  async function handleCancelRequest(item: CatalogJobStatusItem) {
    if (!item.pending_request) return;
    setCancellingId(item.pending_request.id);
    setFeedbackError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("cancel_job_access_request", {
        p_request_id: item.pending_request.id,
      });
      if (error) {
        setFeedbackError(formatAppError(error, "Could not cancel request."));
        return;
      }
      setCatalog((prev) =>
        prev.map((c) =>
          c.id === item.id ? { ...c, pending_request: null } : c
        )
      );
      setFeedbackSuccess(`Cancelled request for ${item.short_title}.`);
    } catch (err) {
      setFeedbackError(formatAppError(err, "Could not cancel request."));
    } finally {
      setCancellingId(null);
    }
  }

  function handleRequestSubmitted(
    examId: number,
    req: JobAccessRequestSummary
  ) {
    setCatalog((prev) =>
      prev.map((c) =>
        c.id === examId ? { ...c, pending_request: req, latest_request: req } : c
      )
    );
    const target = catalog.find((c) => c.id === examId);
    setFeedbackSuccess(
      `Access request submitted for ${target?.short_title ?? "job"}. An administrator will unlock it after verification.`
    );
  }

  return (
    <div className="space-y-9">
      {/* Header */}
      <div className="space-y-1">
        <p className="text-caption font-mono uppercase text-turmeric-ink">
          Authorized Job Deck · Isolated Question Banks
        </p>
        <h1 className="font-display text-display-l text-ink">My Jobs</h1>
        <p className="text-ui font-read text-ink-soft max-w-2xl">
          Each job maintains its own strictly isolated MCQ bank, mock exam
          pattern, and readiness score. Need access to another post? Submit an
          access request below.
        </p>
      </div>

      {blockedSlugItem && (
        <div
          role="status"
          className="rounded-sheet border border-turmeric-border bg-turmeric-tint px-4 py-3 text-ui text-turmeric-ink"
        >
          Access to <strong>{blockedSlugItem.title}</strong> is locked on your
          account.{" "}
          {blockedSlugItem.pending_request
            ? "Your request is currently pending administrator approval."
            : "Submit an access request below to unlock it after payment verification."}
        </div>
      )}

      {feedbackSuccess && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 px-4 py-3 rounded-sheet bg-sabz-tint border border-sabz-border text-ui text-sabz"
        >
          <span>{feedbackSuccess}</span>
          <button
            type="button"
            onClick={() => setFeedbackSuccess(null)}
            className="font-mono cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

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

      {/* Section 1: Authorized / Unlocked Jobs */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-display-m text-ink">
            My Unlocked Job Tracks ({jobs.length})
          </h2>
        </div>

        {jobs.length === 0 ? (
          <JaaliEmptyState
            title="No Job Tracks Unlocked Yet"
            description="Your account does not have an active job track assigned yet. Request access to any published job below and an administrator will unlock it after confirmation."
          />
        ) : (
          <div
            className={`grid grid-cols-1 gap-5 ${
              jobs.length > 1 ? "xl:grid-cols-2" : "max-w-3xl"
            }`}
          >
            {jobs.map((job) => (
              <EnrolledAdmitCard
                key={job.exam_id}
                job={job}
                onEditGoal={openEditModal}
                busy={busy}
              />
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Other Published Jobs (Request Access / Open Free) */}
      {otherJobs.length > 0 && (
        <section className="space-y-4 pt-6 border-t border-rule">
          <div className="space-y-1">
            <p className="text-caption font-mono uppercase text-ink-muted">
              More Exam Tracks
            </p>
            <h2 className="font-display text-display-m text-ink">
              Request Access to Additional Jobs ({otherJobs.length})
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {otherJobs.map((item) => {
              const isPending = Boolean(item.pending_request);
              const wasRejected =
                !isPending && item.latest_request?.status === "rejected";
              const negLabel =
                item.negative_marking_penalty > 0
                  ? `-${item.negative_marking_penalty.toFixed(2)} negative`
                  : "No negative marking";

              return (
                <article
                  key={item.id}
                  className={`sheet-card border-t-3 ${ACCENT_TOP_BORDER[item.theme_accent]} p-5 sm:p-6 flex flex-col justify-between gap-4`}
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase ${ACCENT_BADGE[item.theme_accent]}`}
                        >
                          {item.agency_short}
                        </span>
                        <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-mono uppercase text-ink-soft">
                          {item.employment_type === "contract"
                            ? `Contract${item.contract_duration ? ` · ${item.contract_duration}` : ""}`
                            : "Permanent"}
                        </span>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-xs border text-caption font-mono uppercase font-semibold ${
                          item.has_access
                            ? "border-sabz-border bg-sabz-tint text-sabz"
                            : isPending
                              ? "border-turmeric-border bg-turmeric-tint text-turmeric-ink"
                              : "border-rule bg-sunk text-ink-soft"
                        }`}
                      >
                        {item.has_access
                          ? item.access_policy === "open_free"
                            ? "Open Free"
                            : "Pass Active"
                          : isPending
                            ? "Pending Approval"
                            : (item.access_price_pkr ?? 0) > 0
                              ? `Locked · PKR ${item.access_price_pkr}`
                              : "Locked · Request Access"}
                      </span>
                    </div>

                    <div>
                      <p className="text-caption font-ui uppercase text-ink-soft">
                        {item.agency_name}
                      </p>
                      <h3 className="font-display text-display-m text-ink mt-0.5">
                        {item.title}
                      </h3>
                    </div>

                    <dl className="grid grid-cols-3 gap-2 pt-3 border-t border-rule text-num font-mono">
                      <div>
                        <dt className="text-caption font-ui uppercase text-ink-muted">
                          Verified Bank
                        </dt>
                        <dd className="text-ink font-semibold mt-0.5">
                          {item.total_mcqs.toLocaleString()} MCQs
                        </dd>
                      </div>
                      <div>
                        <dt className="text-caption font-ui uppercase text-ink-muted">
                          Full Mock
                        </dt>
                        <dd className="text-ink font-semibold mt-0.5">
                          {item.mock_total_questions}Q ·{" "}
                          {item.mock_duration_minutes}m
                        </dd>
                      </div>
                      <div>
                        <dt className="text-caption font-ui uppercase text-ink-muted">
                          Subjects
                        </dt>
                        <dd className="text-ink font-semibold mt-0.5">
                          {item.subjects_count} topics
                        </dd>
                      </div>
                    </dl>

                    {isPending && item.pending_request && (
                      <div className="rounded-sm border border-turmeric-border bg-turmeric-tint px-3 py-2 text-caption text-turmeric-ink">
                        Request #{item.pending_request.id} submitted
                        {item.pending_request.payment_ref
                          ? ` · Ref: ${item.pending_request.payment_ref}`
                          : ""}
                        . Waiting for administrator approval.
                      </div>
                    )}

                    {wasRejected && item.latest_request?.admin_note && (
                      <div className="rounded-sm border border-sindoor-border bg-sindoor-tint px-3 py-2 text-caption text-sindoor">
                        Previous request declined:{" "}
                        {item.latest_request.admin_note}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-rule">
                    <span className="text-caption font-mono text-ink-muted">
                      {item.bps_scale || "Competitive"} · {negLabel}
                    </span>

                    {item.has_access ? (
                      <Button
                        variant="lapis"
                        size="sm"
                        disabled={activatingId === item.id}
                        onClick={() => void handleActivateAuthorizedJob(item)}
                      >
                        {activatingId === item.id
                          ? "Opening..."
                          : "Activate & Start →"}
                      </Button>
                    ) : isPending && item.pending_request ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={cancellingId === item.pending_request.id}
                        onClick={() => void handleCancelRequest(item)}
                      >
                        {cancellingId === item.pending_request.id
                          ? "Cancelling..."
                          : "Cancel Request"}
                      </Button>
                    ) : (
                      <Button
                        variant="turmeric"
                        size="sm"
                        onClick={() => setRequestJob(item)}
                      >
                        Request Access →
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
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

      {/* Request Job Access Dialog */}
      <JobAccessRequestModal
        key={requestJob?.id ?? "none"}
        job={requestJob}
        onClose={() => setRequestJob(null)}
        onSubmitted={handleRequestSubmitted}
      />
    </div>
  );
}
