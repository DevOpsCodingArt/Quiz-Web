"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/Button";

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

interface AdminAuditLogWorkspaceProps {
  initialLogs: AuditLogRow[];
  initialTotal: number;
}

const PAGE_SIZE = 50;

export function AdminAuditLogWorkspace({
  initialLogs,
  initialTotal,
}: AdminAuditLogWorkspaceProps) {
  const [logs, setLogs] = useState<AuditLogRow[]>(initialLogs);
  const [total, setTotal] = useState(initialTotal);
  const [actionFilter, setActionFilter] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);

  const loadLogs = useCallback(async (action: string, p: number) => {
    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data } = await supabase.rpc("admin_list_audit_logs", {
        p_actor_id: null,
        p_target_user_id: null,
        p_action: action.trim() || null,
        p_limit: PAGE_SIZE,
        p_offset: p * PAGE_SIZE,
      });
      const payload = (data ?? {}) as { total?: number; logs?: AuditLogRow[] };
      setTotal(payload.total ?? 0);
      setLogs(Array.isArray(payload.logs) ? payload.logs : []);
    } finally {
      setLoading(false);
    }
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-5 text-admin">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-display-m text-ink">
            Immutable Staff Audit Log
          </h1>
          <p className="text-caption font-mono text-ink-muted">
            Append-only log of every Control Room view &amp; mutation ({total}{" "}
            entries)
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(0);
            void loadLogs(actionFilter, 0);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            placeholder="Exact action e.g. fix_mcq_key"
            className="h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono"
          />
          <Button type="submit" variant="outline" size="sm" disabled={loading}>
            Filter
          </Button>
        </form>
      </div>

      <div className="sheet-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
              <th className="py-2.5 px-3">Timestamp</th>
              <th className="py-2.5 px-3">Actor</th>
              <th className="py-2.5 px-3">Action</th>
              <th className="py-2.5 px-3">Target</th>
              <th className="py-2.5 px-3">Reason / Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule text-caption">
            {logs.map((row) => (
              <tr key={row.id} className="hover:bg-paper-hover align-top">
                <td className="py-2.5 px-3 font-mono text-ink-muted whitespace-nowrap">
                  {row.created_at.slice(0, 19).replace("T", " ")}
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

      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 0 || loading}
            onClick={() => {
              const next = Math.max(0, page - 1);
              setPage(next);
              void loadLogs(actionFilter, next);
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
              void loadLogs(actionFilter, next);
            }}
          >
            Next →
          </Button>
        </div>
      )}
    </div>
  );
}
