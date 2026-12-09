import type { FeaturedJob } from "@/lib/data/featured-jobs";
import { AdmitJobCard } from "@/components/ui/AdmitJobCard";
import { Button } from "@/components/ui/Button";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";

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

        {jobs.length === 0 ? (
          <JaaliEmptyState
            title="No Open Job Tracks Published Yet"
            description="Published PPSC, PSCA, FPSC, and NTS job preparation banks will appear here once added by our editorial team."
            action={
              <Button href="/guides" variant="outline" size="sm">
                Read Strategy Guides →
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {jobs.map((job) => (
              <AdmitJobCard key={job.slug} job={job} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
