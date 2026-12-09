"use client";

import { useMemo, useState } from "react";
import type { FeaturedJob } from "@/lib/data/featured-jobs";
import { AdmitJobCard } from "@/components/ui/AdmitJobCard";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";

interface PublicJobsCatalogProps {
  jobs: FeaturedJob[];
}

export function PublicJobsCatalog({ jobs }: PublicJobsCatalogProps) {
  const [agency, setAgency] = useState<string>("ALL");
  const [query, setQuery] = useState<string>("");

  const agencies = useMemo(() => {
    const uniq = Array.from(new Set(jobs.map((j) => j.agencyShort)));
    return ["ALL", ...uniq];
  }, [jobs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs.filter((j) => {
      if (agency !== "ALL" && j.agencyShort !== agency) return false;
      if (!q) return true;
      return (
        j.title.toLowerCase().includes(q) ||
        j.agencyShort.toLowerCase().includes(q) ||
        j.agencyName.toLowerCase().includes(q) ||
        j.bpsScale.toLowerCase().includes(q)
      );
    });
  }, [jobs, agency, query]);

  if (jobs.length === 0) {
    return (
      <JaaliEmptyState
        title="No Open Job Tracks Published Yet"
        description="Published competitive job tracks and sample papers will appear here as soon as they go live."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Filter Strip */}
      <div className="sheet-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {agencies.map((ag) => (
            <button
              key={ag}
              type="button"
              onClick={() => setAgency(ag)}
              className={`px-3 py-1.5 rounded-xs border text-caption font-mono uppercase cursor-pointer transition-colors ${
                agency === ag
                  ? "border-lapis bg-lapis text-on-lapis font-semibold"
                  : "border-rule bg-sunk text-ink-soft hover:text-ink"
              }`}
            >
              {ag === "ALL" ? `All (${jobs.length})` : ag}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search post title, agency, or BS scale..."
          aria-label="Search open jobs"
          className="sm:w-72 h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink placeholder:text-ink-muted"
        />
      </div>

      {filtered.length === 0 ? (
        <JaaliEmptyState
          title="No Matching Job Tracks"
          description="Try selecting All agencies or clearing your search query."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filtered.map((job) => (
            <AdmitJobCard
              key={job.slug}
              job={job}
              href={`/jobs/${job.slug}`}
              ctaLabel="Syllabus & Sample"
            />
          ))}
        </div>
      )}
    </div>
  );
}
