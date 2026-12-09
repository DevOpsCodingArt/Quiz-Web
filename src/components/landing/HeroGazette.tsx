import type { CSSProperties } from "react";
import type { SampleMcq } from "@/lib/data/featured-jobs";
import { Button } from "@/components/ui/Button";
import { SampleMcqCard } from "./SampleMcqCard";

interface HeroGazetteProps {
  sampleMcq: SampleMcq | null;
}

export function HeroGazette({ sampleMcq }: HeroGazetteProps) {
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

          {/* Crisp Editorial Capability Strip */}
          <dl
            style={{ "--i": 4 } as CSSProperties}
            className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-6 mt-4 border-t border-rule max-w-xl"
          >
            <div>
              <dt className="text-caption font-mono uppercase text-ink-muted">
                Smart Pools
              </dt>
              <dd className="text-ui font-ui font-semibold text-ink mt-1">
                Unseen · Wrong · Mix
              </dd>
            </div>
            <div>
              <dt className="text-caption font-mono uppercase text-ink-muted">
                Custom Pacing
              </dt>
              <dd className="text-ui font-ui font-semibold text-ink mt-1">
                Your Count &amp; Timer
              </dd>
            </div>
            <div>
              <dt className="text-caption font-mono uppercase text-ink-muted">
                Mistake Loop
              </dt>
              <dd className="text-ui font-ui font-semibold text-ink mt-1">
                2x Correct to Clear
              </dd>
            </div>
          </dl>
        </div>

        {/* Right Interactive Exam Sheet (5 cols) */}
        <div className="lg:col-span-5">
          {sampleMcq ? (
            <SampleMcqCard mcq={sampleMcq} />
          ) : (
            <div className="sheet-card border-t-3 border-t-lapis p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-rule">
                <span className="text-caption font-mono uppercase text-lapis font-semibold">
                  Live Exam Sheet Preview
                </span>
                <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-mono text-ink-soft">
                  Awaiting Publish
                </span>
              </div>
              <div className="space-y-2">
                <h2 className="font-display text-display-m text-ink">
                  Interactive MCQ &amp; Why Margin Sheet
                </h2>
                <p className="text-ui font-ui text-ink-soft">
                  Live sample questions from published job banks appear here once
                  an administrator publishes a job track and verifies its first
                  subject MCQs.
                </p>
              </div>
              <dl className="grid grid-cols-2 gap-3 p-3.5 rounded-sm bg-sunk border border-rule text-caption font-mono">
                <div>
                  <dt className="uppercase text-ink-muted">Prepare Feedback</dt>
                  <dd className="text-ink font-semibold mt-0.5">
                    Instant Why &amp; Extra Notes
                  </dd>
                </div>
                <div>
                  <dt className="uppercase text-ink-muted">Mock Rules</dt>
                  <dd className="text-ink font-semibold mt-0.5">
                    Per-Job Pattern &amp; Timer
                  </dd>
                </div>
              </dl>
              <Button href="/jobs" variant="outline" size="sm" className="w-full">
                Check Open Job Tracks →
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
