"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  AdminJobAccessRequestRow,
  JobAccessRequestStatus,
} from "@/lib/types/admin";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";

interface JobAccessRequestsPanelProps {
  initialItems: AdminJobAccessRequestRow[];
  initialTotal: number;
  initialPendingCount: number;
  onPendingCountChange: (count: number) => void;
  onResolved: () => void;
}

const STATUS_BADGE: Record<JobAccessRequestStatus, string> = {
  pending: "border-turmeric-border bg-turmeric-tint text-turmeric-ink",
  approved: "border-sabz-border bg-sabz-tint text-sabz",
  rejected: "border-sindoor-border bg-sindoor-tint text-sindoor",
  cancelled: "border-rule bg-sunk text-ink-muted",
};

const VALIDITY_OPTIONS = [
  { days: 30, label: "30 Days" },
  { days: 90, label: "90 Days" },
  { days: 365, label: "1 Year" },
  { days: 36500, label: "Lifetime" },
] as const;

export function JobAccessRequestsPanel({
  initialItems,
  initialTotal,
  initialPendingCount,
  onPendingCountChange,
  onResolved,
}: JobAccessRequestsPanelProps) {
  const [statusFilter, setStatusFilter] = useState<string>("pending");
  const [items, setItems] = useState<AdminJobAccessRequestRow[]>(initialItems);
  const [total, setTotal] = useState<number>(initialTotal);
  const [pendingCount, setPendingCount] = useState<number>(initialPendingCount);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [activeReq, setActiveReq] = useState<AdminJobAccessRequestRow | null>(
    null
  );
  const [decision, setDecision] = useState<"approved" | "rejected">("approved");
  const [accessKind, setAccessKind] = useState<
    "paid" | "free_grant" | "scholarship"
  >("paid");
  const [validDays, setValidDays] = useState<number>(90);
  const [amountPkr, setAmountPkr] = useState<number>(0);
  const [paymentRef, setPaymentRef] = useState<string>("");
  const [adminNote, setAdminNote] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const loadRequests = useCallback(
    async (nextStatus: string) => {
      setLoading(true);
      setError(null);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: rpcErr } = await supabase.rpc(
          "admin_list_job_access_requests",
          {
            p_status: nextStatus,
            p_exam_id: null,
            p_limit: 50,
            p_offset: 0,
          }
        );
        if (rpcErr) throw new Error(rpcErr.message);
        const payload = (data ?? {}) as {
          total?: number;
          pending_count?: number;
          items?: AdminJobAccessRequestRow[];
        };
        const nextPending = payload.pending_count ?? 0;
        setItems(Array.isArray(payload.items) ? payload.items : []);
        setTotal(payload.total ?? 0);
        setPendingCount(nextPending);
        onPendingCountChange(nextPending);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Could not load job access requests."
        );
      } finally {
        setLoading(false);
      }
    },
    [onPendingCountChange]
  );

  function openModal(
    req: AdminJobAccessRequestRow,
    nextDecision: "approved" | "rejected"
  ) {
    setActiveReq(req);
    setDecision(nextDecision);
    setAccessKind("paid");
    setValidDays(90);
    setAmountPkr(req.amount_pkr || req.exam_price_pkr || 0);
    setPaymentRef(req.payment_ref || "");
    setAdminNote("");
    setError(null);
  }

  async function handleConfirmDecision(e: React.FormEvent) {
    e.preventDefault();
    if (!activeReq) return;
    if (decision === "rejected" && !adminNote.trim()) {
      setError("Enter a short reason before declining this request.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc(
        "admin_resolve_job_access_request",
        {
          p_request_id: activeReq.id,
          p_decision: decision,
          p_access_kind: accessKind,
          p_valid_days: validDays,
          p_amount_pkr: accessKind === "paid" ? amountPkr : 0,
          p_payment_ref: paymentRef.trim(),
          p_admin_note: adminNote.trim(),
        }
      );
      if (rpcErr) throw new Error(rpcErr.message);

      setBanner(
        decision === "approved"
          ? `Approved ${activeReq.exam_short_title} access for @${activeReq.username}.`
          : `Declined ${activeReq.exam_short_title} request from @${activeReq.username}.`
      );
      setActiveReq(null);
      await loadRequests(statusFilter);
      onResolved();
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(["pending", "approved", "rejected", "all"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                void loadRequests(st);
              }}
              className={`px-3 py-1.5 rounded-sm border text-caption font-mono uppercase cursor-pointer ${
                statusFilter === st
                  ? "border-lapis bg-lapis text-on-lapis font-semibold"
                  : "border-rule bg-paper text-ink-soft hover:text-ink"
              }`}
            >
              {st === "pending" ? `Pending (${pendingCount})` : st}
            </button>
          ))}
        </div>
        <span className="text-caption font-mono text-ink-muted">
          {loading ? "Refreshing..." : `${total} requests`}
        </span>
      </div>

      {banner && (
        <div className="rounded-sm border border-sabz-border bg-sabz-tint px-4 py-2.5 text-caption text-sabz flex items-center justify-between">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="cursor-pointer font-mono"
          >
            ✕
          </button>
        </div>
      )}

      {error && !activeReq && (
        <div
          role="alert"
          className="rounded-sm border border-sindoor-border bg-sindoor-tint px-4 py-2.5 text-caption text-sindoor"
        >
          {error}
        </div>
      )}

      {items.length === 0 ? (
        <JaaliEmptyState
          title="No Job Access Requests"
          description="When candidates request access to another job track or submit a payment reference, it will appear here for approval."
        />
      ) : (
        <div className="space-y-3">
          {items.map((req) => (
            <div
              key={req.id}
              className="sheet-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-xs border text-caption font-mono uppercase font-semibold ${STATUS_BADGE[req.status]}`}
                  >
                    {req.status}
                  </span>
                  <span className="text-ui font-ui font-semibold text-ink">
                    {req.exam_title}
                  </span>
                  <span className="text-caption font-mono text-ink-muted">
                    #{req.id}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption font-ui text-ink-soft">
                  <Link
                    href={`/admin/users/${req.user_id}`}
                    className="font-semibold text-lapis hover:underline"
                  >
                    {req.full_name || req.username} (@{req.username})
                  </Link>
                  <span>·</span>
                  <span className="font-mono">{req.email}</span>
                  {req.phone && (
                    <>
                      <span>·</span>
                      <span className="font-mono">{req.phone}</span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption font-mono text-ink-muted">
                  <span>Amount: PKR {req.amount_pkr}</span>
                  {req.payment_method && (
                    <span>Method: {req.payment_method}</span>
                  )}
                  {req.payment_ref && <span>Ref: {req.payment_ref}</span>}
                  <span>
                    Requested: {new Date(req.created_at).toLocaleString()}
                  </span>
                </div>

                {req.candidate_note && (
                  <p className="text-caption font-read text-ink-soft">
                    Candidate note: &ldquo;{req.candidate_note}&rdquo;
                  </p>
                )}
                {req.admin_note && (
                  <p className="text-caption font-read text-ink-muted">
                    Admin note: {req.admin_note}
                  </p>
                )}
              </div>

              {req.status === "pending" && (
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="lapis"
                    size="sm"
                    onClick={() => openModal(req, "approved")}
                  >
                    Approve &amp; Unlock
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openModal(req, "rejected")}
                  >
                    Decline
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(activeReq)}
        onClose={() => {
          if (!busy) setActiveReq(null);
        }}
        title={
          decision === "approved"
            ? `Approve ${activeReq?.exam_short_title ?? "Job"} Access`
            : `Decline ${activeReq?.exam_short_title ?? "Job"} Request`
        }
        description={
          activeReq
            ? `Candidate: ${activeReq.full_name || activeReq.username} (@${activeReq.username})`
            : ""
        }
      >
        <form onSubmit={handleConfirmDecision} className="space-y-4">
          {decision === "approved" && (
            <>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { k: "paid", label: "Paid Pass" },
                    { k: "free_grant", label: "Free Grant" },
                    { k: "scholarship", label: "Scholarship" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.k}
                    type="button"
                    onClick={() => setAccessKind(opt.k)}
                    className={`px-3 py-1.5 rounded-sm border text-caption font-ui cursor-pointer ${
                      accessKind === opt.k
                        ? "border-lapis bg-lapis text-on-lapis font-semibold"
                        : "border-rule bg-paper text-ink-soft"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {VALIDITY_OPTIONS.map((v) => (
                  <button
                    key={v.days}
                    type="button"
                    onClick={() => setValidDays(v.days)}
                    className={`px-2.5 py-1 rounded-xs border text-caption font-mono cursor-pointer ${
                      validDays === v.days
                        ? "border-turmeric bg-turmeric-tint text-turmeric-ink font-semibold"
                        : "border-rule bg-paper text-ink-muted"
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>

              {accessKind === "paid" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-caption text-ink-soft mb-1">
                      Verified Amount (PKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={amountPkr}
                      onChange={(e) =>
                        setAmountPkr(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono text-caption text-ink"
                    />
                  </div>
                  <div>
                    <label className="block text-caption text-ink-soft mb-1">
                      Payment Reference
                    </label>
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="JazzCash / Bank Txn ID"
                      className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption text-ink"
                    />
                  </div>
                </div>
              )}
            </>
          )}

          <div>
            <label className="block text-caption text-ink-soft mb-1">
              {decision === "approved"
                ? "Audit Note (optional)"
                : "Rejection Reason (required)"}
            </label>
            <textarea
              rows={2}
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
              placeholder={
                decision === "approved"
                  ? "Payment verified via bank statement"
                  : "Payment reference could not be verified"
              }
              className="w-full p-2.5 rounded-sm border border-rule bg-paper text-caption text-ink"
            />
          </div>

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
              disabled={busy}
              onClick={() => setActiveReq(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="lapis" size="sm" disabled={busy}>
              {busy
                ? "Saving..."
                : decision === "approved"
                  ? "Approve & Grant Job"
                  : "Confirm Decline"}
            </Button>
          </div>
        </form>
      </ConfirmDialog>
    </div>
  );
}
