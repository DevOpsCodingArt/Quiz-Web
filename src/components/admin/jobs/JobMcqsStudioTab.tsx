"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import type { AdminWhoAmI, StaffExamRow } from "@/lib/types/admin";
import { McqEditorModal, type StaffMcqRow } from "@/components/admin/McqEditorModal";
import { FixMcqKeyModal } from "@/components/admin/FixMcqKeyModal";
import { Button } from "@/components/ui/Button";

interface JobMcqsStudioTabProps {
  whoami: AdminWhoAmI;
  exam: StaffExamRow;
  initialItems: StaffMcqRow[];
  initialTotal: number;
  subjectFilter: number | null;
  onSubjectFilterChange: (subjectId: number | null) => void;
  onCatalogChange: () => void;
  onGoToSubjects: () => void;
}

interface ParsedBulkMcq {
  question: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  option_e: string;
  correct_option: string;
  explanation_why_md: string;
  explanation_extra_md: string;
  source_label: string;
}

const PAGE_SIZE = 30;

const SAMPLE_JSON = `[
  {
    "question": "Which article of the 1973 Constitution guarantees freedom of speech?",
    "option_a": "Article 17",
    "option_b": "Article 19",
    "option_c": "Article 21",
    "option_d": "Article 25",
    "correct_option": "B",
    "explanation_why_md": "Article 19 covers freedom of speech and expression subject to reasonable restrictions."
  }
]`;

const SAMPLE_CSV = `question,option_a,option_b,option_c,option_d,correct_option,explanation_why_md
"Who presented the Lahore Resolution in 1940?","Quaid-e-Azam","A.K. Fazlul Huq","Liaquat Ali Khan","Allama Iqbal","B","Moved by A.K. Fazlul Huq on 23 March 1940."`;

