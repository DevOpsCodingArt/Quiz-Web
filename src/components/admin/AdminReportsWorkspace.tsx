"use client";

import { useCallback, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import type { AdminWhoAmI } from "@/lib/types/admin";
import { AdminMcqSubnav } from "@/components/admin/AdminMcqSubnav";
import { FixMcqKeyModal } from "@/components/admin/FixMcqKeyModal";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";
import { Button } from "@/components/ui/Button";

export interface StaffReportRow {
  report_id: number;
  mcq_id: number;
  exam_id: number;
  job_short_title: string;
  subject_name: string;
  reason: string;
  details: string;
  is_auto_flagged: boolean;
  status: "open" | "resolved" | "dismissed";
  resolution_note: string;
  created_at: string;
  reporter_username: string | null;
  question: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_option: string;
}

interface AdminReportsWorkspaceProps {
  whoami: AdminWhoAmI;
  initialReports: StaffReportRow[];
  initialTotal: number;
}

export function AdminReportsWorkspace({
  whoami,
  initialReports,
  initialTotal,
}: AdminReportsWorkspaceProps) {
  const [status, setStatus] = useState<"open" | "resolved" | "dismissed">("open");
  const [reports, setReports] = useState<StaffReportRow[]>(initialReports);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fixTarget, setFixTarget] = useState<StaffReportRow | null>(null);

  const loadReports = useCallback(
    async (nextStatus: "open" | "resolved" | "dismissed") => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: rpcErr } = await supabase.rpc("staff_list_reports", {
          p_status: nextStatus,
          p_exam_id: null,
          p_limit: 50,
          p_offset: 0,
        });
        if (rpcErr) {
          setErrorMsg(formatAppError(rpcErr, "Could not load MCQ reports."));
          return;
        }
        const payload = (data ?? {}) as {
          total?: number;
          reports?: StaffReportRow[];
        };
        setTotal(payload.total ?? 0);
        setReports(Array.isArray(payload.reports) ? payload.reports : []);
      } catch (err) {
        setErrorMsg(formatAppError(err, "Could not load MCQ reports."));
      } finally {
        setLoading(false);
      }
    },
    []
  );

  async function resolveReport(
    reportId: number,
    nextStatus: "resolved" | "dismissed"
  ) {
    setErrorMsg(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("staff_resolve_report", {
        p_report_id: reportId,
        p_status: nextStatus,
        p_resolution_note:
          nextStatus === "resolved"
            ? "Reviewed and verified by content team."
            : "Dismissed after verification.",
      });
      if (error) {
        setErrorMsg(formatAppError(error, "Could not update report status."));
        return;
      }
      setBanner(`Report #${reportId} marked ${nextStatus}.`);
      await loadReports(status);
    } catch (err) {
      setErrorMsg(formatAppError(err, "Could not update report status."));
    }
  }

  return (
    <div className="space-y-5 text-admin">
      <div>
        <h1 className="font-display text-display-m text-ink">
          MCQ Reports Triage
        </h1>
        <p className="text-caption font-mono text-ink-muted">
          {loading ? "Loading..." : `${total} ${status} report(s)`}
        </p>
      </div>

      <AdminMcqSubnav />

      {errorMsg && (
        <div
          role="alert"
          className="rounded-sm border border-sindoor-border bg-sindoor-tint px-4 py-2.5 text-caption font-ui text-sindoor font-medium flex items-center justify-between"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {banner && (
        <div className="rounded-sm border border-sabz-border bg-sabz-tint px-4 py-2.5 text-caption text-sabz font-medium flex justify-between">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
            ✕
          </button>
        </div>
      )}

      <div className="flex gap-1.5">
        {(["open", "resolved", "dismissed"] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => {
              setStatus(st);
              void loadReports(st);
            }}
            className={`px-3 py-1.5 rounded-xs border text-caption font-mono uppercase cursor-pointer ${
              status === st
                ? "border-lapis bg-lapis text-on-lapis font-semibold"
                : "border-rule bg-sheet text-ink-soft"
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {reports.length === 0 ? (
        <JaaliEmptyState
          title={`No ${status} MCQ reports`}
          description="Candidate reports and psychometric auto-flags appear here."
        />
      ) : (
        <div className="space-y-3">
          {reports.map((r) => (
            <article key={r.report_id} className="sheet-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-caption font-mono">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink">
                    Report #{r.report_id} · MCQ #{r.mcq_id}
                  </span>
                  <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk">
                    {r.job_short_title} · {r.subject_name}
                  </span>
                  <span className="px-2 py-0.5 rounded-xs border border-sindoor-border bg-sindoor-tint text-sindoor uppercase">
                    {r.reason}
                  </span>
                  {r.is_auto_flagged && (
                    <span className="px-2 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink uppercase font-semibold">
                      Auto-Flagged
                    </span>
                  )}
                </div>
                <span className="text-ink-muted">
                  @{r.reporter_username ?? "system"} · {r.created_at.slice(0, 10)}
                </span>
              </div>

              {r.details && (
                <p className="text-ui font-ui text-ink bg-sunk border border-rule rounded-sm px-3 py-2">
                  &ldquo;{r.details}&rdquo;
                </p>
              )}

              <div className="space-y-1.5 text-caption">
                <p className="font-read text-ui text-ink font-medium">
                  {r.question}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 font-mono text-ink-soft">
                  <div>A) {r.option_a}</div>
                  <div>B) {r.option_b}</div>
                  <div>C) {r.option_c}</div>
                  <div>D) {r.option_d}</div>
                </div>
                <p className="font-mono text-lapis font-semibold">
                  Current Key: Option {r.correct_option}
                </p>
              </div>

              {r.status === "open" && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-rule">
                  {whoami.is_superadmin && (
                    <Button
                      variant="turmeric"
                      size="sm"
                      onClick={() => setFixTarget(r)}
                    >
                      Fix Answer Key &amp; Auto-Regrade
                    </Button>
                  )}
                  <Button
                    variant="lapis"
                    size="sm"
                    onClick={() => void resolveReport(r.report_id, "resolved")}
                  >
                    Mark Resolved
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void resolveReport(r.report_id, "dismissed")}
                  >
                    Dismiss
                  </Button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <FixMcqKeyModal
        mcq={fixTarget}
        onClose={() => setFixTarget(null)}
        onFixed={(res) => {
          setBanner(
            `Key corrected to ${res.new_correct_option} — re-graded ${res.regraded_users} candidate(s) & closed open reports.`
          );
          void loadReports(status);
        }}
      />
    </div>
  );
}
