"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  AdminCreatableKind,
  NotificationPriority,
} from "@/lib/types/notifications";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";

export interface QuickNotifyTarget {
  id: string;
  username: string;
  full_name: string;
  email: string;
}

interface SendUserNotificationModalProps {
  open: boolean;
  onClose: () => void;
  targetUser: QuickNotifyTarget | null;
  examOptions?: Array<{ exam_id: number; short_title: string; slug: string }>;
  onSent?: (summary: string) => void;
}

export function SendUserNotificationModal({
  open,
  onClose,
  targetUser,
  examOptions = [],
  onSent,
}: SendUserNotificationModalProps) {
  const [kind, setKind] = useState<AdminCreatableKind>("personal");
  const [priority, setPriority] = useState<NotificationPriority>("normal");
  const [examId, setExamId] = useState<number | "">("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [actionUrl, setActionUrl] = useState("");
  const [actionLabel, setActionLabel] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function resetForm() {
    setKind("personal");
    setPriority("normal");
    setExamId("");
    setTitle("");
    setBody("");
    setActionUrl("");
    setActionLabel("");
    setIsPinned(false);
    setIdemKey(crypto.randomUUID());
    setError(null);
  }

  async function handleSend() {
    if (!targetUser) return;
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 160) {
      setError("Title must be between 2 and 160 characters.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("admin_send_notification", {
        p_payload: {
          idempotency_key: idemKey,
          audience_type: "single",
          target_user_ids: [targetUser.id],
          exam_id: examId === "" ? null : examId,
          kind,
          priority,
          title: cleanTitle,
          body: body.trim(),
          action_url: actionUrl.trim(),
          action_label: actionLabel.trim(),
          is_pinned_banner: isPinned,
        },
      });
      if (rpcErr) throw new Error(rpcErr.message);

      resetForm();
      onSent?.(`Notification sent to @${targetUser.username}.`);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to send notification."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onClose={() => {
        if (!busy) {
          setError(null);
          onClose();
        }
      }}
      title={
        targetUser
          ? `Notify @${targetUser.username}`
          : "Send Direct Notification"
      }
      description={
        targetUser
          ? `Delivers directly to ${targetUser.full_name || targetUser.username} (${targetUser.email}) and logs to admin_audit_log.`
          : undefined
      }
    >
      <div className="space-y-3.5 text-admin">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="quick-notif-kind"
              className="block text-caption font-semibold uppercase text-ink-soft mb-1"
            >
              Category
            </label>
            <select
              id="quick-notif-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as AdminCreatableKind)}
              className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
            >
              <option value="personal">Personal Message</option>
              <option value="exam_alert">Exam Alert</option>
              <option value="product_update">Product Update</option>
              <option value="announcement">Announcement</option>
              <option value="system">System Notice</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="quick-notif-priority"
              className="block text-caption font-semibold uppercase text-ink-soft mb-1"
            >
              Priority
            </label>
            <select
              id="quick-notif-priority"
              value={priority}
              onChange={(e) =>
                setPriority(e.target.value as NotificationPriority)
              }
              className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
            >
              <option value="normal">Normal</option>
              <option value="important">Important</option>
              <option value="urgent">Urgent (Pins Banner)</option>
            </select>
          </div>
        </div>

        {examOptions.length > 0 && (
          <div>
            <label
              htmlFor="quick-notif-exam"
              className="block text-caption font-semibold uppercase text-ink-soft mb-1"
            >
              Job Context (optional)
            </label>
            <select
              id="quick-notif-exam"
              value={examId}
              onChange={(e) =>
                setExamId(e.target.value ? Number(e.target.value) : "")
              }
              className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
            >
              <option value="">General Account Notification</option>
              {examOptions.map((ex) => (
                <option key={ex.exam_id} value={ex.exam_id}>
                  {ex.short_title}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label
            htmlFor="quick-notif-title"
            className="block text-caption font-semibold uppercase text-ink-soft mb-1"
          >
            Subject / Title
          </label>
          <input
            id="quick-notif-title"
            type="text"
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Your PPSC mock issue has been fixed"
            className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
          />
        </div>

        <div>
          <label
            htmlFor="quick-notif-body"
            className="block text-caption font-semibold uppercase text-ink-soft mb-1"
          >
            Message Details
          </label>
          <textarea
            id="quick-notif-body"
            rows={3}
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write a clear update, next action, or explanation..."
            className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="quick-notif-url"
              className="block text-caption font-semibold uppercase text-ink-soft mb-1"
            >
              Action URL (optional)
            </label>
            <input
              id="quick-notif-url"
              type="text"
              value={actionUrl}
              onChange={(e) => setActionUrl(e.target.value)}
              placeholder="/my-jobs or https://..."
              className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
            />
          </div>

          <div>
            <label
              htmlFor="quick-notif-cta"
              className="block text-caption font-semibold uppercase text-ink-soft mb-1"
            >
              Button Label (optional)
            </label>
            <input
              id="quick-notif-cta"
              type="text"
              maxLength={40}
              value={actionLabel}
              onChange={(e) => setActionLabel(e.target.value)}
              placeholder="Open →"
              className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-caption font-ui text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={isPinned}
            onChange={(e) => setIsPinned(e.target.checked)}
            className="accent-lapis"
          />
          <span>Pin top Gazette notice banner until user dismisses it</span>
        </label>

        {error && (
          <p role="alert" className="text-caption text-sindoor">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-rule">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setError(null);
              onClose();
            }}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button
            variant="lapis"
            size="sm"
            onClick={handleSend}
            disabled={busy}
          >
            {busy ? "Sending..." : "Send Notification"}
          </Button>
        </div>
      </div>
    </ConfirmDialog>
  );
}
