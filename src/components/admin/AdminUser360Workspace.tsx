"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import type { AppRole } from "@/lib/auth/session";
import type {
  AdminUser360Payload,
  AdminUserJobProgressPayload,
  AdminWhoAmI,
  StaffExamRow,
} from "@/lib/types/admin";
import { JobProgressDashboard } from "@/components/progress/JobProgressDashboard";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { ManageUserAccessModal } from "@/components/admin/ManageUserAccessModal";
import { ResetUserPasswordModal } from "@/components/admin/ResetUserPasswordModal";
import { SendUserNotificationModal } from "@/components/admin/notifications/SendUserNotificationModal";
import {
  ProfileChangeDiffList,
  ResolveProfileChangeDialog,
  type ResolveTarget,
} from "@/components/admin/ProfileChangeRequestsPanel";

interface AdminUser360WorkspaceProps {
  whoami: AdminWhoAmI;
  user360: AdminUser360Payload;
  initialJobProgress: AdminUserJobProgressPayload | null;
  todayIso: string;
  exams?: StaffExamRow[];
}

interface AdminSessionRow {
  session_id: string;
  exam_id: number;
  job_short_title: string;
  mode: string;
  status: string;
  title: string;
  total_questions: number;
  started_at: string;
  percentage: number | null;
  final_score: number | null;
  max_score: number | null;
  duration_seconds: number | null;
}

interface ForensicSessionDetail {
  session: Record<string, unknown>;
  attempt: Record<string, unknown> | null;
  items: Array<{
    seq_no: number;
    mcq_id: number;
    subject_name: string;
    question: string;
    selected_option: string | null;
    first_selected_option: string | null;
    answer_changes: number;
    correct_option: string;
    is_correct: boolean | null;
    confidence: string | null;
    is_marked: boolean;
    time_spent_ms: number;
  }>;
}

