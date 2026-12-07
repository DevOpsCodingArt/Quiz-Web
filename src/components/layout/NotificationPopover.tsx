"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

interface NotificationRow {
  id: number;
  kind: string;
  title: string;
  body: string;
  action_url: string;
  is_read: boolean;
  created_at: string;
}

export function NotificationPopover() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data } = await supabase
          .from("user_notifications")
          .select("id, kind, title, body, action_url, is_read, created_at")
          .order("created_at", { ascending: false })
          .limit(15);
        if (active && Array.isArray(data)) {
          setItems(data as NotificationRow[]);
        }
      } finally {
        if (active) setLoaded(true);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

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

  const unreadCount = items.filter((i) => !i.is_read).length;

  async function markRead(id: number) {
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, is_read: true } : it))
    );
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase
        .from("user_notifications")
        .update({ is_read: true })
        .eq("id", id);
    } catch {
      // Non-blocking
    }
  }

  async function markAllRead() {
    const unreadIds = items.filter((i) => !i.is_read).map((i) => i.id);
    if (unreadIds.length === 0) return;
    setItems((prev) => prev.map((it) => ({ ...it, is_read: true })));
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase
        .from("user_notifications")
        .update({ is_read: true })
        .in("id", unreadIds);
    } catch {
      // Non-blocking
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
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
          strokeWidth="2"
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
            className="absolute top-1.5 right-1.5 size-2 rounded-full bg-sindoor"
          />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-md border border-rule bg-sheet shadow-lifted z-40 overflow-hidden"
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

          <div className="max-h-80 overflow-y-auto divide-y divide-rule">
            {!loaded ? (
              <p className="p-4 text-caption font-ui text-ink-muted">
                Loading notifications...
              </p>
            ) : items.length === 0 ? (
              <p className="p-4 text-caption font-ui text-ink-muted">
                All caught up. Re-grade notices and exam updates appear here.
              </p>
            ) : (
              items.map((n) => (
                <div
                  key={n.id}
                  className={`p-3.5 space-y-1 transition-colors ${
                    n.is_read ? "bg-sheet" : "bg-lapis-tint/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-caption font-ui font-semibold text-ink">
                      {n.title}
                    </p>
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => markRead(n.id)}
                        className="text-caption font-mono text-lapis hover:underline shrink-0 cursor-pointer"
                      >
                        Read
                      </button>
                    )}
                  </div>
                  {n.body && (
                    <p className="text-caption font-read text-ink-soft">
                      {n.body}
                    </p>
                  )}
                  {n.action_url && (
                    <Link
                      href={n.action_url}
                      onClick={() => {
                        void markRead(n.id);
                        setOpen(false);
                      }}
                      className="inline-block text-caption font-ui font-semibold text-lapis hover:underline"
                    >
                      Open →
                    </Link>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
