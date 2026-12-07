"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  NOTIFICATION_KIND_LABEL,
  formatNotifTimePkt,
  isExternalHttpUrl,
  priorityBadgeClass,
  priorityLeftBorderClass,
  type MyNotificationsPayload,
  type NotificationItem,
} from "@/lib/types/notifications";

interface NotificationPopoverProps {
  userId?: string;
  initialFeed?: MyNotificationsPayload | null;
}

const SYNC_COOLDOWN_MS = 60_000;

export function NotificationPopover({
  userId,
  initialFeed = null,
}: NotificationPopoverProps) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>(
    initialFeed?.items ?? []
  );
  const [unreadCount, setUnreadCount] = useState<number>(
    initialFeed?.unread_count ?? 0
  );
  const [loaded, setLoaded] = useState<boolean>(Boolean(initialFeed));
  const containerRef = useRef<HTMLDivElement>(null);
  const lastSyncRef = useRef<number>(0);

  const broadcastUpdate = useCallback((payload: MyNotificationsPayload) => {
    window.dispatchEvent(
      new CustomEvent("tayyari:notif-updated", { detail: payload })
    );
  }, []);

  const refreshFeed = useCallback(
    async (force = false) => {
      const now = Date.now();
      if (!force && now - lastSyncRef.current < 1500) return;
      lastSyncRef.current = now;

      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error } = await supabase.rpc("get_my_notifications", {
          p_limit: 15,
          p_offset: 0,
          p_filter: "all",
        });

        if (!error && data && typeof data === "object") {
          const parsed = data as MyNotificationsPayload;
          const nextItems = Array.isArray(parsed.items) ? parsed.items : [];
          const nextUnread = Number(parsed.unread_count ?? 0);
          setItems(nextItems);
          setUnreadCount(nextUnread);
          broadcastUpdate({
            unread_count: nextUnread,
            total: Number(parsed.total ?? nextItems.length),
            has_more: Boolean(parsed.has_more),
            pinned_banners: Array.isArray(parsed.pinned_banners)
              ? parsed.pinned_banners
              : [],
            items: nextItems,
          });
        }
      } finally {
        setLoaded(true);
      }
    },
    [broadcastUpdate]
  );

  // Initial load + throttled visibility/focus fallback + cross-component sync event
  useEffect(() => {
    if (initialFeed) {
      lastSyncRef.current = Date.now();
    } else {
      void refreshFeed(true);
    }

    function onVisibilityOrFocus() {
      if (document.visibilityState && document.visibilityState !== "visible") {
        return;
      }
      if (Date.now() - lastSyncRef.current >= SYNC_COOLDOWN_MS) {
        void refreshFeed(true);
      }
    }

    function onExternalRefresh() {
      void refreshFeed(true);
    }

    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("tayyari:notif-refresh", onExternalRefresh);

    return () => {
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("tayyari:notif-refresh", onExternalRefresh);
    };
  }, [initialFeed, refreshFeed]);

  // Instant Supabase Realtime Broadcast subscription (`notif:user:<uid>` + `notif:all`)
  useEffect(() => {
    let active = true;
    const supabase = createSupabaseBrowserClient();
    let userChannel: ReturnType<typeof supabase.channel> | null = null;
    let globalChannel: ReturnType<typeof supabase.channel> | null = null;

    async function connectRealtime() {
      try {
        let resolvedUid = userId;
        if (!resolvedUid) {
          const {
            data: { user },
          } = await supabase.auth.getUser();
          resolvedUid = user?.id;
        }
        if (!active || !resolvedUid) return;

        await supabase.realtime.setAuth();
        if (!active) return;

        userChannel = supabase
          .channel(`notif:user:${resolvedUid}`, {
            config: { private: true },
          })
          .on("broadcast", { event: "*" }, () => {
            void refreshFeed(true);
          })
          .subscribe();

        globalChannel = supabase
          .channel("notif:all", {
            config: { private: true },
          })
          .on("broadcast", { event: "*" }, () => {
            void refreshFeed(true);
          })
          .subscribe();
      } catch {
        // Non-blocking: focus/visibility fallback handles delivery cleanly
      }
    }

    void connectRealtime();

    return () => {
      active = false;
      if (userChannel) void supabase.removeChannel(userChannel);
      if (globalChannel) void supabase.removeChannel(globalChannel);
    };
  }, [userId, refreshFeed]);

  // Close popover on click-outside / Escape
  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function markRead(item: NotificationItem, clicked = false) {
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
      await supabase.rpc("mark_notification_read", {
        p_source: item.source,
        p_id: item.raw_id,
        p_clicked: clicked,
      });
      if (clicked || !item.is_read) {
        void refreshFeed(true);
      }
    } catch {
      // Non-blocking
    }
  }

  async function dismissItem(item: NotificationItem) {
    setItems((prev) => prev.filter((it) => it.uid !== item.uid));
    if (!item.is_read) {
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.rpc("dismiss_notification", {
        p_source: item.source,
        p_id: item.raw_id,
      });
      void refreshFeed(true);
    } catch {
      // Non-blocking
    }
  }

  async function markAllRead() {
    if (unreadCount === 0) return;
    setItems((prev) => prev.map((it) => ({ ...it, is_read: true })));
    setUnreadCount(0);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.rpc("mark_all_notifications_read");
      void refreshFeed(true);
    } catch {
      // Non-blocking
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void refreshFeed();
        }}
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : "Notifications"
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative size-10 inline-flex items-center justify-center rounded-sm border border-rule bg-sunk text-ink-soft hover:text-ink hover:bg-paper-hover transition-colors cursor-pointer"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 min-w-5 h-4 px-1 rounded-full bg-sindoor text-on-sindoor font-mono text-caption leading-4 font-bold text-center"
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 mt-2 w-88 max-w-[calc(100vw-2rem)] rounded-md border border-rule bg-sheet shadow-lifted z-40 overflow-hidden"
        >
          <div className="px-3.5 py-2.5 border-b border-rule bg-sunk flex items-center justify-between gap-2">
            <span className="text-caption font-mono uppercase tracking-wider text-ink-muted font-semibold">
              Notifications ({unreadCount} unread)
            </span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="text-caption font-ui font-semibold text-lapis hover:underline cursor-pointer"
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-88 overflow-y-auto divide-y divide-rule">
            {!loaded ? (
              <p className="p-4 text-caption font-ui text-ink-muted">
                Loading updates...
              </p>
            ) : items.length === 0 ? (
              <p className="p-4 text-caption font-ui text-ink-muted">
                All caught up. Product updates, personal messages, and exam
                alerts appear here.
              </p>
            ) : (
              items.map((n) => (
                <div
                  key={n.uid}
                  className={`p-3.5 space-y-1.5 transition-colors ${priorityLeftBorderClass(
                    n.priority
                  )} ${n.is_read ? "bg-sheet" : "bg-lapis-tint/40"}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded-xs border text-caption font-mono uppercase ${priorityBadgeClass(
                          n.priority
                        )}`}
                      >
                        {NOTIFICATION_KIND_LABEL[n.kind] ?? n.kind}
                      </span>
                      {n.exam_short_title && (
                        <span className="text-caption font-mono text-ink-muted truncate max-w-28">
                          {n.exam_short_title}
                        </span>
                      )}
                    </div>
                    <span className="text-caption font-mono text-ink-muted shrink-0">
                      {formatNotifTimePkt(n.created_at)}
                    </span>
                  </div>

                  <p className="text-caption font-ui font-semibold text-ink">
                    {n.title}
                  </p>

                  {n.body && (
                    <p className="text-caption font-read text-ink-soft line-clamp-2">
                      {n.body}
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-3 pt-0.5">
                    <div className="flex items-center gap-3">
                      {n.action_url &&
                        (isExternalHttpUrl(n.action_url) ? (
                          <a
                            href={n.action_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => {
                              void markRead(n, true);
                              setOpen(false);
                            }}
                            className="text-caption font-ui font-semibold text-lapis hover:underline"
                          >
                            {n.action_label || "Official link ↗"}
                          </a>
                        ) : (
                          <Link
                            href={n.action_url}
                            onClick={() => {
                              void markRead(n, true);
                              setOpen(false);
                            }}
                            className="text-caption font-ui font-semibold text-lapis hover:underline"
                          >
                            {n.action_label || "Open →"}
                          </Link>
                        ))}
                    </div>

                    <div className="flex items-center gap-2.5 ml-auto">
                      {!n.is_read && (
                        <button
                          type="button"
                          onClick={() => void markRead(n, false)}
                          className="text-caption font-mono text-lapis hover:underline cursor-pointer"
                        >
                          Read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void dismissItem(n)}
                        aria-label={`Dismiss notification ${n.title}`}
                        className="text-caption font-mono text-ink-muted hover:text-sindoor cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="px-3.5 py-2 border-t border-rule bg-sunk text-center">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="text-caption font-ui font-semibold text-lapis hover:underline"
            >
              View all updates &amp; notifications →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
