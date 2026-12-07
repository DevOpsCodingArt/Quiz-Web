"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  AUDIENCE_LABEL,
  NOTIFICATION_KIND_LABEL,
  formatNotifTimePkt,
  priorityBadgeClass,
  type AdminCampaignRow,
  type NotificationPriority,
} from "@/lib/types/notifications";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";

interface NotificationCampaignsLedgerProps {
  campaigns: AdminCampaignRow[];
  total: number;
  loading: boolean;
  page: number;
  pageSize: number;
  audienceFilter: string;
  statusFilter: string;
  onFilterChange: (opts: { audience: string; status: string; page: number }) => void;
  onCampaignUpdated: (feedback: string) => void;
}

function statusPillClass(status: AdminCampaignRow["effective_status"]): string {
  if (status === "sent") return "border-sabz-border bg-sabz-tint text-sabz";
  if (status === "scheduled")
    return "border-lapis-border bg-lapis-tint text-lapis";
  if (status === "paused")
    return "border-turmeric-border bg-turmeric-tint text-turmeric-ink";
  return "border-rule bg-sunk text-ink-muted";
}

export function NotificationCampaignsLedger({
  campaigns,
  total,
  loading,
  page,
  pageSize,
  audienceFilter,
  statusFilter,
  onFilterChange,
  onCampaignUpdated,
}: NotificationCampaignsLedgerProps) {
  const [editing, setEditing] = useState<AdminCampaignRow | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editPriority, setEditPriority] =
    useState<NotificationPriority>("normal");
  const [editUrl, setEditUrl] = useState("");
  const [editLabel, setEditLabel] = useState("");
  const [editPinned, setEditPinned] = useState(false);
  const [editStatus, setEditStatus] = useState<"sent" | "paused" | "archived">(
    "sent"
  );
  const [editReason, setEditReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  function openEditModal(row: AdminCampaignRow) {
    setEditing(row);
    setEditTitle(row.title);
    setEditBody(row.body);
    setEditPriority(row.priority);
    setEditUrl(row.action_url);
    setEditLabel(row.action_label);
    setEditPinned(row.is_pinned_banner);
    setEditStatus(row.status);
    setEditReason("");
    setEditError(null);
  }

  async function handleSaveEdit() {
    if (!editing) return;
    if (editTitle.trim().length < 2) {
      setEditError("Title must be at least 2 characters.");
      return;
    }

    setBusy(true);
    setEditError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc(
        "admin_update_notification_campaign",
        {
          p_campaign_id: editing.id,
          p_patch: {
            title: editTitle.trim(),
            body: editBody.trim(),
            priority: editPriority,
            action_url: editUrl.trim(),
            action_label: editLabel.trim(),
            is_pinned_banner: editPinned,
            status: editStatus,
          },
          p_reason: editReason.trim() || `Updated campaign #${editing.id}`,
        }
      );
      if (error) throw new Error(error.message);

      const savedId = editing.id;
      setEditing(null);
      onCampaignUpdated(
        `Campaign #${savedId} updated (status: ${editStatus}).`
      );
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Failed to update campaign."
      );
    } finally {
      setBusy(false);
    }
  }

  async function quickToggleStatus(
    row: AdminCampaignRow,
    nextStatus: "sent" | "paused" | "archived"
  ) {
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc(
        "admin_update_notification_campaign",
        {
          p_campaign_id: row.id,
          p_patch: { status: nextStatus },
          p_reason: `Quick transition to ${nextStatus}`,
        }
      );
      if (!error) {
        onCampaignUpdated(`Campaign #${row.id} set to ${nextStatus}.`);
      }
    } finally {
      setBusy(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      <div className="sheet-card p-3.5 flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter campaigns by audience"
          value={audienceFilter}
          onChange={(e) =>
            onFilterChange({
              audience: e.target.value,
              status: statusFilter,
              page: 0,
            })
          }
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
        >
          <option value="">All Audiences</option>
          {Object.entries(AUDIENCE_LABEL).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter campaigns by status"
          value={statusFilter}
          onChange={(e) =>
            onFilterChange({
              audience: audienceFilter,
              status: e.target.value,
              page: 0,
            })
          }
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
        >
          <option value="">All States</option>
          <option value="sent">Sent / Active</option>
          <option value="scheduled">Scheduled</option>
          <option value="paused">Paused</option>
          <option value="expired">Expired</option>
          <option value="archived">Archived</option>
        </select>

        <span className="ml-auto text-caption font-mono text-ink-muted">
          {loading ? "Refreshing..." : `${total} campaigns`}
        </span>
      </div>

      {campaigns.length === 0 ? (
        <JaaliEmptyState
          title="No Notifications Dispatched Yet"
          description="Use the Compose & Broadcast tab to send your first direct message or platform-wide update."
        />
      ) : (
        <div className="sheet-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                <th className="py-2.5 px-4">Sent (PKT)</th>
                <th className="py-2.5 px-3">Message / Update</th>
                <th className="py-2.5 px-3">Audience</th>
                <th className="py-2.5 px-3">State</th>
                <th className="py-2.5 px-3 text-right">Reach / Read</th>
                <th className="py-2.5 px-3 text-right">Clicks / Dismiss</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule font-ui">
              {campaigns.map((c) => {
                const readPct =
                  c.sent_count > 0
                    ? Math.round((c.read_count / c.sent_count) * 100)
                    : 0;
                return (
                  <tr
                    key={c.id}
                    className="hover:bg-paper-hover transition-colors align-top"
                  >
                    <td className="py-2.5 px-4 font-mono text-caption text-ink-soft whitespace-nowrap">
                      <div>#{c.id}</div>
                      <div>{formatNotifTimePkt(c.starts_at)}</div>
                      {c.sender_username && (
                        <div className="text-ink-muted">@{c.sender_username}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 max-w-md">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span
                          className={`px-1.5 py-0.5 rounded-xs border text-caption font-mono uppercase ${priorityBadgeClass(c.priority)}`}
                        >
                          {NOTIFICATION_KIND_LABEL[c.kind] ?? c.kind}
                        </span>
                        {c.is_pinned_banner && (
                          <span className="px-1.5 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink text-caption font-mono uppercase">
                            Pinned Banner
                          </span>
                        )}
                        {c.job_announcement_id && (
                          <span className="px-1.5 py-0.5 rounded-xs border border-lapis-border bg-lapis-tint text-lapis text-caption font-mono uppercase">
                            Job Notice
                          </span>
                        )}
                      </div>
                      <div className="font-semibold text-ink">{c.title}</div>
                      {c.body && (
                        <p className="text-caption font-read text-ink-soft line-clamp-2 mt-0.5">
                          {c.body}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-caption font-mono text-ink-soft whitespace-nowrap">
                      <div className="font-semibold text-ink">
                        {AUDIENCE_LABEL[c.audience_type]}
                      </div>
                      {c.exam_short_title && (
                        <div className="text-ink-muted">{c.exam_short_title}</div>
                      )}
                      {c.target_users.length > 0 && (
                        <div className="text-ink-muted">
                          {c.target_users.slice(0, 2).map((u) => `@${u.username}`).join(", ")}
                          {c.target_users.length > 2
                            ? ` +${c.target_users.length - 2}`
                            : ""}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-xs border text-caption font-mono uppercase font-semibold ${statusPillClass(c.effective_status)}`}
                      >
                        {c.effective_status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono mono-condensed whitespace-nowrap">
                      <div className="font-semibold text-ink">
                        {c.read_count} / {c.sent_count}
                      </div>
                      <div className="text-caption text-ink-muted">
                        {readPct}% read
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono mono-condensed whitespace-nowrap text-caption text-ink-soft">
                      <div>{c.clicked_count} clicks</div>
                      <div>{c.dismissed_count} dismissed</div>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(c)}
                        className="text-caption font-semibold text-lapis hover:underline cursor-pointer"
                      >
                        Edit Update
                      </button>
                      {c.status === "sent" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void quickToggleStatus(c, "paused")}
                          className="text-caption font-semibold text-turmeric-ink hover:underline cursor-pointer"
                        >
                          Pause
                        </button>
                      ) : c.status === "paused" ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void quickToggleStatus(c, "sent")}
                          className="text-caption font-semibold text-sabz hover:underline cursor-pointer"
                        >
                          Resume
                        </button>
                      ) : null}
                      {c.status !== "archived" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void quickToggleStatus(c, "archived")}
                          className="text-caption font-semibold text-sindoor hover:underline cursor-pointer"
                        >
                          Archive
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0 || loading}
            onClick={() =>
              onFilterChange({
                audience: audienceFilter,
                status: statusFilter,
                page: Math.max(0, page - 1),
              })
            }
          >
            ← Prev
          </Button>
          <span className="text-caption font-mono text-ink-muted">
            Page {page + 1} / {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page + 1 >= totalPages || loading}
            onClick={() =>
              onFilterChange({
                audience: audienceFilter,
                status: statusFilter,
                page: page + 1,
              })
            }
          >
            Next →
          </Button>
        </div>
      )}

      {/* Edit / Follow-up Update Modal */}
      <ConfirmDialog
        open={editing !== null}
        onClose={() => {
          if (!busy) setEditing(null);
        }}
        title={editing ? `Edit Campaign #${editing.id}` : "Edit Campaign"}
        description="Updates propagate immediately across active banners, notification popovers, and linked Job Hub notices."
      >
        <div className="space-y-3.5 text-admin">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Priority
              </label>
              <select
                value={editPriority}
                onChange={(e) =>
                  setEditPriority(e.target.value as NotificationPriority)
                }
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
              >
                <option value="normal">Normal</option>
                <option value="important">Important</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Campaign State
              </label>
              <select
                value={editStatus}
                onChange={(e) =>
                  setEditStatus(e.target.value as typeof editStatus)
                }
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              >
                <option value="sent">sent</option>
                <option value="paused">paused</option>
                <option value="archived">archived</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Headline
            </label>
            <input
              type="text"
              maxLength={160}
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
            />
          </div>

          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Updated Message Body
            </label>
            <textarea
              rows={3}
              maxLength={2000}
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-ui font-read text-ink"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Action URL
              </label>
              <input
                type="text"
                value={editUrl}
                onChange={(e) => setEditUrl(e.target.value)}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
            </div>
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Action Label
              </label>
              <input
                type="text"
                maxLength={40}
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-caption font-ui text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={editPinned}
              onChange={(e) => setEditPinned(e.target.checked)}
              className="accent-lapis"
            />
            <span>Pin top Gazette banner</span>
          </label>

          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Audit Reason (optional)
            </label>
            <input
              type="text"
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="e.g. Updated exam date or fixed typo"
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
            />
          </div>

          {editError && (
            <p role="alert" className="text-caption text-sindoor">
              {editError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-rule">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setEditing(null)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button
              variant="lapis"
              size="sm"
              onClick={handleSaveEdit}
              disabled={busy}
            >
              {busy ? "Saving..." : "Save Update"}
            </Button>
          </div>
        </div>
      </ConfirmDialog>
    </div>
  );
}
