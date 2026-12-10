"use client";

import { useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import {
  NOTIFICATION_KIND_LABEL,
  formatNotifTimePkt,
  isExternalHttpUrl,
  priorityBadgeClass,
  priorityLeftBorderClass,
  type MyNotificationsPayload,
  type NotificationFilterTab,
  type NotificationItem,
} from "@/lib/types/notifications";
import { Button } from "@/components/ui/Button";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";

interface CandidateNotificationsInboxProps {
  initialPayload: MyNotificationsPayload;
}

const FILTER_TABS: ReadonlyArray<{ k: NotificationFilterTab; l: string }> = [
  { k: "all", l: "All" },
  { k: "unread", l: "Unread" },
  { k: "updates", l: "Platform Updates" },
  { k: "exams", l: "Job & Exam Alerts" },
  { k: "personal", l: "Personal Messages" },
];

const PAGE_SIZE = 20;

export function CandidateNotificationsInbox({
  initialPayload,
}: CandidateNotificationsInboxProps) {
  const [filter, setFilter] = useState<NotificationFilterTab>("all");
  const [items, setItems] = useState<NotificationItem[]>(initialPayload.items);
  const [unreadCount, setUnreadCount] = useState(initialPayload.unread_count);
  const [total, setTotal] = useState(initialPayload.total);
  const [hasMore, setHasMore] = useState(initialPayload.has_more);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function fetchPage(
    nextFilter: NotificationFilterTab,
    offset: number,
    append: boolean
  ) {
    setLoading(true);
    setErrorMsg(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc("get_my_notifications", {
        p_limit: PAGE_SIZE,
        p_offset: offset,
        p_filter: nextFilter,
      });

      if (rpcErr) {
        setErrorMsg(formatAppError(rpcErr, "Could not load notifications."));
        return;
      }

      if (data && typeof data === "object") {
        const parsed = data as MyNotificationsPayload;
        const incoming = Array.isArray(parsed.items) ? parsed.items : [];
        setItems((prev) => (append ? [...prev, ...incoming] : incoming));
        setUnreadCount(Number(parsed.unread_count ?? 0));
        setTotal(Number(parsed.total ?? 0));
        setHasMore(Boolean(parsed.has_more));
        window.dispatchEvent(
          new CustomEvent("tayyari:notif-updated", { detail: parsed })
        );
      }
    } catch (err) {
      setErrorMsg(formatAppError(err, "Could not load notifications."));
    } finally {
      setLoading(false);
    }
  }

  function handleTabChange(next: NotificationFilterTab) {
    setFilter(next);
    void fetchPage(next, 0, false);
  }

  async function handleMarkRead(item: NotificationItem, clicked = false) {
    const prevItems = items;
    const prevUnread = unreadCount;
    if (!item.is_read) {
      setItems((prev) =>
        prev.map((it) =>
          it.uid === item.uid ? { ...it, is_read: true } : it
        )
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("mark_notification_read", {
        p_source: item.source,
        p_id: item.raw_id,
        p_clicked: clicked,
      });
      if (rpcErr) throw rpcErr;
      window.dispatchEvent(new Event("tayyari:notif-refresh"));
    } catch (err) {
      setItems(prevItems);
      setUnreadCount(prevUnread);
      setErrorMsg(formatAppError(err, "Could not mark notification as read."));
    }
  }

  async function handleMarkAllRead() {
    if (unreadCount === 0) return;
    const prevItems = items;
    const prevUnread = unreadCount;
    setItems((prev) => prev.map((it) => ({ ...it, is_read: true })));
    setUnreadCount(0);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc("mark_all_notifications_read");
      if (rpcErr) throw rpcErr;
      window.dispatchEvent(new Event("tayyari:notif-refresh"));
    } catch (err) {
      setItems(prevItems);
      setUnreadCount(prevUnread);
      setErrorMsg(formatAppError(err, "Could not mark all notifications as read."));
    }
  }

  return (
    <div className="max-w-narrow space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-display-m sm:text-display-l text-ink">
            Updates &amp; Notifications
          </h1>
          <p className="text-body font-read text-ink-soft">
            Official product announcements, exam schedules, re-grade alerts, and
            direct examiner notes.
          </p>
        </div>

        {unreadCount > 0 && (
          <Button variant="outline" size="sm" onClick={handleMarkAllRead}>
            Mark all as read ({unreadCount})
          </Button>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-sm border border-sindoor-border bg-sindoor-tint px-4 py-2.5 text-caption font-ui font-semibold text-sindoor flex items-center justify-between gap-2"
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

      {/* Category Index Tabs */}
      <div className="flex items-center gap-1 border-b border-rule overflow-x-auto">
        {FILTER_TABS.map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => handleTabChange(t.k)}
            className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
              filter === t.k
                ? "border-turmeric text-ink"
                : "border-transparent text-ink-soft hover:text-ink"
            }`}
          >
            {t.l}
            {t.k === "unread" && unreadCount > 0 ? ` (${unreadCount})` : ""}
          </button>
        ))}
      </div>

      {loading && items.length === 0 ? (
        <div className="space-y-3">
          <div className="h-24 rounded-md bg-sheet border border-rule" />
          <div className="h-24 rounded-md bg-sheet border border-rule" />
        </div>
      ) : items.length === 0 ? (
        <JaaliEmptyState
          title="No Notifications in This View"
          description="You are caught up here."
        />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <article
              key={item.uid}
              className={`sheet-card p-5 space-y-2.5 ${priorityLeftBorderClass(
                item.priority
              )} ${item.is_read ? "bg-sheet" : "bg-lapis-tint/35"}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-xs border text-caption font-mono uppercase font-semibold ${priorityBadgeClass(
                      item.priority
                    )}`}
                  >
                    {NOTIFICATION_KIND_LABEL[item.kind] ?? item.kind}
                  </span>
                  {item.priority !== "normal" && (
                    <span className="text-caption font-mono uppercase text-turmeric-ink font-semibold">
                      {item.priority}
                    </span>
                  )}
                  {item.exam_short_title && (
                    <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-mono text-ink-soft">
                      {item.exam_short_title}
                    </span>
                  )}
                  {!item.is_read && (
                    <span className="text-caption font-mono uppercase text-lapis font-semibold">
                      · Unread
                    </span>
                  )}
                </div>

                <span className="text-caption font-mono text-ink-muted">
                  {formatNotifTimePkt(item.created_at)} PKT
                </span>
              </div>

              <h2 className="text-heading font-ui font-semibold text-ink">
                {item.title}
              </h2>

              {item.body && (
                <p className="text-read font-read text-ink-soft whitespace-pre-line">
                  {item.body}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div>
                  {item.action_url &&
                    (isExternalHttpUrl(item.action_url) ? (
                      <a
                        href={item.action_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => void handleMarkRead(item, true)}
                        className="inline-flex items-center text-ui font-ui font-semibold text-lapis hover:underline"
                      >
                        {item.action_label || "Open Official Link ↗"}
                      </a>
                    ) : (
                      <Link
                        href={item.action_url}
                        onClick={() => void handleMarkRead(item, true)}
                        className="inline-flex items-center text-ui font-ui font-semibold text-lapis hover:underline"
                      >
                        {item.action_label || "Open Details →"}
                      </Link>
                    ))}
                </div>

                {!item.is_read && (
                  <button
                    type="button"
                    onClick={() => void handleMarkRead(item, false)}
                    className="ml-auto text-caption font-ui font-semibold text-lapis hover:underline cursor-pointer"
                  >
                    Mark as read
                  </button>
                )}
              </div>
            </article>
          ))}

          {hasMore && (
            <div className="pt-2 flex items-center justify-between gap-3">
              <span className="text-caption font-mono text-ink-muted">
                Showing {items.length} of {total}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => void fetchPage(filter, items.length, true)}
              >
                {loading ? "Loading..." : "Load Older Notices"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
