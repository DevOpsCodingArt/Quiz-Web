import Link from "next/link";
import type { JobSubjectProgress } from "@/lib/types/candidate";
import { InkProgressBar } from "@/components/ui/InkProgressBar";

interface SubjectLedgerTableProps {
  subjects: JobSubjectProgress[];
  jobSlug: string;
  readOnly?: boolean;
}

export function SubjectLedgerTable({
  subjects,
  jobSlug,
  readOnly = false,
}: SubjectLedgerTableProps) {
  return (
    <section className="sheet-card overflow-hidden">
      <div className="px-5 py-4 border-b border-rule flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-section font-ui font-semibold text-ink">
            Syllabus Subject Ledger
          </h2>
          <p className="text-caption font-ui text-ink-muted">
            Sorted weakest mastery first, weighted by official exam allocation
          </p>
        </div>
        <span className="text-caption font-mono text-ink-muted">
          {subjects.length} subjects
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
              <th className="py-2.5 px-4 font-semibold">Subject</th>
              <th className="py-2.5 px-3 font-semibold text-right">Weight</th>
              <th className="py-2.5 px-3 font-semibold text-right">Coverage</th>
              <th className="py-2.5 px-3 font-semibold text-right">Accuracy</th>
              <th className="py-2.5 px-3 font-semibold min-w-36">Mastery</th>
              <th className="py-2.5 px-3 font-semibold text-right">Wrong</th>
              {!readOnly && (
                <th className="py-2.5 px-4 font-semibold text-right">Action</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-rule text-ui font-ui">
            {subjects.map((subj, idx) => {
              const mastery = Math.round(Number(subj.mastery_pct || 0));
              const acc = Math.round(Number(subj.accuracy_pct || 0));
              const isPriorityWeak = idx === 0 && subj.weight_pct >= 10;

              return (
                <tr
                  key={subj.subject_id}
                  className={`hover:bg-paper-hover transition-colors ${
                    isPriorityWeak ? "border-l-3 border-l-turmeric" : ""
                  }`}
                >
                  <td className="py-3 px-4 font-medium text-ink">
                    <span>{subj.name}</span>
                    {isPriorityWeak && (
                      <span className="ml-2 inline-block px-1.5 py-0.5 rounded-xs border border-turmeric-border bg-turmeric-tint text-turmeric-ink text-caption font-mono uppercase">
                        Priority
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-caption text-ink-soft whitespace-nowrap">
                    {subj.weight_pct}%
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-caption text-ink whitespace-nowrap">
                    {subj.seen_count}/{subj.total_mcqs}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-caption text-ink-soft whitespace-nowrap">
                    {subj.seen_count > 0 ? `${acc}%` : "—"}
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1">
                        <InkProgressBar
                          value={mastery}
                          tone={
                            mastery >= 75
                              ? "sabz"
                              : mastery >= 40
                                ? "lapis"
                                : "sindoor"
                          }
                          index={idx}
                          label={`${subj.name} mastery ${mastery}%`}
                        />
                      </div>
                      <span className="text-caption font-mono font-semibold text-ink w-9 text-right">
                        {mastery}%
                      </span>
                    </div>
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-mono text-caption font-semibold ${
                      subj.wrong_pool_count > 0
                        ? "text-sindoor"
                        : "text-ink-muted"
                    }`}
                  >
                    {subj.wrong_pool_count}
                  </td>
                  {!readOnly && (
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <Link
                        href={`/jobs/${jobSlug}/prepare?subject=${subj.subject_id}&pool=mix&count=20`}
                        className="text-caption font-ui font-semibold text-lapis hover:underline"
                      >
                        Practice →
                      </Link>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
