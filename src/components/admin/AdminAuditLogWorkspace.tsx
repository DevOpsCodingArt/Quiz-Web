"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import { InkProgressBar } from "@/components/ui/InkProgressBar";
import { Button } from "@/components/ui/Button";
import {
  SendUserNotificationModal,
  type QuickNotifyTarget,
} from "@/components/admin/notifications/SendUserNotificationModal";

export interface AuditLogRow {
  id: number;
  actor_id: string;
  actor_username: string | null;
  actor_role: string;
  action: string;
  target_user_id: string | null;
  target_username: string | null;
  exam_id: number | null;
  mcq_id: number | null;
  reason: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface UserActivityRow {
  id: number;
  user_id: string;
  username: string;
  full_name: string;
  email: string;
  city: string;
  role: string;
  exam_id: number | null;
  job_short_title: string | null;
  event_type: string;
  path: string;
  ip_address?: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface UserEngagementRow {
  user_id: string;
  username: string;
  full_name: string;
  email: string;
  city: string;
  status: string;
  streak_days: number;
  logins_7d: number;
  logins_30d: number;
  last_login_at: string | null;
  last_ip?: string;
  last_event_at: string | null;
  events_30d: number;
  active_days_30d: number;
  answers_total: number;
  mocks_completed: number;
  study_minutes: number;
  has_paid_plan: boolean;
  interest_score: number;
  interest_band: "Hot Lead" | "Engaged" | "Exploring" | "Cold";
}

interface AdminAuditLogWorkspaceProps {
  initialEngagement: UserEngagementRow[];
  initialActivity: UserActivityRow[];
  initialActivityTotal: number;
  initialStaffLogs: AuditLogRow[];
  initialStaffTotal: number;
}

const PAGE_SIZE = 50;

const EVENT_TYPES = [
  { value: "", label: "All Events" },
  { value: "login", label: "Login" },
  { value: "logout", label: "Logout" },
  { value: "enroll_job", label: "Job Enrolled" },
  { value: "prepare_start", label: "Prepare Started" },
  { value: "prepare_finish", label: "Prepare Finished" },
  { value: "mock_start", label: "Mock Started" },
  { value: "mock_submit", label: "Mock Submitted" },
  { value: "bookmark", label: "MCQ Bookmarked" },
  { value: "save_note", label: "Study Note Saved" },
  { value: "report_mcq", label: "MCQ Reported" },
  { value: "bank_search", label: "Bank Search" },
  { value: "data_export", label: "Data Export" },
  { value: "job_reset", label: "Job Progress Reset" },
];

function formatPkt(iso: string | null): string {
  if (!iso) return "Never";
  try {
    return new Intl.DateTimeFormat("en-PK", {
      timeZone: "Asia/Karachi",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

function bandStyle(band: UserEngagementRow["interest_band"]): string {
  if (band === "Hot Lead")
    return "border-sabz-border bg-sabz-tint text-sabz";
  if (band === "Engaged")
    return "border-lapis-border bg-lapis-tint text-lapis";
  if (band === "Exploring")
    return "border-turmeric-border bg-turmeric-tint text-turmeric-ink";
  return "border-rule bg-sunk text-ink-muted";
}

function eventBadgeStyle(eventType: string): string {
  if (eventType === "login")
    return "border-sabz-border bg-sabz-tint text-sabz";
  if (eventType === "logout")
    return "border-rule bg-sunk text-ink-muted";
  if (eventType === "mock_submit" || eventType === "mock_start")
    return "border-turmeric-border bg-turmeric-tint text-turmeric-ink";
  if (eventType === "report_mcq")
    return "border-sindoor-border bg-sindoor-tint text-sindoor";
  return "border-lapis-border bg-lapis-tint text-lapis";
}

export function AdminAuditLogWorkspace({
  initialEngagement,
  initialActivity,
  initialActivityTotal,
  initialStaffLogs,
  initialStaffTotal,
}: AdminAuditLogWorkspaceProps) {
  const [tab, setTab] = useState<"engagement" | "activity" | "staff">(
    "engagement"
  );
  const [notifyTarget, setNotifyTarget] = useState<QuickNotifyTarget | null>(
    null
  );
  const [notifyFeedback, setNotifyFeedback] = useState<string | null>(null);

  // Tab 2: User Activity Stream
  const [events, setEvents] = useState<UserActivityRow[]>(initialActivity);
  const [eventsTotal, setEventsTotal] = useState(initialActivityTotal);
  const [eventType, setEventType] = useState("");
  const [eventQuery, setEventQuery] = useState("");
  const [filterUserId, setFilterUserId] = useState<string | null>(null);
  const [filterUserLabel, setFilterUserLabel] = useState<string | null>(null);
  const [eventsPage, setEventsPage] = useState(0);
  const [eventsLoading, setEventsLoading] = useState(false);

  // Tab 3: Staff Audit Log
  const [logs, setLogs] = useState<AuditLogRow[]>(initialStaffLogs);
  const [logsTotal, setLogsTotal] = useState(initialStaffTotal);
  const [actionFilter, setActionFilter] = useState("");
  const [logsPage, setLogsPage] = useState(0);
  const [logsLoading, setLogsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadActivity = useCallback(
    async (opts: {
      userId: string | null;
      type: string;
      q: string;
      p: number;
    }) => {
      setEventsLoading(true);
      setLoadError(null);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: rpcErr } = await supabase.rpc(
          "admin_list_user_activity",
          {
            p_user_id: opts.userId,
            p_event_type: opts.type || null,
            p_query: opts.q.trim(),
            p_limit: PAGE_SIZE,
            p_offset: opts.p * PAGE_SIZE,
          }
        );
        if (rpcErr) {
          setLoadError(
            formatAppError(rpcErr, "Could not load candidate activity events.")
          );
          return;
        }
        const payload = (data ?? {}) as {
          total?: number;
          events?: UserActivityRow[];
        };
        setEventsTotal(payload.total ?? 0);
        setEvents(Array.isArray(payload.events) ? payload.events : []);
      } catch (err) {
        setLoadError(
          formatAppError(err, "Could not load candidate activity events.")
        );
      } finally {
        setEventsLoading(false);
      }
    },
    []
  );

  const loadStaffLogs = useCallback(async (action: string, p: number) => {
    setLogsLoading(true);
    setLoadError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc(
        "admin_list_audit_logs",
        {
          p_actor_id: null,
          p_target_user_id: null,
          p_action: action.trim() || null,
          p_limit: PAGE_SIZE,
          p_offset: p * PAGE_SIZE,
        }
      );
      if (rpcErr) {
        setLoadError(formatAppError(rpcErr, "Could not load staff audit logs."));
        return;
      }
      const payload = (data ?? {}) as { total?: number; logs?: AuditLogRow[] };
      setLogsTotal(payload.total ?? 0);
      setLogs(Array.isArray(payload.logs) ? payload.logs : []);
    } catch (err) {
      setLoadError(formatAppError(err, "Could not load staff audit logs."));
    } finally {
      setLogsLoading(false);
    }
  }, []);

  function openActivityForUser(u: UserEngagementRow) {
    setFilterUserId(u.user_id);
    setFilterUserLabel(`@${u.username} (${u.full_name || u.email})`);
    setEventType("");
    setEventQuery("");
    setEventsPage(0);
    setTab("activity");
    void loadActivity({ userId: u.user_id, type: "", q: "", p: 0 });
  }

  const hotCount = initialEngagement.filter(
    (c) => c.interest_band === "Hot Lead"
  ).length;
  const engagedCount = initialEngagement.filter(
    (c) => c.interest_band === "Engaged"
  ).length;
  const totalLogins7d = initialEngagement.reduce(
    (sum, c) => sum + (c.logins_7d || 0),
    0
  );

  const eventsPages = Math.max(1, Math.ceil(eventsTotal / PAGE_SIZE));
  const logsPages = Math.max(1, Math.ceil(logsTotal / PAGE_SIZE));

  return (
    <div className="space-y-5 text-admin">
      {/* Header + Quick Interest Summary */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-display-m text-ink">
            Audit Logs &amp; User Interest Telemetry
          </h1>
          <p className="text-caption font-mono text-ink-muted">
            Track candidate login frequency, study actions, product interest
            scores, and immutable staff logs
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-caption font-mono">
          <span className="px-2.5 py-1 rounded-xs border border-sabz-border bg-sabz-tint text-sabz font-semibold">
            {hotCount} Hot Leads
          </span>
          <span className="px-2.5 py-1 rounded-xs border border-lapis-border bg-lapis-tint text-lapis font-semibold">
            {engagedCount} Engaged
          </span>
          <span className="px-2.5 py-1 rounded-xs border border-rule bg-sunk text-ink">
            {totalLogins7d} Candidate Logins (7d)
          </span>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-sm border border-sindoor-border bg-sindoor-tint px-4 py-2.5 text-caption font-ui text-sindoor font-medium flex items-center justify-between"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setLoadError(null)}
            className="cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* 3 Control Room Tabs */}
      <div className="flex items-center gap-1 border-b border-rule overflow-x-auto">
        <button
          type="button"
          onClick={() => setTab("engagement")}
          className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
            tab === "engagement"
              ? "border-turmeric text-ink"
              : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          Candidate Interest ({initialEngagement.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("activity")}
          className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
            tab === "activity"
              ? "border-turmeric text-ink"
              : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          User Logins &amp; Activity ({eventsTotal})
        </button>
        <button
          type="button"
          onClick={() => setTab("staff")}
          className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
            tab === "staff"
              ? "border-turmeric text-ink"
              : "border-transparent text-ink-soft hover:text-ink"
          }`}
        >
          Staff Audit Log ({logsTotal})
        </button>
      </div>

      {/* TAB 1: Candidate Product Interest & Engagement */}
      {tab === "engagement" && (
        <section className="space-y-3">
          <p className="text-caption font-mono text-ink-muted">
            Interest Score (0–100) = 7d Login Frequency (25) + 30d Active Study
            Days (30) + Mocks Completed (25) + MCQ Volume (20)
          </p>
          {notifyFeedback && (
            <p role="status" className="text-caption font-semibold text-sabz">
              {notifyFeedback}
            </p>
          )}

          <div className="sheet-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                  <th className="py-2.5 px-4">Candidate</th>
                  <th className="py-2.5 px-3">Interest Level</th>
                  <th className="py-2.5 px-3 min-w-32">Score</th>
                  <th className="py-2.5 px-3 text-right">Logins (7d/30d)</th>
                  <th className="py-2.5 px-3">Last Login (PKT)</th>
                  <th className="py-2.5 px-3 text-right">Active Days</th>
                  <th className="py-2.5 px-3 text-right">Study / Mocks</th>
                  <th className="py-2.5 px-4 text-right">Drilldown</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule font-ui">
                {initialEngagement.map((c, idx) => (
                  <tr
                    key={c.user_id}
                    className="hover:bg-paper-hover transition-colors"
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-ink">
                        {c.full_name || c.username}
                        {c.has_paid_plan && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink text-caption font-mono uppercase">
                            Paid
                          </span>
                        )}
                      </div>
                      <div className="text-caption font-mono text-ink-muted">
                        @{c.username} · {c.email} · {c.city}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase ${bandStyle(
                          c.interest_band
                        )}`}
                      >
                        {c.interest_band}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <InkProgressBar
                            value={c.interest_score}
                            tone={
                              c.interest_score >= 70
                                ? "sabz"
                                : c.interest_score >= 45
                                  ? "lapis"
                                  : c.interest_score >= 20
                                    ? "turmeric"
                                    : "sindoor"
                            }
                            index={idx}
                          />
                        </div>
                        <span className="font-mono text-caption font-semibold w-8 text-right">
                          {c.interest_score}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono mono-condensed whitespace-nowrap">
                      <strong className="text-ink">{c.logins_7d}</strong>
                      <span className="text-ink-muted"> / {c.logins_30d}</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-caption text-ink-soft whitespace-nowrap">
                      {formatPkt(c.last_login_at)}
                      {c.last_ip && (
                        <span className="block text-ink-muted">{c.last_ip}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono mono-condensed">
                      {c.active_days_30d}d
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-caption whitespace-nowrap">
                      {c.study_minutes}m · {c.answers_total}Q ·{" "}
                      {c.mocks_completed}M
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setNotifyTarget({
                            id: c.user_id,
                            username: c.username,
                            full_name: c.full_name,
                            email: c.email,
                          })
                        }
                        className="text-caption font-semibold text-lapis hover:underline cursor-pointer"
                      >
                        Notify
                      </button>
                      <button
                        type="button"
                        onClick={() => openActivityForUser(c)}
                        className="text-caption font-semibold text-turmeric-ink hover:underline cursor-pointer"
                      >
                        Logins &amp; Actions
                      </button>
                      <Link
                        href={`/admin/users/${c.user_id}`}
                        className="text-caption font-semibold text-lapis hover:underline"
                      >
                        User-360 →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2: User Login & Activity Stream */}
      {tab === "activity" && (
        <section className="space-y-4">
          <div className="sheet-card p-3.5 flex flex-wrap items-center gap-2.5">
            {filterUserId && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs border border-lapis-border bg-lapis-tint text-lapis text-caption font-mono">
                User: {filterUserLabel}
                <button
                  type="button"
                  onClick={() => {
                    setFilterUserId(null);
                    setFilterUserLabel(null);
                    setEventsPage(0);
                    void loadActivity({
                      userId: null,
                      type: eventType,
                      q: eventQuery,
                      p: 0,
                    });
                  }}
                  className="font-bold cursor-pointer"
                >
                  ✕
                </button>
              </span>
            )}

            <select
              aria-label="Filter event type"
              value={eventType}
              onChange={(e) => {
                const next = e.target.value;
                setEventType(next);
                setEventsPage(0);
                void loadActivity({
                  userId: filterUserId,
                  type: next,
                  q: eventQuery,
                  p: 0,
                });
              }}
              className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui"
            >
              {EVENT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setEventsPage(0);
                void loadActivity({
                  userId: filterUserId,
                  type: eventType,
                  q: eventQuery,
                  p: 0,
                });
              }}
              className="flex-1 min-w-52 flex gap-2"
            >
              <input
                type="search"
                value={eventQuery}
                onChange={(e) => setEventQuery(e.target.value)}
                placeholder="Search username, email, IP, or event..."
                className="flex-1 h-9 px-3 rounded-sm border border-rule bg-paper text-caption"
              />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                disabled={eventsLoading}
              >
                Filter
              </Button>
            </form>
          </div>

          <div className="sheet-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                  <th className="py-2.5 px-3">Time (PKT)</th>
                  <th className="py-2.5 px-3">User</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">IP Address</th>
                  <th className="py-2.5 px-3">Job</th>
                  <th className="py-2.5 px-3">Details / Path</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-caption">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-paper-hover align-top">
                    <td className="py-2.5 px-3 font-mono text-ink-muted whitespace-nowrap">
                      {formatPkt(ev.created_at)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <Link
                        href={`/admin/users/${ev.user_id}`}
                        className="font-semibold text-lapis hover:underline"
                      >
                        @{ev.username}
                      </Link>
                      <span className="block font-mono text-ink-muted">
                        {ev.email} · {ev.city}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-xs border font-mono uppercase font-semibold ${eventBadgeStyle(
                          ev.event_type
                        )}`}
                      >
                        {ev.event_type.replace("_", " ")}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-ink-soft whitespace-nowrap">
                      {ev.ip_address || "—"}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-ink-soft">
                      {ev.job_short_title ?? "—"}
                    </td>
                    <td className="py-2.5 px-3 max-w-md">
                      {ev.path && (
                        <code className="text-ink-soft mr-2">{ev.path}</code>
                      )}
                      {ev.metadata && Object.keys(ev.metadata).length > 0 && (
                        <code className="text-ink-muted break-all">
                          {JSON.stringify(ev.metadata)}
                        </code>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {eventsPages > 1 && (
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={eventsPage === 0 || eventsLoading}
                onClick={() => {
                  const next = Math.max(0, eventsPage - 1);
                  setEventsPage(next);
                  void loadActivity({
                    userId: filterUserId,
                    type: eventType,
                    q: eventQuery,
                    p: next,
                  });
                }}
              >
                ← Prev
              </Button>
              <span className="text-caption font-mono text-ink-muted">
                Page {eventsPage + 1} / {eventsPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={eventsPage + 1 >= eventsPages || eventsLoading}
                onClick={() => {
                  const next = eventsPage + 1;
                  setEventsPage(next);
                  void loadActivity({
                    userId: filterUserId,
                    type: eventType,
                    q: eventQuery,
                    p: next,
                  });
                }}
              >
                Next →
              </Button>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Immutable Staff Audit Log */}
      {tab === "staff" && (
        <section className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setLogsPage(0);
              void loadStaffLogs(actionFilter, 0);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              placeholder="Exact staff action e.g. fix_mcq_key"
              className="h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono"
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={logsLoading}
            >
              Filter
            </Button>
          </form>

          <div className="sheet-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                  <th className="py-2.5 px-3">Time (PKT)</th>
                  <th className="py-2.5 px-3">Staff Actor</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Target</th>
                  <th className="py-2.5 px-3">Reason / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-caption">
                {logs.map((row) => (
                  <tr key={row.id} className="hover:bg-paper-hover align-top">
                    <td className="py-2.5 px-3 font-mono text-ink-muted whitespace-nowrap">
                      {formatPkt(row.created_at)}
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      @{row.actor_username ?? "staff"}{" "}
                      <span className="text-ink-muted">({row.actor_role})</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-lapis whitespace-nowrap">
                      {row.action}
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      {row.target_user_id ? (
                        <Link
                          href={`/admin/users/${row.target_user_id}`}
                          className="text-lapis hover:underline"
                        >
                          @{row.target_username ?? row.target_user_id.slice(0, 8)}
                        </Link>
                      ) : row.mcq_id ? (
                        `MCQ #${row.mcq_id}`
                      ) : row.exam_id ? (
                        `Exam #${row.exam_id}`
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-2.5 px-3 max-w-md">
                      {row.reason && (
                        <div className="font-ui text-ink">{row.reason}</div>
                      )}
                      {row.details && Object.keys(row.details).length > 0 && (
                        <code className="block mt-0.5 text-ink-muted break-all">
                          {JSON.stringify(row.details)}
                        </code>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {logsPages > 1 && (
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={logsPage === 0 || logsLoading}
                onClick={() => {
                  const next = Math.max(0, logsPage - 1);
                  setLogsPage(next);
                  void loadStaffLogs(actionFilter, next);
                }}
              >
                ← Prev
              </Button>
              <span className="text-caption font-mono text-ink-muted">
                Page {logsPage + 1} / {logsPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={logsPage + 1 >= logsPages || logsLoading}
                onClick={() => {
                  const next = logsPage + 1;
                  setLogsPage(next);
                  void loadStaffLogs(actionFilter, next);
                }}
              >
                Next →
              </Button>
            </div>
          )}
        </section>
      )}

      <SendUserNotificationModal
        open={notifyTarget !== null}
        onClose={() => setNotifyTarget(null)}
        targetUser={notifyTarget}
        onSent={(msg) => setNotifyFeedback(msg)}
      />
    </div>
  );
}
