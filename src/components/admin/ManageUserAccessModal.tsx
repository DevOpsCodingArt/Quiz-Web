"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import type { StaffExamRow } from "@/lib/types/admin";

export interface AccessTargetUser {
  user_id: string;
  username: string;
  full_name: string;
  email: string;
}

export interface ActiveEntitlementSummary {
  id: number;
  exam_id: number | null;
  plan: string;
  status: string;
  valid_until: string;
  amount_pkr: number;
  access_kind?: "paid" | "free_grant" | "scholarship";
  notes: string;
}

interface ManageUserAccessModalProps {
  open: boolean;
  onClose: () => void;
  targetUser: AccessTargetUser | null;
  exams: StaffExamRow[];
  activePasses?: ActiveEntitlementSummary[];
  onUpdated: (message: string) => void;
}

const DURATION_OPTIONS = [
  { days: 30, label: "30 Days" },
  { days: 90, label: "90 Days" },
  { days: 180, label: "6 Months" },
  { days: 365, label: "1 Year" },
  { days: 36500, label: "Lifetime" },
] as const;

export function ManageUserAccessModal({
  open,
  onClose,
  targetUser,
  exams,
  activePasses = [],
  onUpdated,
}: ManageUserAccessModalProps) {
  const [accessKind, setAccessKind] = useState<
    "free_grant" | "paid" | "scholarship"
  >("free_grant");
  const [scope, setScope] = useState<"all_access" | "jobs">("all_access");
  const firstPublished = exams.find((e) => e.is_published);
  const [selectedExamIds, setSelectedExamIds] = useState<number[]>(
    firstPublished ? [firstPublished.id] : []
  );
  const [validDays, setValidDays] = useState<number>(90);
  const [amountPkr, setAmountPkr] = useState<number>(1000);
  const [paymentRef, setPaymentRef] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [revokingId, setRevokingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!targetUser) return null;

  const activeOnly = activePasses.filter((p) => p.status === "active");

  function toggleExam(id: number) {
    setSelectedExamIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleGrant(e: React.FormEvent) {
    e.preventDefault();
    if (!targetUser) return;
    if (!reason.trim()) {
      setError("Enter a short audit reason (e.g. Free scholarship, Fee paid).");
      return;
    }
    if (scope === "jobs" && selectedExamIds.length === 0) {
      setError("Select at least one job track.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("admin_grant_access_bundle", {
        p_payload: {
          target_user_id: targetUser.user_id,
          access_kind: accessKind,
          scope,
          exam_ids: scope === "jobs" ? selectedExamIds : [],
          valid_days: validDays,
          amount_pkr: accessKind === "paid" ? amountPkr : 0,
          payment_ref: paymentRef.trim(),
          reason: reason.trim(),
        },
      });
      if (rpcErr) throw new Error(rpcErr.message);

      setReason("");
      setPaymentRef("");
      onUpdated(
        accessKind === "paid"
          ? `Paid access activated for @${targetUser.username}.`
          : `Complimentary free full access granted to @${targetUser.username}.`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not grant access.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(entId: number) {
    setRevokingId(entId);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("admin_revoke_entitlement", {
        p_entitlement_id: entId,
        p_reason: reason.trim() || "Revoked by administrator",
      });
      if (rpcErr) throw new Error(rpcErr.message);
      onUpdated(`Pass #${entId} revoked for @${targetUser?.username}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not revoke pass.");
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onClose={() => {
        if (!busy && revokingId === null) onClose();
      }}
      title={`Manage Access · @${targetUser.username}`}
      description={`${targetUser.full_name || targetUser.username} · ${targetUser.email}`}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        {activeOnly.length > 0 && (
          <div className="space-y-1.5">
            <span className="block text-caption font-mono uppercase text-ink-muted">
              Active Passes ({activeOnly.length})
            </span>
            <ul className="divide-y divide-rule border border-rule rounded-sm bg-sunk">
              {activeOnly.map((ent) => (
                <li
                  key={ent.id}
                  className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-caption"
                >
                  <div>
                    <span className="font-mono font-semibold text-ink uppercase">
                      {ent.plan.replace("_", " ")} ·{" "}
                      {ent.access_kind === "free_grant" ||
                      ent.amount_pkr === 0
                        ? "FREE ACCESS"
                        : `PKR ${ent.amount_pkr}`}
                    </span>
                    <span className="block font-mono text-ink-muted">
                      Until {ent.valid_until.slice(0, 10)}
                      {ent.exam_id ? ` · Job #${ent.exam_id}` : " · All Jobs"}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={revokingId === ent.id}
                    onClick={() => void handleRevoke(ent.id)}
                  >
                    {revokingId === ent.id ? "Revoking..." : "Revoke"}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <form onSubmit={handleGrant} className="space-y-3">
          <div>
            <span className="block text-caption font-semibold uppercase text-ink-soft mb-1.5">
              Access Type
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { k: "free_grant", label: "Free Access (0 PKR)" },
                  { k: "scholarship", label: "Scholarship (0 PKR)" },
                  { k: "paid", label: "Paid Pass" },
                ] as const
              ).map((t) => (
                <button
                  key={t.k}
                  type="button"
                  onClick={() => setAccessKind(t.k)}
                  className={`px-2.5 py-2 rounded-sm border text-caption font-ui font-medium cursor-pointer ${
                    accessKind === t.k
                      ? "border-lapis bg-lapis-tint text-lapis"
                      : "border-rule bg-paper text-ink-soft hover:bg-paper-hover"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Job Scope
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setScope("all_access")}
                  className={`flex-1 h-9 rounded-sm border text-caption font-ui cursor-pointer ${
                    scope === "all_access"
                      ? "border-lapis bg-lapis text-on-lapis"
                      : "border-rule bg-paper text-ink-soft"
                  }`}
                >
                  All Jobs
                </button>
                <button
                  type="button"
                  onClick={() => setScope("jobs")}
                  className={`flex-1 h-9 rounded-sm border text-caption font-ui cursor-pointer ${
                    scope === "jobs"
                      ? "border-lapis bg-lapis text-on-lapis"
                      : "border-rule bg-paper text-ink-soft"
                  }`}
                >
                  Specific Job(s)
                </button>
              </div>
            </div>

            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Duration
              </label>
              <select
                value={validDays}
                onChange={(e) => setValidDays(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              >
                {DURATION_OPTIONS.map((opt) => (
                  <option key={opt.days} value={opt.days}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {scope === "jobs" && (
            <div className="flex flex-wrap gap-1.5">
              {exams.map((ex) => {
                const on = selectedExamIds.includes(ex.id);
                return (
                  <button
                    key={ex.id}
                    type="button"
                    disabled={!ex.is_published}
                    title={!ex.is_published ? "Publish job first" : undefined}
                    onClick={() => toggleExam(ex.id)}
                    className={`px-2.5 py-1 rounded-xs border text-caption font-mono ${
                      !ex.is_published
                        ? "border-rule bg-paper text-ink-muted opacity-50 cursor-not-allowed"
                        : on
                          ? "border-sabz-border bg-sabz-tint text-sabz font-semibold cursor-pointer"
                          : "border-rule bg-sunk text-ink-soft cursor-pointer"
                    }`}
                  >
                    {on ? "✓ " : ""}
                    {ex.short_title}
                    {!ex.is_published ? " [Draft]" : ""}
                  </button>
                );
              })}
            </div>
          )}

          {accessKind === "paid" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-caption text-ink-soft mb-1">
                  Amount (PKR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={amountPkr}
                  onChange={(e) =>
                    setAmountPkr(Math.max(0, Number(e.target.value) || 0))
                  }
                  className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper font-mono text-caption"
                />
              </div>
              <div>
                <label className="block text-caption text-ink-soft mb-1">
                  Payment Ref (optional)
                </label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="Receipt / Bank TXN"
                  className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Reason (Required for Audit Log)
            </label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                accessKind === "paid"
                  ? "Fee verified / Cash receipt #"
                  : "Free promotional unlock / Beta tester / Scholarship"
              }
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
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
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" variant="lapis" size="sm" disabled={busy}>
              {busy
                ? "Activating..."
                : accessKind === "paid"
                  ? "Activate Paid Pass"
                  : "Grant Free Access"}
            </Button>
          </div>
        </form>
      </div>
    </ConfirmDialog>
  );
}