function splitCsvRow(line: string, delimiter: string): string[] {
  const cols: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cols.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function parseBulkInput(
  raw: string,
  mode: "json" | "csv"
): { items: ParsedBulkMcq[]; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { items: [], error: null };

  if (mode === "json") {
    try {
      const parsed = JSON.parse(trimmed);
      if (!Array.isArray(parsed)) {
        return { items: [], error: "JSON input must be an array [...] of MCQ objects." };
      }
      const items: ParsedBulkMcq[] = [];
      for (let idx = 0; idx < parsed.length; idx++) {
        const row = parsed[idx] as Record<string, unknown>;
        const q = String(row.question ?? "").trim();
        const a = String(row.option_a ?? "").trim();
        const b = String(row.option_b ?? "").trim();
        const c = String(row.option_c ?? "").trim();
        const d = String(row.option_d ?? "").trim();
        const e = String(row.option_e ?? "").trim();
        const key = String(row.correct_option ?? row.answer ?? "A").trim().toUpperCase();
        if (!q || !a || !b || !["A", "B", "C", "D", "E"].includes(key)) {
          return {
            items: [],
            error: `Row ${idx + 1}: requires question, option_a, option_b, and correct_option A-E.`,
          };
        }
        items.push({
          question: q,
          option_a: a,
          option_b: b,
          option_c: c,
          option_d: d,
          option_e: e,
          correct_option: key,
          explanation_why_md: String(row.explanation_why_md ?? row.why ?? "").trim(),
          explanation_extra_md: String(row.explanation_extra_md ?? row.extra ?? "").trim(),
          source_label: String(row.source_label ?? "Bulk Import").trim(),
        });
      }
      return { items, error: null };
    } catch (err) {
      return {
        items: [],
        error: err instanceof Error ? err.message : "Invalid JSON syntax.",
      };
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { items: [], error: null };

  const delimiter = lines[0].includes("|") ? "|" : lines[0].includes("\t") ? "\t" : ",";
  const firstCols = splitCsvRow(lines[0], delimiter).map((s) => s.toLowerCase());
  const hasHeader = firstCols[0] === "question" && firstCols.includes("option_a");
  const dataLines = hasHeader ? lines.slice(1) : lines;

  const items: ParsedBulkMcq[] = [];
  for (let idx = 0; idx < dataLines.length; idx++) {
    const cols = splitCsvRow(dataLines[idx], delimiter);
    const [q = "", a = "", b = "", c = "", d = "", rawKey = "A", why = "", extra = ""] = cols;
    const key = rawKey.trim().toUpperCase();
    if (!q.trim() || !a.trim() || !b.trim() || !["A", "B", "C", "D", "E"].includes(key)) {
      return {
        items: [],
        error: `Line ${idx + 1}: expected question, option_a, option_b, option_c, option_d, key (A-E), [why].`,
      };
    }
    items.push({
      question: q.trim(),
      option_a: a.trim(),
      option_b: b.trim(),
      option_c: c.trim(),
      option_d: d.trim(),
      option_e: "",
      correct_option: key,
      explanation_why_md: why.trim(),
      explanation_extra_md: extra.trim(),
      source_label: "Bulk Import",
    });
  }
  return { items, error: null };
}

export function JobMcqsStudioTab({
  whoami,
  exam,
  initialItems,
  initialTotal,
  subjectFilter,
  onSubjectFilterChange,
  onCatalogChange,
  onGoToSubjects,
}: JobMcqsStudioTabProps) {
  const [status, setStatus] = useState("");
  const [missingWhy, setMissingWhy] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<StaffMcqRow[]>(initialItems);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [fixTarget, setFixTarget] = useState<StaffMcqRow | null>(null);

  // Bulk importer state
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkMode, setBulkMode] = useState<"json" | "csv">("json");
  const [bulkSubjectId, setBulkSubjectId] = useState<number>(
    subjectFilter ?? exam.subjects[0]?.id ?? 0
  );
  const [bulkText, setBulkText] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkErr, setBulkErr] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  const loadMcqs = useCallback(
    async (opts: {
      subj: number | null;
      st: string;
      mw: boolean;
      q: string;
      p: number;
    }) => {
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setLoadError(null);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: rpcErr } = await supabase.rpc("staff_list_mcqs", {
          p_exam_id: exam.id,
          p_subject_id: opts.subj,
          p_status: opts.st || null,
          p_missing_why: opts.mw,
          p_query: opts.q,
          p_limit: PAGE_SIZE,
          p_offset: opts.p * PAGE_SIZE,
        });
        if (seq !== requestSeqRef.current) return;
        if (rpcErr) {
          setLoadError(formatAppError(rpcErr, "Could not load MCQs."));
          return;
        }
        const payload = (data ?? {}) as { total?: number; items?: StaffMcqRow[] };
        setTotal(payload.total ?? 0);
        setItems(Array.isArray(payload.items) ? payload.items : []);
      } catch (err) {
        if (seq === requestSeqRef.current) {
          setLoadError(formatAppError(err, "Could not load MCQs."));
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [exam.id]
  );

  useEffect(() => {
    if (!subjectFilter) return;
    let active = true;
    const supabase = createSupabaseBrowserClient();
    void (async () => {
      try {
        const { data, error: rpcErr } = await supabase.rpc("staff_list_mcqs", {
          p_exam_id: exam.id,
          p_subject_id: subjectFilter,
          p_status: null,
          p_missing_why: false,
          p_query: "",
          p_limit: PAGE_SIZE,
          p_offset: 0,
        });
        if (!active) return;
        if (rpcErr) {
          setLoadError(formatAppError(rpcErr, "Could not load subject MCQs."));
          return;
        }
        const payload = (data ?? {}) as { total?: number; items?: StaffMcqRow[] };
        setTotal(payload.total ?? 0);
        setItems(Array.isArray(payload.items) ? payload.items : []);
      } catch (err) {
        if (active) {
          setLoadError(formatAppError(err, "Could not load subject MCQs."));
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [exam.id, subjectFilter]);

  const parsedBulk = parseBulkInput(bulkText, bulkMode);

  async function handleBulkImport(e: React.FormEvent) {
    e.preventDefault();
    if (!bulkSubjectId) {
      setBulkErr("Select or create a subject first.");
      return;
    }
    if (parsedBulk.error || parsedBulk.items.length === 0) {
      setBulkErr(parsedBulk.error || "Paste at least one valid MCQ row.");
      return;
    }

    setBulkBusy(true);
    setBulkErr(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.rpc("staff_bulk_import_mcqs", {
        p_exam_id: exam.id,
        p_subject_id: bulkSubjectId,
        p_items: parsedBulk.items,
      });
      if (error) throw new Error(error.message);
      const res = (data ?? {}) as { inserted_count?: number; skipped_count?: number };
      setBanner(
        `Bulk import finished: ${res.inserted_count ?? 0} inserted, ${res.skipped_count ?? 0} skipped.`
      );
      setBulkText("");
      setBulkOpen(false);
      await loadMcqs({
        subj: subjectFilter,
        st: status,
        mw: missingWhy,
        q: query.trim(),
        p: 0,
      });
      onCatalogChange();
    } catch (err) {
      setBulkErr(err instanceof Error ? err.message : "Bulk import failed.");
    } finally {
      setBulkBusy(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-4">
      {exam.subjects.length === 0 && (
        <div className="rounded-sm border border-turmeric-border bg-turmeric-tint px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-caption">
          <span className="text-turmeric-ink font-semibold">
            This job has no subjects yet. Create at least one subject before adding or importing MCQs.
          </span>
          <Button type="button" variant="outline" size="sm" onClick={onGoToSubjects}>
            Go to Subjects Tab →
          </Button>
        </div>
      )}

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

      {banner && (
        <div className="rounded-sm border border-sabz-border bg-sabz-tint px-4 py-2.5 text-caption font-ui text-sabz font-medium flex items-center justify-between">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Action & Filter Bar */}
      <section className="sheet-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-caption font-mono text-ink-muted">
            {loading ? "Loading..." : `${total} MCQ(s) in ${exam.short_title}`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exam.subjects.length === 0}
              onClick={() => {
                if (!bulkOpen && subjectFilter) {
                  setBulkSubjectId(subjectFilter);
                }
                setBulkOpen((v) => !v);
              }}
            >
              {bulkOpen ? "Close Bulk Import" : "Bulk Import (JSON / CSV)"}
            </Button>
            <Button
              type="button"
              variant="lapis"
              size="sm"
              disabled={exam.subjects.length === 0}
              onClick={() => {
                setEditId(null);
                setEditorOpen(true);
              }}
            >
              + Add Single MCQ
            </Button>
            <Link
              href={`/admin/mcqs?exam=${exam.id}`}
              className="text-caption font-ui font-semibold text-lapis hover:underline px-1"
            >
              Full Bank ↗
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Subject"
            value={subjectFilter ?? ""}
            onChange={(e) => {
              const nextSubj = e.target.value ? Number(e.target.value) : null;
              onSubjectFilterChange(nextSubj);
              setPage(0);
              void loadMcqs({
                subj: nextSubj,
                st: status,
                mw: missingWhy,
                q: query.trim(),
                p: 0,
              });
            }}
            className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
          >
            <option value="">All Subjects</option>
            {exam.subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.question_count})
              </option>
            ))}
          </select>

          <select
            aria-label="Status"
            value={status}
            onChange={(e) => {
              const nextSt = e.target.value;
              setStatus(nextSt);
              setPage(0);
              void loadMcqs({
                subj: subjectFilter,
                st: nextSt,
                mw: missingWhy,
                q: query.trim(),
                p: 0,
              });
            }}
            className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
          >
            <option value="">All Status</option>
            <option value="verified">Verified</option>
            <option value="needs_review">Needs Review</option>
            <option value="archived">Archived</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-caption text-ink-soft cursor-pointer px-1">
            <input
              type="checkbox"
              checked={missingWhy}
              onChange={(e) => {
                const nextMw = e.target.checked;
                setMissingWhy(nextMw);
                setPage(0);
                void loadMcqs({
                  subj: subjectFilter,
                  st: status,
                  mw: nextMw,
                  q: query.trim(),
                  p: 0,
                });
              }}
              className="accent-lapis"
            />
            <span>Missing Why</span>
          </label>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(0);
              void loadMcqs({
                subj: subjectFilter,
                st: status,
                mw: missingWhy,
                q: query.trim(),
                p: 0,
              });
            }}
            className="flex-1 min-w-48 flex gap-1.5"
          >
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search question stem..."
              className="flex-1 h-9 px-3 rounded-sm border border-rule bg-paper text-caption text-ink"
            />
            <Button type="submit" variant="outline" size="sm">
              Search
            </Button>
          </form>
        </div>
      </section>

      {/* Collapsible Bulk Importer */}
      {bulkOpen && (
        <form onSubmit={handleBulkImport} className="sheet-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-ui font-semibold text-ink">
                Bulk Import MCQs into {exam.short_title}
              </h3>
              <p className="text-caption text-ink-muted">
                Deduplicated automatically per exam via content hash. Imported as verified MCQs.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setBulkText(bulkMode === "json" ? SAMPLE_JSON : SAMPLE_CSV)
                }
              >
                Load Sample
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-52">
              <label className="block text-caption text-ink-soft mb-1">
                Target Subject
              </label>
              <select
                value={bulkSubjectId}
                onChange={(e) => setBulkSubjectId(Number(e.target.value))}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
              >
                {exam.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Input Format
              </label>
              <div className="inline-flex rounded-sm border border-rule overflow-hidden">
                {(["json", "csv"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setBulkMode(m);
                      setBulkErr(null);
                    }}
                    className={`h-9 px-3 text-caption font-mono uppercase cursor-pointer ${
                      bulkMode === m
                        ? "bg-lapis text-on-lapis font-semibold"
                        : "bg-paper text-ink-soft hover:text-ink"
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <textarea
            rows={7}
            value={bulkText}
            onChange={(e) => {
              setBulkText(e.target.value);
              setBulkErr(null);
            }}
            placeholder={
              bulkMode === "json"
                ? '[{"question": "...", "option_a": "...", "option_b": "...", "option_c": "...", "option_d": "...", "correct_option": "A", "explanation_why_md": "..."}]'
                : "question,option_a,option_b,option_c,option_d,correct_option,explanation_why_md"
            }
            className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-caption font-mono">
              {parsedBulk.error ? (
                <span className="text-sindoor">{parsedBulk.error}</span>
              ) : (
                <span className="text-ink-muted">
                  Parsed {parsedBulk.items.length} valid MCQ(s)
                </span>
              )}
            </span>
            <div className="flex items-center gap-2">
              {bulkErr && <span className="text-caption text-sindoor">{bulkErr}</span>}
              <Button
                type="submit"
                variant="lapis"
                size="sm"
                disabled={bulkBusy || !!parsedBulk.error || parsedBulk.items.length === 0}
              >
                {bulkBusy
                  ? "Importing..."
                  : `Import ${parsedBulk.items.length} MCQ(s)`}
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* Scoped MCQ Table */}
      <div className="sheet-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
              <th className="py-2.5 px-3">ID</th>
              <th className="py-2.5 px-3">Subject</th>
              <th className="py-2.5 px-3">Stem</th>
              <th className="py-2.5 px-3">Key</th>
              <th className="py-2.5 px-3">Why</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {items.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 px-4 text-center text-caption text-ink-muted">
                  No MCQs match the current filter. Click &ldquo;+ Add Single MCQ&rdquo; or &ldquo;Bulk Import&rdquo; above.
                </td>
              </tr>
            ) : (
              items.map((m) => (
                <tr key={m.mcq_id} className="hover:bg-paper-hover">
                  <td className="py-2.5 px-3 font-mono text-caption text-ink-muted">
                    #{m.mcq_id}
                  </td>
                  <td className="py-2.5 px-3 text-caption whitespace-nowrap">
                    {m.subject_name}
                  </td>
                  <td className="py-2.5 px-3 max-w-md truncate font-read text-ink">
                    {m.question}
                  </td>
                  <td className="py-2.5 px-3 font-mono font-semibold text-lapis">
                    {m.correct_option}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-caption">
                    {m.has_why ? (
                      <span className="text-sabz">✓</span>
                    ) : (
                      <span className="text-sindoor">Missing</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-caption uppercase">
                    {m.status}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditId(m.mcq_id);
                        setEditorOpen(true);
                      }}
                      className="text-caption font-semibold text-lapis hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    {whoami.is_superadmin && (
                      <button
                        type="button"
                        onClick={() => setFixTarget(m)}
                        className="text-caption font-semibold text-turmeric-ink hover:underline cursor-pointer"
                      >
                        Fix Key
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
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
              void loadMcqs({
                subj: subjectFilter,
                st: status,
                mw: missingWhy,
                q: query.trim(),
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
              void loadMcqs({
                subj: subjectFilter,
                st: status,
                mw: missingWhy,
                q: query.trim(),
                p: next,
              });
            }}
          >
            Next →
          </Button>
        </div>
      )}

      <McqEditorModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        examId={exam.id}
        subjects={exam.subjects}
        mcqId={editId}
        defaultSubjectId={subjectFilter}
        onSaved={(msg) => {
          setBanner(msg);
          void loadMcqs({
            subj: subjectFilter,
            st: status,
            mw: missingWhy,
            q: query.trim(),
            p: page,
          });
          onCatalogChange();
        }}
      />

      <FixMcqKeyModal
        mcq={fixTarget}
        onClose={() => setFixTarget(null)}
        onFixed={(res) => {
          setBanner(
            `Answer key fixed to ${res.new_correct_option} — re-graded ${res.regraded_users} candidate(s) & ${res.regraded_attempts} attempt(s).`
          );
          void loadMcqs({
            subj: subjectFilter,
            st: status,
            mw: missingWhy,
            q: query.trim(),
            p: page,
          });
        }}
      />
    </div>
  );
}
