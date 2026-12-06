import type { CSSProperties } from "react";
import type { SampleMcq } from "@/lib/data/featured-jobs";
import { Button } from "@/components/ui/Button";
import { SampleMcqCard } from "./SampleMcqCard";

interface HeroGazetteProps {
  sampleMcq: SampleMcq;
  totalJobs: number;
  totalMcqs: number;
}

export function HeroGazette({
  sampleMcq,
  totalJobs,
  totalMcqs,
}: HeroGazetteProps) {
  return (
    <section className="mx-auto max-w-app px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:pt-16 lg:pb-20">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        {/* Left Editorial Column (7 cols) */}
        <div className="lg:col-span-7 reveal-stagger space-y-6">
          <div
            style={{ "--i": 0 } as CSSProperties}
            className="inline-flex items-center gap-2.5 px-3 py-1 rounded-sm border border-rule-strong bg-sheet text-caption font-mono uppercase text-ink-soft"
          >
            <span className="size-2 rounded-bubble bg-turmeric" aria-hidden="true" />
            <span>Job-Isolated Exam Preparation</span>
          </div>

          <h1
            style={{ "--i": 1 } as CSSProperties}
            className="font-display text-display-xl text-ink"
          >
            Prepare for the exact job test. Master every mistake.
          </h1>

          <p
            style={{ "--i": 2 } as CSSProperties}
            className="max-w-xl text-stem font-read text-ink-soft"
          >
            Choose your target post, drill{" "}
            <strong className="font-semibold text-ink">
              Unseen, Wrong, or Mix
            </strong>{" "}
            MCQs on your own timer with instant{" "}
            <strong className="font-semibold text-ink">Why &amp; Extra Info</strong>{" "}
            notes, then test yourself under real exam marking—with progress kept
            strictly separate for each job.
          </p>

          <div
            style={{ "--i": 3 } as CSSProperties}
            className="flex flex-wrap items-center gap-3 pt-1"
          >
            <Button href="/login" variant="turmeric" size="lg">
              Sign In to Prepare
              <span aria-hidden="true">→</span>
            </Button>
            <Button href="#jobs" variant="outline" size="lg">
              View Open Jobs
            </Button>
          </div>

          {/* Crisp Editorial Ledger Strip */}
          <dl
            style={{ "--i": 4 } as CSSProperties}
            className="grid grid-cols-3 gap-4 pt-6 mt-4 border-t border-rule max-w-lg"
          >
            <div>
              <dt className="text-caption font-ui uppercase text-ink-muted">
                Active Tracks
              </dt>
              <dd className="text-num-l font-mono font-bold text-ink mt-1">
                {String(totalJobs).padStart(2, "0")} Jobs
              </dd>
            </div>
            <div>
              <dt className="text-caption font-ui uppercase text-ink-muted">
                Verified Bank
              </dt>
              <dd className="text-num-l font-mono font-bold text-ink mt-1">
                {totalMcqs.toLocaleString()}
              </dd>
            </div>
            <div>
              <dt className="text-caption font-ui uppercase text-ink-muted">
                Tracking
              </dt>
              <dd className="text-num-l font-mono font-bold text-ink mt-1">
                Per-Job
              </dd>
            </div>
          </dl>
        </div>

        {/* Right Interactive Exam Sheet (5 cols) */}
        <div className="lg:col-span-5">
          <SampleMcqCard mcq={sampleMcq} />
        </div>
      </div>
    </section>
  );
}
