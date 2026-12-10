"use client";

import type { JobSubjectProgress } from "@/lib/types/candidate";

interface PrepareSubjectsSectionProps {
  subjects: JobSubjectProgress[];
  selectedSubjectIds: number[];
  subjectsExpanded: boolean;
  onToggleExpanded: () => void;
  onToggleSubject: (subjectId: number) => void;
  onSelectAll: () => void;
}

export function PrepareSubjectsSection({
  subjects,
  selectedSubjectIds,
  subjectsExpanded,
  onToggleExpanded,
  onToggleSubject,
  onSelectAll,
}: PrepareSubjectsSectionProps) {
  const allSelected = selectedSubjectIds.length === 0;

  return (
    <fieldset className="rounded-md border border-rule-strong bg-paper p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule-strong pb-3">
        <legend className="flex items-center gap-2.5 text-heading font-ui font-semibold text-ink">
          <span
            aria-hidden="true"
            className="inline-flex size-6 items-center justify-center rounded-xs bg-lapis text-on-lapis font-mono text-caption font-bold shrink-0"
          >
            4
          </span>
          <span>Syllabus Subjects</span>
        </legend>

        <button
          type="button"
          aria-expanded={subjectsExpanded}
          onClick={onToggleExpanded}
          className="inline-flex items-center px-3 py-1.5 rounded-xs border border-lapis-border bg-lapis-tint hover:bg-paper-hover text-caption font-ui font-semibold text-lapis cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lapis focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
        >
          {subjectsExpanded
            ? "Collapse subjects ▴"
            : allSelected
              ? `All ${subjects.length} Subjects · Change ▾`
              : `${selectedSubjectIds.length} of ${subjects.length} Selected · Edit ▾`}
        </button>
      </div>

      {!subjectsExpanded ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-caption font-ui">
            {allSelected ? (
              <span className="inline-flex items-center px-3 py-1.5 rounded-xs border-2 border-lapis bg-lapis-tint text-ink font-semibold">
                All {subjects.length} Syllabus Subjects (weighted by official paper)
              </span>
            ) : (
              subjects
                .filter((s) => selectedSubjectIds.includes(s.subject_id))
                .map((s) => (
                  <span
                    key={s.subject_id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs border-2 border-lapis bg-lapis-tint text-ink font-semibold"
                  >
                    <span>{s.name}</span>
                    <span className="font-mono text-lapis">
                      {s.total_mcqs}Q
                    </span>
                  </span>
                ))
            )}
          </div>
          <p className="text-caption font-ui text-ink-soft">
            {allSelected
              ? "Click Change above to focus this paper on specific subjects."
              : "Pool counts above reflect only your selected subjects."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-rule-strong bg-sunk px-3 py-2 text-caption font-ui">
            <span className="text-ink font-medium">
              Leave all unchecked to include every subject proportionally.
            </span>
            <button
              type="button"
              onClick={onSelectAll}
              className="px-2.5 py-1 rounded-xs border border-lapis-border bg-sheet hover:bg-paper-hover font-semibold text-lapis cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lapis"
            >
              Reset to All ({subjects.length})
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {subjects.map((s) => {
              const checked = selectedSubjectIds.includes(s.subject_id);
              return (
                <label
                  key={s.subject_id}
                  className={`flex items-center justify-between gap-2.5 px-3.5 py-3 rounded-sm text-ui font-ui cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-lapis focus-within:ring-offset-2 focus-within:ring-offset-paper ${
                    checked
                      ? "border-2 border-lapis bg-lapis-tint text-ink font-semibold shadow-stamp"
                      : "border border-rule-strong bg-sheet text-ink hover:bg-paper-hover hover:border-lapis-border"
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleSubject(s.subject_id)}
                      className="size-4 accent-lapis shrink-0 cursor-pointer"
                    />
                    <span className="truncate">{s.name}</span>
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold shrink-0 ${
                      checked
                        ? "border-lapis bg-lapis text-on-lapis"
                        : "border-rule-strong bg-sunk text-ink"
                    }`}
                  >
                    {s.weight_pct}% · {s.total_mcqs}Q
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </fieldset>
  );
}
