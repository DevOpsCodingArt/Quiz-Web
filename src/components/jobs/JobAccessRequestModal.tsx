"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  CatalogJobStatusItem,
  JobAccessRequestSummary,
} from "@/lib/types/candidate";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";

interface JobAccessRequestModalProps {
  job: CatalogJobStatusItem | null;
  onClose: () => void;
  onSubmitted: (examId: number, request: JobAccessRequestSummary) => void;
}

const PAYMENT_METHODS = [
  "Bank Transfer",
  "JazzCash",
  "EasyPaisa",
  "Cash / Direct",
  "Need Payment Details",
] as const;

export function JobAccessRequestModal({
  job,
  onClose,
  onSubmitted,
}: JobAccessRequestModalProps) {
  const [paymentMethod, setPaymentMethod] = useState<string>("Bank Transfer");
  const [paymentRef, setPaymentRef] = useState("");
  const [amountPkr, setAmountPkr] = useState<number>(job?.access_price_pkr ?? 0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!job) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!job) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc("request_job_access", {
        p_exam_id: job.id,
        p_payment_method: paymentMethod,
        p_payment_ref: paymentRef.trim(),
        p_amount_pkr: Math.max(0, Math.round(amountPkr)),
        p_note: note.trim(),
      });
      if (rpcErr) {
        if (rpcErr.message.includes("pending_request_already_exists")) {
          throw new Error(
            "You already have a pending access request for this job."
          );
        }
        throw new Error(rpcErr.message);
      }

      onSubmitted(job.id, data as JobAccessRequestSummary);
      setPaymentRef("");
      setNote("");
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not submit job access request."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open={Boolean(job)}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={`Request Access · ${job.short_title}`}
      description="Submit your request (and payment reference if already paid). Once an administrator verifies payment, this job track will unlock automatically on your account."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3 rounded-sm border border-rule bg-sunk flex items-center justify-between text-caption font-mono">
          <span className="text-ink-soft">{job.title}</span>
          <span className="font-semibold text-lapis shrink-0 ml-2">
            {(job.access_price_pkr ?? 0) > 0
              ? `Fee: PKR ${job.access_price_pkr}`
              : "Admin Approval"}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="req-pay-method"
              className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
            >
              Payment Method
            </label>
            <select
              id="req-pay-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full h-10 px-3 rounded-sm border border-rule-strong bg-paper text-ui text-ink"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="req-amount-pkr"
              className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
            >
              Amount Paid (PKR)
            </label>
            <input
              id="req-amount-pkr"
              type="number"
              min={0}
              value={amountPkr}
              onChange={(e) =>
                setAmountPkr(Math.max(0, Number(e.target.value) || 0))
              }
              className="w-full h-10 px-3 rounded-sm border border-rule-strong bg-paper font-mono text-ui text-ink"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="req-pay-ref"
            className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
          >
            Transaction / Receipt Reference (optional)
          </label>
          <input
            id="req-pay-ref"
            type="text"
            maxLength={120}
            value={paymentRef}
            onChange={(e) => setPaymentRef(e.target.value)}
            placeholder="e.g. JazzCash TID, Bank Slip ID, or Sender Name"
            className="w-full h-10 px-3 rounded-sm border border-rule-strong bg-paper text-ui text-ink placeholder:text-ink-muted"
          />
        </div>

        <div>
          <label
            htmlFor="req-note"
            className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
          >
            Note for Administrator (optional)
          </label>
          <textarea
            id="req-note"
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Share any details to help verify your access quickly..."
            className="w-full p-2.5 rounded-sm border border-rule-strong bg-paper text-ui text-ink placeholder:text-ink-muted"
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
            {busy ? "Submitting..." : "Submit Access Request"}
          </Button>
        </div>
      </form>
    </ConfirmDialog>
  );
}
