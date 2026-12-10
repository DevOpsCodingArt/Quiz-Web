"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  AdminJobAccessRequestRow,
  AdminProfileChangeRequestRow,
  AdminUserListRow,
  StaffExamRow,
} from "@/lib/types/admin";
import { Button } from "@/components/ui/Button";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";
import { ProfileChangeRequestsPanel } from "@/components/admin/ProfileChangeRequestsPanel";
import { JobAccessRequestsPanel } from "@/components/admin/JobAccessRequestsPanel";
import { CreateUserModal } from "@/components/admin/CreateUserModal";
import {
  ManageUserAccessModal,
  type AccessTargetUser,
} from "@/components/admin/ManageUserAccessModal";
import {
  SendUserNotificationModal,
  type QuickNotifyTarget,
} from "@/components/admin/notifications/SendUserNotificationModal";

interface AdminUsersDirectoryProps {
  initialTab?: "users" | "job_requests" | "requests";
  initialUsers: AdminUserListRow[];
  initialTotal: number;
  exams: StaffExamRow[];
  canNotify?: boolean;
  initialChangeRequests?: AdminProfileChangeRequestRow[];
  initialChangeRequestsTotal?: number;
  initialPendingChanges?: number;
  initialJobRequests?: AdminJobAccessRequestRow[];
  initialJobRequestsTotal?: number;
  initialPendingJobRequests?: number;
}

const PAGE_SIZE = 25;

