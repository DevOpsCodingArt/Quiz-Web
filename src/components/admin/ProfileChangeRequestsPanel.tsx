"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  AdminProfileChangeRequestRow,
  AdminProfileChangeRequestsPayload,
  ProfileChangeRequestStatus,
} from "@/lib/types/admin";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";

export interface ProfileChangeFieldsShape {
  requested_full_name: string | null;
  requested_username: string | null;
  requested_email: string | null;
  requested_phone: string | null;
  requested_city: string | null;
}

export interface CurrentProfileFieldsShape {
  full_name?: string | null;
  username?: string | null;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
}

export function ProfileChangeDiffList({
  request,
  current,
}: {
  request: ProfileChangeFieldsShape;
  current?: CurrentProfileFieldsShape;
}) {
  const entries: Array<{
    label: string;
    oldVal: string | null | undefined;
    newVal: string | null;
  }> = [
    {
      label: "Full Name",
      oldVal: current?.full_name,
      newVal: request.requested_full_name,
    },
    {
      label: "Username",
      oldVal: current?.username ? `@${current.username}` : current?.username,
      newVal: request.requested_username
        ? `@${request.requested_username}`
        : null,
    },
    {
      label: "Email",
      oldVal: current?.email,
      newVal: request.requested_email,
    },
    {
      label: "Phone",
      oldVal: current?.phone,
      newVal: request.requested_phone,
    },
    {
      label: "City",
      oldVal: current?.city,
      newVal: request.requested_city,
    },
  ];

  const changed = entries.filter((e) => e.newVal !== null);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
      {changed.map((item) => (
        <div
          key={item.label}
          className="px-2.5 py-2 rounded-sm border border-rule bg-sunk text-caption space-y-0.5"
        >
          <div className="font-mono uppercase text-ink-muted">
            {item.label}
          </div>
          <div className="font-mono text-ink break-all">
            {item.oldVal !== undefined ? (
              <>
                <span className="text-ink-muted line-through mr-1.5">
                  {item.oldVal || "—"}
                </span>
                <span className="font-semibold text-lapis">→ {item.newVal}</span>
              </>
            ) : (
              <span className="font-semibold text-lapis">{item.newVal}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export interface ResolveTarget {
  id: number;
  username: string;
  decision: "approved" | "rejected";
}

function ResolveProfileChangeForm({
  target,
  onClose,
  onResolved,
}: {
  target: ResolveTarget;
  onClose: () => void;
  onResolved: (msg: string) => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitDecision() {
    setBusy(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcError } = await supabase.rpc(
        "admin_resolve_profile_change_request",
        {
          p_request_id: target.id,
          p_decision: target.decision,
          p_admin_note: note.trim(),
        }
      );
      if (rpcError) throw new Error(rpcError.message);

      onResolved(
        target.decision === "approved"
          ? `Approved profile change request #${target.id} for @${target.username}. Candidate notified.`
          : `Declined profile change request #${target.id} for @${target.username}. Candidate notified.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not resolve request."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label
          htmlFor="resolve-profile-note"
          className="block text-caption font-ui font-medium text-ink"
        >
          Admin Note (optional — shared in audit log &amp; candidate notice)
        </label>
        <textarea
          id="resolve-profile-note"
          rows={3}
          maxLength={400}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={
            target.decision === "approved"
              ? "Verified identity details and applied update."
              : "Explain why this change was declined..."
          }
          className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
        />
      </div>

      {error && (
        <p role="alert" className="text-caption text-sindoor">
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2 pt-2 border-t border-rule">
        <Button
          variant="outline"
          size="sm"
          onClick={onClose}
          disabled={busy}
        >
          Cancel
        </Button>
        <Button
          variant="lapis"
          size="sm"
          onClick={submitDecision}
          disabled={busy}
        >
          {busy
            ? "Saving..."
            : target.decision === "approved"
              ? "Approve & Apply Change"
              : "Decline Request"}
        </Button>
      </div>
    </div>
  );
}

export function ResolveProfileChangeDialog({
  target,
  onClose,
  onResolved,
}: {
  target: ResolveTarget | null;
  onClose: () => void;
  onResolved: (msg: string) => void;
}) {
  return (
    <ConfirmDialog
      open={target !== null}
      title={
        target?.decision === "approved"
          ? `Approve change for @${target.username}?`
          : `Decline change for @${target?.username ?? ""}?`
      }
      description={
        target?.decision === "approved"
          ? "Updates the candidate's locked profile fields (and login email if requested), logs to admin audit trail, and sends them a notification."
          : "Marks this request as rejected without editing profile fields and notifies the candidate."
      }
      onClose={onClose}
    >
      {target && (
        <ResolveProfileChangeForm
          key={`${target.id}-${target.decision}`}
          target={target}
          onClose={onClose}
          onResolved={onResolved}
        />
      )}
    </ConfirmDialog>
  );
}

const STATUS_BADGE_CLASSES: Record<ProfileChangeRequestStatus, string> = {
  pending: "border-turmeric-border bg-turmeric-tint text-turmeric-ink",
  approved: "border-sabz-border bg-sabz-tint text-sabz",
  rejected: "border-sindoor-border bg-sindoor-tint text-sindoor",
};

interface ProfileChangeRequestsPanelProps {
  initialRequests: AdminProfileChangeRequestRow[];
  initialTotal: number;
  initialPendingCount: number;
  onPendingCountChange?: (pendingCount: number) => void;
  onRequestResolved?: () => void;
}

export function ProfileChangeRequestsPanel({
  initialRequests,
  initialTotal,
  initialPendingCount,
  onPendingCountChange,
  onRequestResolved,
}: ProfileChangeRequestsPanelProps) {
  const [requests, setRequests] =
    useState<AdminProfileChangeRequestRow[]>(initialRequests);
  const [total, setTotal] = useState(initialTotal);
  const [pendingCount, setPendingCount] = useState(initialPendingCount);
  const [statusFilter, setStatusFilter] = useState<string>("pending");
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [resolveTarget, setResolveTarget] = useState<ResolveTarget | null>(null);

  const loadRequests = useCallback(
    async (nextStatus: string) => {
      setLoading(true);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error } = await supabase.rpc(
          "admin_list_profile_change_requests",
          {
            p_status: nextStatus === "all" ? null : nextStatus,
            p_limit: 40,
            p_offset: 0,
          }
        );
        if (!error && data) {
          const payload = data as AdminProfileChangeRequestsPayload;
          setRequests(Array.isArray(payload.requests) ? payload.requests : []);
          setTotal(payload.total ?? 0);
          setPendingCount(payload.pending_count ?? 0);
          onPendingCountChange?.(payload.pending_count ?? 0);
        }
      } finally {
        setLoading(false);
      }
    },
    [onPendingCountChange]
  );

  return (
    <div className="space-y-4">
      <section className="sheet-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: "pending", label: `Pending (${pendingCount})` },
              { key: "approved", label: "Approved" },
              { key: "rejected", label: "Rejected" },
              { key: "all", label: "All History" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setStatusFilter(tab.key);
                void loadRequests(tab.key);
              }}
              className={`h-8 px-3 rounded-sm border text-caption font-ui font-medium cursor-pointer transition-colors ${
                statusFilter === tab.key
                  ? "border-lapis bg-lapis-tint text-lapis"
                  : "border-rule bg-paper text-ink-soft hover:bg-paper-hover"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span className="text-caption font-mono text-ink-muted">
          {loading ? "Refreshing..." : `${total} requests`}
        </span>
      </section>

      {feedback && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-sm border border-lapis-border bg-lapis-tint text-ui text-lapis flex items-center justify-between gap-2"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-caption font-mono underline cursor-pointer"
          >
            Close
          </button>
        </div>
      )}

      {requests.length === 0 ? (
        <JaaliEmptyState
          title={
            statusFilter === "pending"
              ? "No pending profile change requests"
              : "No profile change requests found"
          }
          description="When candidates ask to update their Full Name, Username, Email, Phone, or City, requests appear here for superadmin approval."
        />
      ) : (
        <div className="space-y-3">
          {requests.map((req) => (
            <article key={req.id} className="sheet-card p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-rule pb-2.5">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/users/${req.user_id}`}
                      className="text-ui font-semibold text-lapis hover:underline"
                    >
                      {req.current_full_name || req.current_username}
                    </Link>
                    <span className="text-caption font-mono text-ink-muted">
                      @{req.current_username}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-xs border text-caption font-mono uppercase ${
                        STATUS_BADGE_CLASSES[req.status]
                      }`}
                    >
                      {req.status}
                    </span>
                  </div>
                  <p className="text-caption font-mono text-ink-muted">
                    Request #{req.id} · Submitted{" "}
                    {req.created_at.slice(0, 16).replace("T", " ")} UTC
                  </p>
                </div>

                {req.status === "pending" && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="lapis"
                      size="sm"
                      onClick={() =>
                        setResolveTarget({
                          id: req.id,
                          username: req.current_username,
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
                        setResolveTarget({
                          id: req.id,
                          username: req.current_username,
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
                  full_name: req.current_full_name,
                  username: req.current_username,
                  email: req.current_email,
                  phone: req.current_phone,
                  city: req.current_city,
                }}
              />

              <div className="text-caption text-ink-soft space-y-1">
                <div>
                  <span className="font-mono uppercase text-ink-muted">
                    Candidate Reason:{" "}
                  </span>
                  <span className="text-ink">{req.reason}</span>
                </div>
                {req.status !== "pending" && (
                  <div className="font-mono text-ink-muted">
                    Reviewed by{" "}
                    <span className="text-ink">
                      {req.reviewed_by_username
                        ? `@${req.reviewed_by_username}`
                        : "Superadmin"}
                    </span>
                    {req.reviewed_at
                      ? ` on ${req.reviewed_at.slice(0, 16).replace("T", " ")} UTC`
                      : ""}
                    {req.admin_note ? ` — "${req.admin_note}"` : ""}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <ResolveProfileChangeDialog
        target={resolveTarget}
        onClose={() => setResolveTarget(null)}
        onResolved={(msg) => {
          setResolveTarget(null);
          setFeedback(msg);
          void loadRequests(statusFilter);
          onRequestResolved?.();
        }}
      />
    </div>
  );
}
