"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";

interface FixMcqKeyModalProps {
  mcq: {
    mcq_id: number;
    question: string;
    correct_option: string;
  } | null;
  onClose: () => void;
  onFixed: (result: {
    regraded_users: number;
    regraded_attempts: number;
    new_correct_option: string;
  }) => void;
}

export function FixMcqKeyModal({
  mcq,
  onClose,
  onFixed,
}: FixMcqKeyModalProps) {
  const [newKey, setNewKey] = useState<string>(mcq?.correct_option || "A");
  const [reason, setReason] = useState("");
  const [newWhy, setNewWhy] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!mcq) return null;

  async function handleFix() {
    if (!mcq) return;
    if (!reason.trim()) {
      setError("Audit reason is mandatory when correcting an answer key.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc("admin_fix_mcq_key", {
        p_mcq_id: mcq.mcq_id,
        p_new_correct_option: newKey,
        p_reason: reason.trim(),
        p_new_why_md: newWhy.trim() || null,
        p_new_extra_md: null,
      });
      if (rpcErr || !data) throw new Error(rpcErr?.message || "Re-grade failed.");
      onFixed({
        regraded_users: Number(data.regraded_users ?? 0),
        regraded_attempts: Number(data.regraded_attempts ?? 0),
        new_correct_option: String(data.new_correct_option ?? newKey),
      });
      setReason("");
      setNewWhy("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not fix answer key.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ConfirmDialog
      open={Boolean(mcq)}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={`Fix Answer Key & Retro-Regrade · MCQ #${mcq.mcq_id}`}
      description="Atomically updates the canonical key, re-grades historical attempts, recalculates mastery, notifies affected candidates, and resolves open reports."
    >
      <div className="space-y-3.5">
        <p className="text-caption font-read text-ink bg-sunk border border-rule rounded-sm p-2.5">
          {mcq.question}
        </p>

        <div className="flex items-center gap-3">
          <label className="text-caption font-semibold uppercase text-ink-soft">
            Current: <span className="font-mono">{mcq.correct_option}</span> →
            New Key:
          </label>
          <select
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            className="h-9 px-3 rounded-sm border border-rule bg-paper font-mono text-ui"
          >
            {["A", "B", "C", "D", "E"].map((opt) => (
              <option key={opt} value={opt}>
                Option {opt}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
            Official Source / Reason (Required)
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Verified against PPSC 2024 official key"
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption"
          />
        </div>

        <div>
          <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
            Updated &quot;Why&quot; Explanation (Optional)
          </label>
          <textarea
            rows={2}
            value={newWhy}
            onChange={(e) => setNewWhy(e.target.value)}
            placeholder="Leave blank to keep existing explanation..."
            className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-caption font-read"
          />
        </div>

        {error && (
          <p role="alert" className="text-caption text-sindoor">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-rule">
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="turmeric"
            size="sm"
            onClick={handleFix}
            disabled={saving}
          >
            {saving ? "Re-grading..." : "Fix Key & Re-Grade All"}
          </Button>
        </div>
      </div>
    </ConfirmDialog>
  );
}
