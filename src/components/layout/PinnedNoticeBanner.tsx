"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  NOTIFICATION_KIND_LABEL,
  isExternalHttpUrl,
  priorityBadgeClass,
  priorityLeftBorderClass,
  type MyNotificationsPayload,
  type NotificationItem,
} from "@/lib/types/notifications";

interface PinnedNoticeBannerProps {
  initialBanners?: NotificationItem[];
}

export function PinnedNoticeBanner({
  initialBanners = [],
}: PinnedNoticeBannerProps) {
  const [liveBanners, setLiveBanners] = useState<NotificationItem[] | null>(
    null
  );
  const [dismissedUids, setDismissedUids] = useState<string[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    function onNotifUpdated(e: Event) {
      const custom = e as CustomEvent<MyNotificationsPayload>;
      if (custom.detail && Array.isArray(custom.detail.pinned_banners)) {
        setLiveBanners(custom.detail.pinned_banners);
        setActiveIdx(0);
      }
    }
    window.addEventListener("tayyari:notif-updated", onNotifUpdated);
    return () =>
      window.removeEventListener("tayyari:notif-updated", onNotifUpdated);
  }, []);

  const banners = (liveBanners ?? initialBanners).filter(
    (b) => !dismissedUids.includes(b.uid)
  );

  if (banners.length === 0) return null;

  const safeIdx = activeIdx % banners.length;
  const current = banners[safeIdx];
  if (!current) return null;

  async function handleDismiss(item: NotificationItem) {
    setDismissedUids((prev) =>
      prev.includes(item.uid) ? prev : [...prev, item.uid]
    );
    setActiveIdx(0);
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.rpc("dismiss_notification", {
        p_source: item.source,
        p_id: item.raw_id,
      });
      window.dispatchEvent(new Event("tayyari:notif-refresh"));
    } catch {
      // Non-blocking
    }
  }

  async function handleActionClick(item: NotificationItem) {
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.rpc("mark_notification_read", {
        p_source: item.source,
        p_id: item.raw_id,
        p_clicked: true,
      });
      window.dispatchEvent(new Event("tayyari:notif-refresh"));
    } catch {
      // Non-blocking
    }
  }

  return (
    <section
      aria-label="Important Platform Notice"
      className={`sheet-card ${priorityLeftBorderClass(current.priority)} ${
        current.priority === "urgent" ? "bg-sindoor-tint/70" : ""
      } px-4 py-3 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
    >
      <div className="min-w-0 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-1.5 py-0.5 rounded-xs border text-caption font-mono uppercase font-semibold ${priorityBadgeClass(
              current.priority
            )}`}
          >
            {current.priority === "urgent"
              ? "Urgent"
              : NOTIFICATION_KIND_LABEL[current.kind] ?? current.kind}
          </span>
          {current.exam_short_title && (
            <span className="text-caption font-mono text-ink-muted">
              {current.exam_short_title}
            </span>
          )}
          <span className="text-ui font-ui font-semibold text-ink">
            {current.title}
          </span>
        </div>
        {current.body && (
          <p className="text-caption font-read text-ink-soft line-clamp-2">
            {current.body}
          </p>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
        {banners.length > 1 && (
          <button
            type="button"
            onClick={() => setActiveIdx((idx) => (idx + 1) % banners.length)}
            className="text-caption font-mono text-ink-muted hover:text-ink cursor-pointer"
          >
            {safeIdx + 1}/{banners.length} Next ›
          </button>
        )}

        {current.action_url &&
          (isExternalHttpUrl(current.action_url) ? (
            <a
              href={current.action_url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void handleActionClick(current)}
              className="text-caption font-ui font-semibold text-lapis hover:underline whitespace-nowrap"
            >
              {current.action_label || "Open Notice ↗"}
            </a>
          ) : (
            <Link
              href={current.action_url}
              onClick={() => void handleActionClick(current)}
              className="text-caption font-ui font-semibold text-lapis hover:underline whitespace-nowrap"
            >
              {current.action_label || "View Update →"}
            </Link>
          ))}

        <button
          type="button"
          onClick={() => void handleDismiss(current)}
          aria-label="Dismiss pinned notice"
          className="size-7 inline-flex items-center justify-center rounded-sm border border-rule bg-sunk text-ink-soft hover:text-ink text-caption cursor-pointer"
        >
          ✕
        </button>
      </div>
    </section>
  );
}
