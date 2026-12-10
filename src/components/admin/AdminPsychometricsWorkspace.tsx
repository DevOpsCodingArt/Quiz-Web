"use client";

import { useCallback, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import type { AdminWhoAmI, StaffExamRow } from "@/lib/types/admin";
import { AdminMcqSubnav } from "@/components/admin/AdminMcqSubnav";
import { FixMcqKeyModal } from "@/components/admin/FixMcqKeyModal";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";

export interface PsychometricRow {
  mcq_id: number;
  subject_name: string;
  question: string;
  correct_option: string;
  attempts: number;
  p_value: number | null;
  pct_a: number;
  pct_b: number;
  pct_c: number;
  pct_d: number;
  pct_e: number;
  avg_time_ms: number;
  suspect_wrong_key: boolean;
}

interface AdminPsychometricsWorkspaceProps {
  whoami: AdminWhoAmI;
  exams: StaffExamRow[];
  initialExamId: number;
  initialItems: PsychometricRow[];
  initialTotal: number;
}

export function AdminPsychometricsWorkspace({
  whoami,
  exams,
  initialExamId,
  initialItems,
  initialTotal,
}: AdminPsychometricsWorkspaceProps) {
  const [examId, setExamId] = useState(initialExamId);
  const [suspectOnly, setSuspectOnly] = useState(false);
  const [items, setItems] = useState<PsychometricRow[]>(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fixTarget, setFixTarget] = useState<PsychometricRow | null>(null);

  const loadData = useCallback(async (ex: number, suspect: boolean) => {
    if (ex <= 0) {
      setTotal(0);
      setItems([]);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc(
        "admin_list_item_psychometrics",
        {
          p_exam_id: ex,
          p_suspect_only: suspect,
          p_limit: 50,
          p_offset: 0,
        }
      );
      if (rpcErr) {
        setErrorMsg(
          formatAppError(rpcErr, "Could not load item psychometrics.")
        );
        return;
      }
      const payload = (data ?? {}) as {
        total?: number;
        items?: PsychometricRow[];
      };
      setTotal(payload.total ?? 0);
      setItems(Array.isArray(payload.items) ? payload.items : []);
    } catch (err) {
      setErrorMsg(formatAppError(err, "Could not load item psychometrics."));
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <div className="space-y-5 text-admin">
      <div>
        <h1 className="font-display text-display-m text-ink">
          Item Psychometrics &amp; Suspect Keys
        </h1>
        <p className="text-caption font-mono text-ink-muted">
          Auto-flags items where attempts ≥ 20, p-value &lt; 0.20, and a wrong
          distractor &gt; 50% ({loading ? "Loading..." : `${total} items`})
        </p>
      </div>

      <AdminMcqSubnav />

      {errorMsg && (
        <div
          role="alert"
          className="rounded-sm border border-sindoor-border bg-sindoor-tint px-4 py-2.5 text-caption font-ui text-sindoor font-medium flex items-center justify-between"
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

      {banner && (
        <div className="rounded-sm border border-sabz-border bg-sabz-tint px-4 py-2.5 text-caption text-sabz font-medium flex justify-between">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
            ✕
          </button>
        </div>
      )}

      <div className="sheet-card p-3.5 flex flex-wrap items-center gap-3">
        <select
          aria-label="Job"
          value={examId}
          disabled={exams.length === 0}
          onChange={(e) => {
            const next = Number(e.target.value);
            setExamId(next);
            void loadData(next, suspectOnly);
          }}
          className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption"
        >
          {exams.length === 0 ? (
            <option value={0}>No job tracks yet</option>
          ) : (
            exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.short_title}
              </option>
            ))
          )}
        </select>

        <label className="inline-flex items-center gap-1.5 text-caption text-ink-soft cursor-pointer">
          <input
            type="checkbox"
            checked={suspectOnly}
            onChange={(e) => {
              const next = e.target.checked;
              setSuspectOnly(next);
              void loadData(examId, next);
            }}
            className="accent-lapis"
          />
          <span>Suspect Wrong Key Only</span>
        </label>
      </div>

      {items.length === 0 ? (
        <JaaliEmptyState
          title="No Psychometric Rows Match"
          description="Item psychometrics refresh every 15 minutes as candidates answer questions."
        />
      ) : (
        <div className="sheet-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                <th className="py-2 px-3">MCQ</th>
                <th className="py-2 px-3">Stem</th>
                <th className="py-2 px-2 text-right">Tries</th>
                <th className="py-2 px-2 text-right">p-val</th>
                <th className="py-2 px-2 text-right">A / B / C / D %</th>
                <th className="py-2 px-2 text-right">Avg Time</th>
                <th className="py-2 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {items.map((it) => (
                <tr key={it.mcq_id} className="hover:bg-paper-hover">
                  <td className="py-2.5 px-3 font-mono text-caption whitespace-nowrap">
                    #{it.mcq_id} · Key {it.correct_option}
                    {it.suspect_wrong_key && (
                      <span className="block text-sindoor font-semibold uppercase">
                        Suspect Key
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 max-w-md truncate font-read">
                    {it.question}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono">
                    {it.attempts}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono">
                    {it.p_value !== null ? Number(it.p_value).toFixed(2) : "—"}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono text-caption whitespace-nowrap">
                    {it.pct_a}/{it.pct_b}/{it.pct_c}/{it.pct_d}
                  </td>
                  <td className="py-2.5 px-2 text-right font-mono text-caption">
                    {Math.round((it.avg_time_ms || 0) / 1000)}s
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {whoami.is_superadmin && (
                      <button
                        type="button"
                        onClick={() => setFixTarget(it)}
                        className="text-caption font-semibold text-turmeric-ink hover:underline cursor-pointer"
                      >
                        Fix Key
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <FixMcqKeyModal
        mcq={fixTarget}
        onClose={() => setFixTarget(null)}
        onFixed={(res) => {
          setBanner(
            `Key fixed to ${res.new_correct_option} — re-graded ${res.regraded_users} candidate(s).`
          );
          void loadData(examId, suspectOnly);
        }}
      />
    </div>
  );
}