export function AdminUser360Workspace({
  whoami,
  user360,
  initialJobProgress,
  todayIso,
  exams = [],
}: AdminUser360WorkspaceProps) {
  const router = useRouter();
  const {
    profile,
    enrollments,
    entitlements,
    reports_filed,
    recent_audit_trail,
    login_stats,
    recent_user_activity = [],
    recent_notifications = [],
    profile_change_requests = [],
  } = user360;

  const [notifyModalOpen, setNotifyModalOpen] = useState(false);
  const [notifyFeedback, setNotifyFeedback] = useState<string | null>(null);
  const [resolveChangeTarget, setResolveChangeTarget] =
    useState<ResolveTarget | null>(null);
  const pendingChangeCount = profile_change_requests.filter(
    (r) => r.status === "pending"
  ).length;

  const [activeTab, setActiveTab] = useState<"progress" | "sessions" | "records">(
    "progress"
  );
  const [selectedExamId, setSelectedExamId] = useState<number | null>(
    initialJobProgress?.job.exam_id ?? enrollments[0]?.exam_id ?? null
  );
  const [jobProgress, setJobProgress] =
    useState<AdminUserJobProgressPayload | null>(initialJobProgress);
  const [loadingJob, setLoadingJob] = useState(false);

  const [sessions, setSessions] = useState<AdminSessionRow[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [sessionsLoading, setSessionsLoading] = useState(false);

  const [forensic, setForensic] = useState<ForensicSessionDetail | null>(null);
  const [forensicLoading, setForensicLoading] = useState(false);

  // Governance modal state
  const [accessModalOpen, setAccessModalOpen] = useState(false);
  const [resetPasswordOpen, setResetPasswordOpen] = useState(false);
  const [govAction, setGovAction] = useState<
    "role" | "status" | "reset" | null
  >(null);
  const [govRole, setGovRole] = useState<AppRole>(profile.role);
  const [govStatus, setGovStatus] = useState<"active" | "suspended" | "deleted">(
    profile.status === "suspended" ? "active" : "suspended"
  );
  const [govExamId, setGovExamId] = useState<number>(
    enrollments[0]?.exam_id ?? 1
  );
  const [govReason, setGovReason] = useState("");
  const [govBusy, setGovBusy] = useState(false);
  const [govError, setGovError] = useState<string | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);
  const examReqSeqRef = useRef(0);

  async function selectExam(examId: number) {
    const seq = ++examReqSeqRef.current;
    setSelectedExamId(examId);
    setLoadingJob(true);
    setViewError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc(
        "admin_get_user_job_progress",
        {
          p_user_id: profile.id,
          p_exam_id: examId,
        }
      );
      if (seq !== examReqSeqRef.current) return;
      if (rpcErr) {
        setViewError(formatAppError(rpcErr, "Could not load candidate job progress."));
        return;
      }
      if (data) setJobProgress(data as AdminUserJobProgressPayload);
    } catch (err) {
      if (seq === examReqSeqRef.current) {
        setViewError(formatAppError(err, "Could not load candidate job progress."));
      }
    } finally {
      if (seq === examReqSeqRef.current) {
        setLoadingJob(false);
      }
    }
  }

  async function openSessionsTab() {
    setActiveTab("sessions");
    if (sessionsLoaded) return;
    setSessionsLoading(true);
    setViewError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc(
        "admin_list_user_sessions",
        {
          p_user_id: profile.id,
          p_exam_id: null,
          p_mode: null,
          p_limit: 50,
          p_offset: 0,
        }
      );
      if (rpcErr) {
        setViewError(formatAppError(rpcErr, "Could not load candidate sessions."));
        return;
      }
      const payload = data as { sessions?: AdminSessionRow[] };
      setSessions(Array.isArray(payload?.sessions) ? payload.sessions : []);
      setSessionsLoaded(true);
    } catch (err) {
      setViewError(formatAppError(err, "Could not load candidate sessions."));
    } finally {
      setSessionsLoading(false);
    }
  }

  async function inspectSession(sessionId: string) {
    setForensicLoading(true);
    setViewError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc(
        "admin_get_session_detail",
        {
          p_session_id: sessionId,
        }
      );
      if (rpcErr) {
        setViewError(formatAppError(rpcErr, "Could not load forensic session paper."));
        return;
      }
      if (data) setForensic(data as ForensicSessionDetail);
    } catch (err) {
      setViewError(formatAppError(err, "Could not load forensic session paper."));
    } finally {
      setForensicLoading(false);
    }
  }

  async function executeGovernance() {
    if (!govReason.trim()) {
      setGovError("Audit reason is mandatory for all governance actions.");
      return;
    }
    setGovBusy(true);
    setGovError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      if (govAction === "role") {
        const { error } = await supabase.rpc("admin_set_user_role", {
          p_target_user_id: profile.id,
          p_new_role: govRole,
          p_reason: govReason.trim(),
        });
        if (error) throw new Error(error.message);
      } else if (govAction === "status") {
        const { error } = await supabase.rpc("admin_set_user_status", {
          p_target_user_id: profile.id,
          p_new_status: govStatus,
          p_reason: govReason.trim(),
        });
        if (error) throw new Error(error.message);
      } else if (govAction === "reset") {
        const { error } = await supabase.rpc("admin_reset_user_job_progress", {
          p_target_user_id: profile.id,
          p_exam_id: govExamId,
          p_reason: govReason.trim(),
        });
        if (error) throw new Error(error.message);
      }

      setGovAction(null);
      setGovReason("");
      router.refresh();
    } catch (err) {
      setGovError(
        err instanceof Error ? err.message : "Governance action failed."
      );
    } finally {
      setGovBusy(false);
    }
  }

  return (
    <div className="space-y-6 text-admin">
      {/* Breadcrumb */}
      <Link
        href="/admin/users"
        className="inline-block text-caption font-ui font-semibold text-lapis hover:underline"
      >
        ← Back to Users Directory
      </Link>

      {/* Case-File Header */}
      <section className="sheet-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-display-m text-ink">
                {profile.full_name || profile.username}
              </h1>
              <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-mono uppercase">
                {profile.role}
              </span>
              <span
                className={`px-2 py-0.5 rounded-xs border text-caption font-mono uppercase ${
                  profile.status === "active"
                    ? "border-sabz-border bg-sabz-tint text-sabz"
                    : "border-sindoor-border bg-sindoor-tint text-sindoor"
                }`}
              >
                {profile.status}
              </span>
              {pendingChangeCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab("records")}
                  className="px-2 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink text-caption font-mono uppercase cursor-pointer hover:underline"
                >
                  {pendingChangeCount} Profile Change Request
                </button>
              )}
            </div>
            <p className="text-caption font-mono text-ink-soft">
              @{profile.username} · {profile.email} · {profile.phone || "No phone"}{" "}
              · {profile.city} · Streak {profile.streak_days}d (best{" "}
              {profile.longest_streak_days}d)
            </p>
            {login_stats && (
              <p className="text-caption font-mono text-ink-soft">
                Logins: <strong className="text-ink">{login_stats.logins_7d}</strong> (7d) ·{" "}
                <strong className="text-ink">{login_stats.logins_30d}</strong> (30d) ·{" "}
                Last login:{" "}
                <strong className="text-ink">
                  {login_stats.last_login_at
                    ? login_stats.last_login_at.slice(0, 16).replace("T", " ")
                    : "Never"}
                </strong>{" "}
                {login_stats.last_ip ? `(${login_stats.last_ip}) ` : ""}·{" "}
                {login_stats.total_events} tracked actions
              </p>
            )}
            <p className="text-caption font-mono text-ink-muted">
              UUID: {profile.id}
            </p>
          </div>

          {/* Governance Actions (Superadmin only) */}
          {whoami.is_superadmin && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="lapis"
                size="sm"
                onClick={() => setNotifyModalOpen(true)}
              >
                Send Notification
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setAccessModalOpen(true)}
              >
                Grant / Free Access
              </Button>
              {profile.role !== "superadmin" && profile.id !== whoami.user_id && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setResetPasswordOpen(true)}
                >
                  Set Temp Password
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setGovError(null);
                  setGovReason("");
                  setGovRole(profile.role);
                  setGovAction("role");
                }}
              >
                Change Role
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setGovError(null);
                  setGovReason("");
                  setGovStatus(
                    profile.status === "suspended" ? "active" : "suspended"
                  );
                  setGovAction("status");
                }}
              >
                {profile.status === "suspended" ? "Reactivate" : "Suspend"}
              </Button>
              {enrollments.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setGovError(null);
                    setGovReason("");
                    setGovAction("reset");
                  }}
                >
                  Reset Job
                </Button>
              )}
            </div>
          )}
        </div>
        {notifyFeedback && (
          <p
            role="status"
            className="text-caption font-ui font-semibold text-sabz"
          >
            {notifyFeedback}
          </p>
        )}
      </section>

      {/* Main Inspector Tabs */}
      <div className="flex items-center gap-1 border-b border-rule">
        <button
          type="button"
          onClick={() => setActiveTab("progress")}
          className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 cursor-pointer ${
            activeTab === "progress"
              ? "border-turmeric text-ink"
              : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          Job Progress Mirror ({enrollments.length})
        </button>
        <button
          type="button"
          onClick={() => void openSessionsTab()}
          className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 cursor-pointer ${
            activeTab === "sessions"
              ? "border-turmeric text-ink"
              : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          Sessions &amp; Forensic Papers
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("records")}
          className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 cursor-pointer ${
            activeTab === "records"
              ? "border-turmeric text-ink"
              : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          Passes, Reports &amp; Audit (
          {entitlements.length +
            reports_filed.length +
            profile_change_requests.length}
          )
        </button>
      </div>

      {viewError && (
        <div
          role="alert"
          className="rounded-sm border border-sindoor-border bg-sindoor-tint px-4 py-2.5 text-caption font-ui text-sindoor font-medium flex items-center justify-between"
        >
          <span>{viewError}</span>
          <button
            type="button"
            onClick={() => setViewError(null)}
            className="cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Tab 1: Exact Candidate Dashboard Mirror + Admin Diagnostics */}
      {activeTab === "progress" && (
        <div className="space-y-5">
          {enrollments.length === 0 ? (
            <div className="sheet-card p-6 text-ui text-ink-soft">
              This account has not enrolled in any job tracks yet.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {enrollments.map((en) => (
                  <button
                    key={en.exam_id}
                    type="button"
                    onClick={() => void selectExam(en.exam_id)}
                    className={`px-3 py-1.5 rounded-sm border text-caption font-mono cursor-pointer ${
                      selectedExamId === en.exam_id
                        ? "border-lapis bg-lapis text-on-lapis font-semibold"
                        : "border-rule bg-sheet text-ink-soft hover:text-ink"
                    }`}
                  >
                    {en.short_title} · {en.roll_number} ({Math.round(Number(en.readiness_score))}%)
                    {en.status !== "active" ? ` · ${en.status}` : ""}
                  </button>
                ))}
              </div>

              {loadingJob ? (
                <div className="h-72 rounded-md bg-sheet border border-rule" />
              ) : jobProgress ? (
                <div className="space-y-6">
                  {/* Admin Diagnostic Behavior Strip */}
                  <section className="sheet-card p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                    <div>
                      <span className="block text-caption font-ui uppercase text-ink-muted">
                        Avg Answer Time
                      </span>
                      <span className="text-num font-semibold text-ink">
                        {jobProgress.admin_diagnostics.behavior.avg_answer_time_sec}s
                      </span>
                    </div>
                    <div>
                      <span className="block text-caption font-ui uppercase text-ink-muted">
                        Tagged Guesses
                      </span>
                      <span className="text-num font-semibold text-turmeric-ink">
                        {jobProgress.admin_diagnostics.behavior.guess_tagged_count}
                      </span>
                    </div>
                    <div>
                      <span className="block text-caption font-ui uppercase text-ink-muted">
                        Changed → Wrong
                      </span>
                      <span className="text-num font-semibold text-sindoor">
                        {jobProgress.admin_diagnostics.behavior.changed_to_wrong}
                      </span>
                    </div>
                    <div>
                      <span className="block text-caption font-ui uppercase text-ink-muted">
                        Changed → Right
                      </span>
                      <span className="text-num font-semibold text-sabz">
                        {jobProgress.admin_diagnostics.behavior.changed_to_correct}
                      </span>
                    </div>
                  </section>

                  {/* Exact Shared Candidate Progress Dashboard (Read-Only!) */}
                  <JobProgressDashboard
                    progress={jobProgress}
                    todayIso={todayIso}
                    readOnly
                  />

                  {/* Top 15 Weakest MCQs */}
                  {jobProgress.admin_diagnostics.weakest_mcqs.length > 0 && (
                    <section className="sheet-card overflow-hidden">
                      <div className="px-4 py-3 border-b border-rule bg-sunk">
                        <h3 className="text-ui font-ui font-semibold text-ink">
                          Most-Failed MCQs in {jobProgress.job.short_title}
                        </h3>
                      </div>
                      <div className="divide-y divide-rule">
                        {jobProgress.admin_diagnostics.weakest_mcqs.map((m) => (
                          <div
                            key={m.mcq_id}
                            className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <span className="text-caption font-mono text-ink-muted mr-2">
                                #{m.mcq_id} · {m.subject_name}
                              </span>
                              <p className="text-ui font-read text-ink truncate">
                                {m.question}
                              </p>
                            </div>
                            <span className="text-caption font-mono text-sindoor shrink-0">
                              {m.times_wrong} wrong / {m.times_attempted} tries (
                              {m.state})
                            </span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              ) : null}
            </>
          )}
        </div>
      )}

      {/* Tab 2: Sessions & Forensic Drilldown */}
      {activeTab === "sessions" && (
        <div className="space-y-4">
          {sessionsLoading ? (
            <div className="h-48 rounded-md bg-sheet border border-rule" />
          ) : sessions.length === 0 ? (
            <div className="sheet-card p-6 text-ui text-ink-soft">
              No sessions recorded for this candidate yet.
            </div>
          ) : (
            <div className="sheet-card overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                    <th className="py-2.5 px-4">Started</th>
                    <th className="py-2.5 px-3">Job</th>
                    <th className="py-2.5 px-3">Paper</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Score</th>
                    <th className="py-2.5 px-4 text-right">Forensic</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {sessions.map((s) => (
                    <tr key={s.session_id} className="hover:bg-paper-hover">
                      <td className="py-2.5 px-4 text-caption font-mono text-ink-soft whitespace-nowrap">
                        {s.started_at.slice(0, 16).replace("T", " ")}
                      </td>
                      <td className="py-2.5 px-3 text-caption font-ui">
                        {s.job_short_title}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-ink">
                        {s.title} ({s.total_questions}Q)
                      </td>
                      <td className="py-2.5 px-3 text-caption font-mono uppercase">
                        {s.status}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {s.percentage !== null
                          ? `${Number(s.percentage).toFixed(1)}%`
                          : "—"}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => void inspectSession(s.session_id)}
                          disabled={forensicLoading}
                          className="text-caption font-ui font-semibold text-lapis hover:underline cursor-pointer"
                        >
                          Inspect Paper →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {forensic && (
            <section className="sheet-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-rule pb-3">
                <div>
                  <h3 className="text-ui font-ui font-semibold text-ink">
                    Forensic Question-by-Question Log (
                    {String(forensic.session.title ?? "")})
                  </h3>
                  <p className="text-caption font-mono text-ink-muted">
                    Session ID: {String(forensic.session.id ?? "")}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setForensic(null)}
                >
                  Close ✕
                </Button>
              </div>

              <div className="overflow-x-auto max-h-96 overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                      <th className="py-2 px-2">Q#</th>
                      <th className="py-2 px-2">Subject</th>
                      <th className="py-2 px-2">Stem</th>
                      <th className="py-2 px-2">Pick / Key</th>
                      <th className="py-2 px-2 text-right">Changes</th>
                      <th className="py-2 px-2 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule text-caption">
                    {forensic.items.map((it) => (
                      <tr key={it.seq_no}>
                        <td className="py-2 px-2 font-mono">{it.seq_no}</td>
                        <td className="py-2 px-2 whitespace-nowrap">
                          {it.subject_name}
                        </td>
                        <td className="py-2 px-2 max-w-md truncate font-read">
                          {it.question}
                        </td>
                        <td className="py-2 px-2 font-mono whitespace-nowrap">
                          <span
                            className={
                              it.selected_option === null
                                ? "text-ink-muted"
                                : it.is_correct
                                  ? "text-sabz font-semibold"
                                  : "text-sindoor font-semibold"
                            }
                          >
                            {it.selected_option ?? "—"}
                          </span>{" "}
                          / {it.correct_option}
                        </td>
                        <td className="py-2 px-2 text-right font-mono">
                          {it.answer_changes}
                        </td>
                        <td className="py-2 px-2 text-right font-mono">
                          {Math.round((it.time_spent_ms || 0) / 1000)}s
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Tab 3: Logins, Activity, Entitlements, Reports & Audit Trail */}
      {activeTab === "records" && (
        <div className="space-y-5">
          {/* Login & Activity Logins Section */}
          <section className="sheet-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2">
              <h3 className="text-ui font-semibold text-ink">
                User Login &amp; Activity History ({recent_user_activity.length})
              </h3>
              <Link
                href="/admin/audit"
                className="text-caption font-ui font-semibold text-lapis hover:underline"
              >
                Open Full Interest Telemetry →
              </Link>
            </div>
            {recent_user_activity.length === 0 ? (
              <p className="text-caption text-ink-muted">No login or activity events recorded yet.</p>
            ) : (
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                      <th className="py-2 px-3">Timestamp</th>
                      <th className="py-2 px-3">Action</th>
                      <th className="py-2 px-3">IP Address</th>
                      <th className="py-2 px-3">Details / Path</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule text-caption">
                    {recent_user_activity.map((ev) => (
                      <tr key={ev.id}>
                        <td className="py-2 px-3 font-mono text-ink-muted whitespace-nowrap">
                          {ev.created_at.slice(0, 16).replace("T", " ")}
                        </td>
                        <td className="py-2 px-3 font-mono font-semibold text-lapis uppercase whitespace-nowrap">
                          {ev.event_type.replace("_", " ")}
                        </td>
                        <td className="py-2 px-3 font-mono text-ink-soft whitespace-nowrap">
                          {ev.ip_address || "—"}
                        </td>
                        <td className="py-2 px-3">
                          {ev.path && <code className="mr-2 text-ink-soft">{ev.path}</code>}
                          {ev.metadata && Object.keys(ev.metadata).length > 0 && (
                            <code className="text-ink-muted break-all">
                              {JSON.stringify(ev.metadata)}
                            </code>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Direct Notifications Sent */}
          <section className="sheet-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2">
              <h3 className="text-ui font-semibold text-ink">
                Notifications Delivered to Account ({recent_notifications.length})
              </h3>
              {whoami.is_superadmin && (
                <button
                  type="button"
                  onClick={() => setNotifyModalOpen(true)}
                  className="text-caption font-ui font-semibold text-lapis hover:underline cursor-pointer"
                >
                  + Send Notification
                </button>
              )}
            </div>
            {recent_notifications.length === 0 ? (
              <p className="text-caption text-ink-muted">
                No direct or trigger notifications delivered to this user yet.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                      <th className="py-2 px-3">Sent</th>
                      <th className="py-2 px-3">Category / Priority</th>
                      <th className="py-2 px-3">Title &amp; Message</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule text-caption">
                    {recent_notifications.map((n) => (
                      <tr key={n.id}>
                        <td className="py-2 px-3 font-mono text-ink-muted whitespace-nowrap">
                          {n.created_at.slice(0, 16).replace("T", " ")}
                        </td>
                        <td className="py-2 px-3 font-mono whitespace-nowrap">
                          <span className="uppercase font-semibold text-ink">
                            {n.kind}
                          </span>{" "}
                          <span className="text-ink-muted">({n.priority})</span>
                        </td>
                        <td className="py-2 px-3 max-w-md">
                          <div className="font-semibold text-ink">{n.title}</div>
                          {n.body && (
                            <p className="text-ink-soft line-clamp-2">{n.body}</p>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono whitespace-nowrap">
                          {n.is_dismissed ? (
                            <span className="text-ink-muted">Dismissed</span>
                          ) : n.clicked_at ? (
                            <span className="text-sabz font-semibold">
                              Clicked
                            </span>
                          ) : n.is_read ? (
                            <span className="text-sabz">Read</span>
                          ) : (
                            <span className="text-turmeric-ink font-semibold">
                              Unread
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="sheet-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2">
              <h3 className="text-ui font-semibold text-ink">
                Profile Change Requests ({profile_change_requests.length})
              </h3>
              {pendingChangeCount > 0 && (
                <span className="px-2 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink text-caption font-mono">
                  {pendingChangeCount} pending
                </span>
              )}
            </div>
            {profile_change_requests.length === 0 ? (
              <p className="text-caption text-ink-muted">
                No identity change requests submitted by this candidate.
              </p>
            ) : (
              <div className="space-y-3">
                {profile_change_requests.map((req) => (
                  <div
                    key={req.id}
                    className="p-3 rounded-sm border border-rule bg-paper space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-caption font-mono">
                        <span className="font-semibold text-ink">
                          Request #{req.id}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-xs border uppercase ${
                            req.status === "pending"
                              ? "border-turmeric-border bg-turmeric-tint text-turmeric-ink"
                              : req.status === "approved"
                                ? "border-sabz-border bg-sabz-tint text-sabz"
                                : "border-sindoor-border bg-sindoor-tint text-sindoor"
                          }`}
                        >
                          {req.status}
                        </span>
                        <span className="text-ink-muted">
                          {req.created_at.slice(0, 16).replace("T", " ")} UTC
                        </span>
                      </div>
                      {whoami.is_superadmin && req.status === "pending" && (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="lapis"
                            size="sm"
                            onClick={() =>
                              setResolveChangeTarget({
                                id: req.id,
                                username: profile.username,
                                decision: "approved",
                              })
                            }
                          >
                            Approve &amp; Update
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setResolveChangeTarget({
                                id: req.id,
                                username: profile.username,
                                decision: "rejected",
                              })
                            }
                          >
                            Decline
                          </Button>
                        </div>
                      )}
                    </div>
                    <ProfileChangeDiffList
                      request={req}
                      current={{
                        full_name: profile.full_name,
                        username: profile.username,
                        email: profile.email,
                        phone: profile.phone,
                        city: profile.city,
                      }}
                    />
                    <div className="text-caption text-ink-soft">
                      <span className="font-mono uppercase text-ink-muted">
                        Reason:{" "}
                      </span>
                      <span className="text-ink">{req.reason}</span>
                      {req.admin_note && (
                        <span className="ml-2 font-mono text-ink-muted">
                          · Admin note: &ldquo;{req.admin_note}&rdquo;
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <section className="sheet-card p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-rule pb-2">
              <h3 className="text-ui font-semibold text-ink">
                Entitlements ({entitlements.length})
              </h3>
              {whoami.is_superadmin && (
                <button
                  type="button"
                  onClick={() => setAccessModalOpen(true)}
                  className="text-caption font-ui font-semibold text-lapis hover:underline"
                >
                  Manage Passes
                </button>
              )}
            </div>
            {entitlements.length === 0 ? (
              <p className="text-caption text-ink-muted">Free plan only.</p>
            ) : (
              <ul className="divide-y divide-rule text-caption font-mono">
                {entitlements.map((e) => {
                  const isFree =
                    e.access_kind === "free_grant" || e.amount_pkr === 0;
                  const kindLabel =
                    e.access_kind === "scholarship"
                      ? "SCHOLARSHIP"
                      : isFree
                        ? "FREE ACCESS"
                        : `PAID · PKR ${e.amount_pkr}`;
                  return (
                    <li key={e.id} className="py-2 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink uppercase">
                          {e.plan} ({e.status})
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded-sm border text-caption font-semibold ${
                            isFree || e.access_kind === "scholarship"
                              ? "border-sabz-border bg-sabz-tint text-sabz"
                              : "border-lapis-border bg-lapis-tint text-lapis"
                          }`}
                        >
                          {kindLabel}
                        </span>
                      </div>
                      <div className="text-ink-muted">
                        Until {e.valid_until.slice(0, 10)} · {e.provider}
                      </div>
                      {e.notes && <div className="font-ui">{e.notes}</div>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="sheet-card p-4 space-y-3">
            <h3 className="text-ui font-semibold text-ink border-b border-rule pb-2">
              Reports Filed ({reports_filed.length})
            </h3>
            {reports_filed.length === 0 ? (
              <p className="text-caption text-ink-muted">No MCQ reports filed.</p>
            ) : (
              <ul className="divide-y divide-rule text-caption">
                {reports_filed.map((r) => (
                  <li key={r.report_id} className="py-2 space-y-0.5">
                    <div className="font-mono font-semibold text-ink">
                      MCQ #{r.mcq_id} · {r.reason} ({r.status})
                    </div>
                    {r.details && (
                      <p className="text-ink-soft">{r.details}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="sheet-card p-4 space-y-3">
            <h3 className="text-ui font-semibold text-ink border-b border-rule pb-2">
              Staff Audit Trail ({recent_audit_trail.length})
            </h3>
            {recent_audit_trail.length === 0 ? (
              <p className="text-caption text-ink-muted">No audit entries.</p>
            ) : (
              <ul className="divide-y divide-rule text-caption font-mono">
                {recent_audit_trail.map((a) => (
                  <li key={a.id} className="py-2 space-y-0.5">
                    <div className="font-semibold text-ink">
                      {a.action}{" "}
                      <span className="text-ink-muted font-normal">
                        by @{a.actor_name ?? "staff"}
                      </span>
                    </div>
                    {a.reason && (
                      <div className="font-ui text-ink-soft">{a.reason}</div>
                    )}
                    <div className="text-ink-muted">
                      {a.created_at.slice(0, 16).replace("T", " ")}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          </div>
        </div>
      )}

      {/* Audited Governance Modal */}
      <ConfirmDialog
        open={govAction !== null}
        onClose={() => {
          if (!govBusy) setGovAction(null);
        }}
        title={
          govAction === "role"
            ? "Change Account Role"
            : govAction === "status"
              ? `${govStatus === "suspended" ? "Suspend" : "Reactivate"} Account`
              : "Reset User Job Progress"
        }
        description="Every governance mutation writes an immutable entry to admin_audit_log."
      >
        <div className="space-y-3.5">
          {govAction === "role" && (
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                New Role
              </label>
              <select
                value={govRole}
                onChange={(e) => setGovRole(e.target.value as AppRole)}
                className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-mono text-ink"
              >
                <option value="candidate">candidate</option>
                <option value="moderator">moderator</option>
                <option value="support">support</option>
                <option value="superadmin">superadmin</option>
              </select>
            </div>
          )}

          {govAction === "reset" && (
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Target Job Track
              </label>
              <select
                value={govExamId}
                onChange={(e) => setGovExamId(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
              >
                {enrollments.map((en) => (
                  <option key={en.exam_id} value={en.exam_id}>
                    {en.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Mandatory Audit Reason
            </label>
            <textarea
              rows={2}
              value={govReason}
              onChange={(e) => setGovReason(e.target.value)}
              placeholder="Ticket ID or concise justification..."
              className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
            />
          </div>

          {govError && (
            <p role="alert" className="text-caption text-sindoor">
              {govError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-rule">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setGovAction(null)}
              disabled={govBusy}
            >
              Cancel
            </Button>
            <Button
              variant="lapis"
              size="sm"
              onClick={executeGovernance}
              disabled={govBusy}
            >
              {govBusy ? "Applying..." : "Confirm & Log Action"}
            </Button>
          </div>
        </div>
      </ConfirmDialog>

      <ManageUserAccessModal
        open={accessModalOpen}
        onClose={() => setAccessModalOpen(false)}
        targetUser={{
          user_id: profile.id,
          username: profile.username,
          full_name: profile.full_name,
          email: profile.email,
        }}
        exams={exams}
        activePasses={entitlements}
        onUpdated={(msg) => {
          setNotifyFeedback(msg);
          router.refresh();
        }}
      />

      <ResetUserPasswordModal
        open={resetPasswordOpen}
        onClose={() => setResetPasswordOpen(false)}
        targetUser={{
          id: profile.id,
          username: profile.username,
          email: profile.email,
        }}
        onReset={(msg) => {
          setNotifyFeedback(msg);
          router.refresh();
        }}
      />

      <SendUserNotificationModal
        open={notifyModalOpen}
        onClose={() => setNotifyModalOpen(false)}
        targetUser={{
          id: profile.id,
          username: profile.username,
          full_name: profile.full_name,
          email: profile.email,
        }}
        examOptions={enrollments.map((en) => ({
          exam_id: en.exam_id,
          short_title: en.short_title,
          slug: en.slug,
        }))}
        onSent={(msg) => {
          setNotifyFeedback(msg);
          router.refresh();
        }}
      />

      <ResolveProfileChangeDialog
        target={resolveChangeTarget}
        onClose={() => setResolveChangeTarget(null)}
        onResolved={(msg) => {
          setResolveChangeTarget(null);
          setNotifyFeedback(msg);
          router.refresh();
        }}
      />
    </div>
  );
}
