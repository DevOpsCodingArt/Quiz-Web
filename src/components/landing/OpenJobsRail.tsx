import type { FeaturedJob } from "@/lib/data/featured-jobs";
import { AdmitJobCard } from "@/components/ui/AdmitJobCard";

interface OpenJobsRailProps {
  jobs: FeaturedJob[];
}

export function OpenJobsRail({ jobs }: OpenJobsRailProps) {
  return (
    <section
      id="jobs"
      className="border-t border-rule bg-sunk/55 py-14 lg:py-16"
    >
      <div className="mx-auto max-w-app px-4 sm:px-6 lg:px-8 space-y-7">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1.5">
            <p className="text-caption font-mono uppercase text-turmeric-ink">
              Exam Catalog
            </p>
            <h2 className="font-display text-display-l text-ink">
              Open Job Tracks
            </h2>
          </div>
          <p className="max-w-md text-ui font-ui text-ink-soft">
            Every job maintains its own question bank, mock test pattern, and
            isolated readiness score.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {jobs.map((job) => (
            <AdmitJobCard key={job.slug} job={job} />
          ))}
        </div>
      </div>
    </section>
  );
}
