import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublicJobDetail } from "@/lib/data/public-catalog";
import { GazetteHeader } from "@/components/layout/GazetteHeader";
import { GazetteFooter } from "@/components/layout/GazetteFooter";
import { PublicSamplePaper } from "@/components/public/PublicSamplePaper";

interface PublicJobPageProps {
  params: Promise<{ slug: string }>;
}

function JobDetailSkeleton() {
  return (
    <div className="mx-auto w-full max-w-app px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      <div className="h-52 rounded-md bg-sheet border border-rule" />
      <div className="h-64 rounded-md bg-sheet border border-rule" />
    </div>
  );
}

async function PublicJobDetailContent({ params }: PublicJobPageProps) {
  const { slug } = await params;
  const data = await getPublicJobDetail(slug);
  if (!data) notFound();

  const { job, samples } = data;
  const negLabel =
    job.negativePenalty > 0
      ? `-${job.negativePenalty.toFixed(2)} per wrong`
      : "No negative marking";
  const employmentLabel =
    job.employmentType === "contract"
      ? `Contract${job.contractDuration ? ` · ${job.contractDuration}` : ""}`
      : "Permanent";
  const pricePkr = job.accessPricePkr ?? 0;
  const isOpenFree = job.accessPolicy === "open_free";

  return (
    <main className="flex-1 mx-auto w-full max-w-app px-4 sm:px-6 lg:px-8 py-10 sm:py-12 space-y-10">
      <Link
        href="/jobs"
        className="inline-block text-caption font-ui font-semibold text-lapis hover:underline"
      >
        ← All Open Job Tracks
      </Link>

      {/* Admit-Card Hero Banner */}
      <section className="gazette-frame p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-3 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2 text-caption font-mono">
            <span className="px-2 py-0.5 rounded-xs border border-lapis-border bg-lapis-tint text-lapis font-semibold uppercase">
              {job.agencyShort}
            </span>
            <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-ink-soft uppercase">
              {employmentLabel}
            </span>
            <span
              className={`px-2 py-0.5 rounded-xs border uppercase font-semibold ${
                isOpenFree
                  ? "border-sabz-border bg-sabz-tint text-sabz"
                  : "border-lapis-border bg-lapis-tint text-lapis"
              }`}
            >
              {isOpenFree
                ? "Free Open Access"
                : pricePkr > 0
                  ? `Pass: PKR ${pricePkr}`
                  : "Approval Required"}
            </span>
            <span className="text-ink-muted uppercase">{job.bpsScale}</span>
            {job.department && (
              <>
                <span className="text-rule-strong">·</span>
                <span className="text-ink-soft font-ui">{job.department}</span>
              </>
            )}
          </div>

          <h1 className="font-display text-display-l text-ink leading-tight">
            {job.title}
          </h1>

          {job.description && (
            <p className="font-read text-body text-ink-soft">
              {job.description}
            </p>
          )}

          <dl className="flex flex-wrap gap-x-6 gap-y-2 pt-2 text-caption font-mono text-ink-soft">
            <div>
              <dt className="inline text-ink-muted">Pattern: </dt>
              <dd className="inline font-semibold text-ink">
                {job.mockQuestions} MCQs · {job.mockMinutes} mins
              </dd>
            </div>
            <div>
              <dt className="inline text-ink-muted">Marking: </dt>
              <dd className="inline font-semibold text-ink">{negLabel}</dd>
            </div>
            <div>
              <dt className="inline text-ink-muted">Pass: </dt>
              <dd className="inline font-semibold text-ink">
                {job.passingPercentage}%
              </dd>
            </div>
            <div>
              <dt className="inline text-ink-muted">Bank: </dt>
              <dd className="inline font-semibold text-ink">
                {job.totalMcqs.toLocaleString()} Verified MCQs
              </dd>
            </div>
          </dl>
        </div>

        <div className="shrink-0 flex flex-col gap-2.5 sm:min-w-60">
          <Link
            href={`/login?job=${encodeURIComponent(job.slug)}`}
            className="btn-turmeric inline-flex items-center justify-center min-h-12 px-6 text-ui font-ui font-semibold text-center"
          >
            {isOpenFree ? "Start Free Preparation →" : "Sign In / Request Access →"}
          </Link>
          {job.applyUrl && (
            <a
              href={job.applyUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center min-h-10 px-4 rounded-sm border border-rule bg-sheet hover:bg-paper-hover text-caption font-ui font-semibold text-lapis text-center"
            >
              Official Apply Portal ↗
            </a>
          )}
          <p className="text-caption font-mono text-ink-muted text-center">
            {isOpenFree
              ? "100% Free Open Access · Unlimited Mocks"
              : "Request access after sign-in · Verified bank & timed mocks"}
          </p>
        </div>
      </section>

      {/* Syllabus Weight Ledger & Cutoff Guidance */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 sheet-card overflow-hidden">
          <div className="px-5 py-4 border-b border-rule bg-sunk flex items-center justify-between">
            <h2 className="text-section font-ui font-semibold text-ink">
              Official Syllabus Weight Ledger
            </h2>
            <span className="text-caption font-mono text-ink-muted">
              {job.subjects.length} Subjects
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-rule text-caption font-mono uppercase text-ink-muted">
                  <th className="py-2.5 px-4">Subject</th>
                  <th className="py-2.5 px-3 text-right">Exam Weight</th>
                  <th className="py-2.5 px-3 text-right">Mock Qs</th>
                  <th className="py-2.5 px-4 text-right">Bank MCQs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-ui font-ui">
                {job.subjects.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 px-4 font-medium text-ink">
                      {s.name}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-caption">
                      {s.weightPct}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-caption text-ink-soft">
                      ~{s.mockAllocation}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-caption font-semibold text-lapis">
                      {s.questionCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <aside className="lg:col-span-4 space-y-4">
          {job.cutoffGuidance && (
            <div className="sheet-card p-5 space-y-2">
              <h2 className="text-caption font-mono uppercase text-turmeric-ink font-semibold">
                Merit &amp; Cutoff Guidance
              </h2>
              <p className="font-read text-ui text-ink-soft whitespace-pre-line">
                {job.cutoffGuidance}
              </p>
            </div>
          )}

          {job.announcements.length > 0 && (
            <div className="sheet-card p-5 space-y-3">
              <h2 className="text-caption font-mono uppercase text-lapis font-semibold">
                Official Notices
              </h2>
              <ul className="divide-y divide-rule text-caption">
                {job.announcements.map((a) => (
                  <li key={a.id} className="py-2 first:pt-0 last:pb-0 space-y-1">
                    <p className="font-ui font-semibold text-ink">{a.title}</p>
                    {a.bodyMd && (
                      <p className="font-read text-ink-soft">{a.bodyMd}</p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </section>

      {/* Interactive 10-MCQ Sample Paper */}
      <PublicSamplePaper
        samples={samples}
        jobSlug={job.slug}
        jobShortTitle={job.shortTitle}
        totalMcqs={job.totalMcqs}
      />
    </main>
  );
}

export default function PublicJobDetailPage({ params }: PublicJobPageProps) {
  return (
    <div className="min-h-dvh flex flex-col bg-kashi grain">
      <GazetteHeader />
      <Suspense fallback={<JobDetailSkeleton />}>
        <PublicJobDetailContent params={params} />
      </Suspense>
      <GazetteFooter />
    </div>
  );
}