export function AdminUsersDirectory({
  initialTab = "users",
  initialUsers,
  initialTotal,
  exams,
  canNotify = false,
  initialChangeRequests = [],
  initialChangeRequestsTotal = 0,
  initialPendingChanges = 0,
  initialJobRequests = [],
  initialJobRequestsTotal = 0,
  initialPendingJobRequests = 0,
}: AdminUsersDirectoryProps) {
  const [activeTab, setActiveTab] = useState<
    "users" | "job_requests" | "requests"
  >(canNotify ? initialTab : "users");
  const [pendingChanges, setPendingChanges] = useState(initialPendingChanges);
  const [pendingJobRequests, setPendingJobRequests] = useState(
    initialPendingJobRequests
  );
  const [notifyTarget, setNotifyTarget] = useState<QuickNotifyTarget | null>(
    null
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [accessTarget, setAccessTarget] = useState<AccessTargetUser | null>(
    null
  );
  const [notifyFeedback, setNotifyFeedback] = useState<string | null>(null);
  const [users, setUsers] = useState<AdminUserListRow[]>(initialUsers);
  const [total, setTotal] = useState(initialTotal);
  const [query, setQuery] = useState("");
  const [examId, setExamId] = useState<number | null>(null);
  const [status, setStatus] = useState<string>("");
  const [paidOnly, setPaidOnly] = useState(false);
  const [sortBy, setSortBy] = useState<
    "last_active" | "readiness" | "answers" | "created_at"
  >("last_active");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  const loadUsers = useCallback(
    async (opts: {
      q: string;
      exam: number | null;
      st: string;
      paid: boolean;
      sort: string;
      p: number;
    }) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: rpcErr } = await supabase.rpc("admin_list_users", {
          p_query: opts.q,
          p_exam_id: opts.exam,
          p_status: opts.st || null,
          p_paid_only: opts.paid,
          p_readiness_min: null,
          p_readiness_max: null,
          p_sort_by: opts.sort,
          p_limit: PAGE_SIZE,
          p_offset: opts.p * PAGE_SIZE,
        });
        if (seq !== requestSeqRef.current) return;
        if (rpcErr) throw new Error(rpcErr.message);
        const payload = data as {
          total?: number;
          users?: AdminUserListRow[];
        };
        setTotal(payload.total ?? 0);
        setUsers(Array.isArray(payload.users) ? payload.users : []);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setError(err instanceof Error ? err.message : "Failed to load users.");
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (query === "" && examId === null && status === "" && !paidOnly && sortBy === "last_active" && page === 0) {
      return;
    }
    const t = window.setTimeout(() => {
      void loadUsers({
        q: query.trim(),
        exam: examId,
        st: status,
        paid: paidOnly,
        sort: sortBy,
        p: 0,
      });
    }, 250);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-5 text-admin">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-display-m text-ink">
            Users Directory
          </h1>
          <p className="text-caption font-mono text-ink-muted">
            Click any candidate to open full User-360 case file &amp; progress
            mirror
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canNotify && (
            <Button
              type="button"
              variant="lapis"
              size="sm"
              onClick={() => setCreateOpen(true)}
            >
              + Create User &amp; Access
            </Button>
          )}
          <span className="text-caption font-mono text-ink-muted">
            {activeTab === "users"
              ? loading
                ? "Querying..."
                : `${total} accounts`
              : activeTab === "job_requests"
                ? `${pendingJobRequests} pending`
                : `${pendingChanges} pending`}
          </span>
        </div>
      </div>

      {canNotify && (
        <div className="flex flex-wrap gap-2 border-b border-rule pb-2">
          <button
            type="button"
            onClick={() => setActiveTab("users")}
            className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 cursor-pointer ${
              activeTab === "users"
                ? "border-turmeric text-ink"
                : "border-transparent text-ink-soft hover:text-ink"
            }`}
          >
            All Accounts ({total})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("job_requests")}
            className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 cursor-pointer flex items-center gap-2 ${
              activeTab === "job_requests"
                ? "border-turmeric text-ink"
                : "border-transparent text-ink-soft hover:text-ink"
            }`}
          >
            <span>Job Access Requests</span>
            {pendingJobRequests > 0 && (
              <span className="px-2 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink text-caption font-mono">
                {pendingJobRequests}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("requests")}
            className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 cursor-pointer flex items-center gap-2 ${
              activeTab === "requests"
                ? "border-turmeric text-ink"
                : "border-transparent text-ink-soft hover:text-ink"
            }`}
          >
            <span>Profile Change Requests</span>
            {pendingChanges > 0 && (
              <span className="px-2 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink text-caption font-mono">
                {pendingChanges}
              </span>
            )}
          </button>
        </div>
      )}

      {activeTab === "job_requests" && canNotify ? (
        <JobAccessRequestsPanel
          initialItems={initialJobRequests}
          initialTotal={initialJobRequestsTotal}
          initialPendingCount={initialPendingJobRequests}
          onPendingCountChange={setPendingJobRequests}
          onResolved={() =>
            void loadUsers({
              q: query.trim(),
              exam: examId,
              st: status,
              paid: paidOnly,
              sort: sortBy,
              p: page,
            })
          }
        />
      ) : activeTab === "requests" && canNotify ? (
        <ProfileChangeRequestsPanel
          initialRequests={initialChangeRequests}
          initialTotal={initialChangeRequestsTotal}
          initialPendingCount={initialPendingChanges}
          onPendingCountChange={setPendingChanges}
          onRequestResolved={() =>
            void loadUsers({
              q: query.trim(),
              exam: examId,
              st: status,
              paid: paidOnly,
              sort: sortBy,
              p: page,
            })
          }
        />
      ) : (
        <>
          {/* Filter Bar */}
      <section className="sheet-card p-3.5 flex flex-wrap items-center gap-2.5">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
          placeholder="Search username, name, email, city, phone..."
          aria-label="Search users"
          className="flex-1 min-w-52 h-9 px-3 rounded-sm border border-rule bg-paper text-admin font-ui text-ink"
        />

        <select
          aria-label="Filter by job"
          value={examId ?? ""}
          onChange={(e) => {
            const val = e.target.value ? Number(e.target.value) : null;
            setExamId(val);
            setPage(0);
            void loadUsers({
              q: query.trim(),
              exam: val,
              st: status,
              paid: paidOnly,
              sort: sortBy,
              p: 0,
            });
          }}
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
        >
          <option value="">All Jobs</option>
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.short_title}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => {
            const val = e.target.value;
            setStatus(val);
            setPage(0);
            void loadUsers({
              q: query.trim(),
              exam: examId,
              st: val,
              paid: paidOnly,
              sort: sortBy,
              p: 0,
            });
          }}
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
        >
          <option value="">All Status</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
          <option value="deleted">Deleted</option>
        </select>

        <select
          aria-label="Sort users"
          value={sortBy}
          onChange={(e) => {
            const val = e.target.value as typeof sortBy;
            setSortBy(val);
            setPage(0);
            void loadUsers({
              q: query.trim(),
              exam: examId,
              st: status,
              paid: paidOnly,
              sort: val,
              p: 0,
            });
          }}
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
        >
          <option value="last_active">Sort: Last Active</option>
          <option value="readiness">Sort: Top Readiness</option>
          <option value="answers">Sort: Total Answers</option>
          <option value="created_at">Sort: Newest Signups</option>
        </select>

        <label className="inline-flex items-center gap-1.5 text-caption font-ui text-ink-soft cursor-pointer px-2">
          <input
            type="checkbox"
            checked={paidOnly}
            onChange={(e) => {
              const next = e.target.checked;
              setPaidOnly(next);
              setPage(0);
              void loadUsers({
                q: query.trim(),
                exam: examId,
                st: status,
                paid: next,
                sort: sortBy,
                p: 0,
              });
            }}
            className="accent-lapis"
          />
          <span>Paid only</span>
        </label>
      </section>

      {error && (
        <p role="alert" className="text-caption text-sindoor">
          {error}
        </p>
      )}
      {notifyFeedback && (
        <p role="status" className="text-caption font-semibold text-sabz">
          {notifyFeedback}
        </p>
      )}

      {users.length === 0 ? (
        <JaaliEmptyState
          title="No Matching Accounts"
          description="Adjust your search text or cohort filters."
        />
      ) : (
        <div className="sheet-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                <th className="py-2.5 px-4">Account</th>
                <th className="py-2.5 px-3">Role / Status</th>
                <th className="py-2.5 px-3">Enrolled Jobs</th>
                <th className="py-2.5 px-3 text-right">Readiness</th>
                <th className="py-2.5 px-3 text-right">Answers</th>
                <th className="py-2.5 px-3 text-right">Streak</th>
                <th className="py-2.5 px-4 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule font-ui">
              {users.map((u) => (
                <tr
                  key={u.user_id}
                  className="hover:bg-paper-hover transition-colors"
                >
                  <td className="py-2.5 px-4">
                    <div className="font-semibold text-ink">
                      {u.full_name || u.username}
                      {u.has_paid_plan && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink text-caption font-mono uppercase">
                          Paid
                        </span>
                      )}
                    </div>
                    <div className="text-caption font-mono text-ink-muted">
                      @{u.username} · {u.email} · {u.city}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-mono uppercase text-ink-soft mr-1">
                      {u.role}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-xs border text-caption font-mono uppercase ${
                        u.status === "active"
                          ? "border-sabz-border bg-sabz-tint text-sabz"
                          : "border-sindoor-border bg-sindoor-tint text-sindoor"
                      }`}
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-wrap gap-1">
                      {u.jobs.length === 0 ? (
                        <span className="text-caption text-ink-muted">—</span>
                      ) : (
                        u.jobs.map((j) => (
                          <span
                            key={j.exam_id}
                            className="px-1.5 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-mono text-ink-soft"
                          >
                            {j.short_title} ({Math.round(Number(j.readiness_score))}%)
                          </span>
                        ))
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono mono-condensed font-semibold">
                    {Number(u.top_readiness).toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono mono-condensed">
                    {u.total_answers}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono mono-condensed">
                    {u.streak_days}d
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-3">
                    {canNotify && (
                      <button
                        type="button"
                        onClick={() =>
                          setAccessTarget({
                            user_id: u.user_id,
                            username: u.username,
                            full_name: u.full_name,
                            email: u.email,
                          })
                        }
                        className="text-caption font-semibold text-sabz hover:underline cursor-pointer"
                      >
                        Access
                      </button>
                    )}
                    {canNotify && (
                      <button
                        type="button"
                        onClick={() =>
                          setNotifyTarget({
                            id: u.user_id,
                            username: u.username,
                            full_name: u.full_name,
                            email: u.email,
                          })
                        }
                        className="text-caption font-semibold text-turmeric-ink hover:underline cursor-pointer"
                      >
                        Notify
                      </button>
                    )}
                    <Link
                      href={`/admin/users/${u.user_id}`}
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
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0 || loading}
            onClick={() => {
              const next = Math.max(0, page - 1);
              setPage(next);
              void loadUsers({
                q: query.trim(),
                exam: examId,
                st: status,
                paid: paidOnly,
                sort: sortBy,
                p: next,
              });
            }}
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
            onClick={() => {
              const next = page + 1;
              setPage(next);
              void loadUsers({
                q: query.trim(),
                exam: examId,
                st: status,
                paid: paidOnly,
                sort: sortBy,
                p: next,
              });
            }}
          >
            Next →
          </Button>
        </div>
      )}
        </>
      )}

      <SendUserNotificationModal
        open={notifyTarget !== null}
        onClose={() => setNotifyTarget(null)}
        targetUser={notifyTarget}
        examOptions={exams.map((ex) => ({
          exam_id: ex.id,
          short_title: ex.short_title,
          slug: ex.slug,
        }))}
        onSent={(msg) => setNotifyFeedback(msg)}
      />

      <CreateUserModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        exams={exams}
        onCreated={(info) => {
          setNotifyFeedback(
            `Account @${info.username} (${info.email}) provisioned.`
          );
          void loadUsers({
            q: query.trim(),
            exam: examId,
            st: status,
            paid: paidOnly,
            sort: sortBy,
            p: 0,
          });
        }}
      />

      <ManageUserAccessModal
        open={accessTarget !== null}
        onClose={() => setAccessTarget(null)}
        targetUser={accessTarget}
        exams={exams}
        onUpdated={(msg) => {
          setNotifyFeedback(msg);
          void loadUsers({
            q: query.trim(),
            exam: examId,
            st: status,
            paid: paidOnly,
            sort: sortBy,
            p: page,
          });
        }}
      />
    </div>
  );
}
