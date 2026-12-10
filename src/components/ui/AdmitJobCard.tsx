import Link from "next/link";
import type { AgencyAccent, FeaturedJob } from "@/lib/data/featured-jobs";

const ACCENT_BORDER: Record<AgencyAccent, string> = {
  ppsc: "border-t-agency-ppsc",
  psca: "border-t-agency-psca",
  fpsc: "border-t-agency-fpsc",
  nts: "border-t-agency-nts",
};

const ACCENT_BADGE: Record<AgencyAccent, string> = {
  ppsc: "text-lapis bg-lapis-tint border-lapis-border",
  psca: "text-firoza-ink bg-firoza-tint border-firoza-border",
  fpsc: "text-sabz bg-sabz-tint border-sabz-border",
  nts: "text-turmeric-ink bg-turmeric-tint border-turmeric-border",
};

interface AdmitJobCardProps {
  job: FeaturedJob;
  href?: string;
  ctaLabel?: string;
}

export function AdmitJobCard({
  job,
  href,
  ctaLabel = "Explore",
}: AdmitJobCardProps) {
  const negLabel =
    job.negativePenalty > 0
      ? `-${job.negativePenalty.toFixed(2)} negative`
      : "No negative marking";

  const isContract = job.employmentType === "contract";
  const employmentLabel = isContract
    ? `Contract${job.contractDuration ? ` · ${job.contractDuration}` : ""}`
    : "Permanent";
  const isOpenFree = job.accessPolicy === "open_free";
  const pricePkr = job.accessPricePkr ?? 0;
  const priceLabel = isOpenFree
    ? "Free Open"
    : pricePkr > 0
      ? `PKR ${pricePkr}`
      : "Request Access";

  return (
    <Link
      href={href ?? `/jobs/${encodeURIComponent(job.slug)}`}
      className={`group sheet-card border-t-3 ${ACCENT_BORDER[job.accent]} flex flex-col sm:flex-row overflow-hidden transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:shadow-lifted`}
    >
      {/* Main Admit-Card Body */}
      <div className="flex-1 p-5 sm:p-6 flex flex-col justify-between gap-4">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase ${ACCENT_BADGE[job.accent]}`}
              >
                {job.agencyShort}
              </span>
              <span className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-mono text-ink-soft">
                {employmentLabel}
              </span>
            </div>
            <div className="flex items-center gap-2 text-caption font-mono">
              <span
                className={
                  isOpenFree
                    ? "text-sabz font-semibold uppercase"
                    : "text-lapis font-semibold uppercase"
                }
              >
                {priceLabel}
              </span>
              <span className="text-ink-muted uppercase">{job.bpsScale}</span>
            </div>
          </div>

          <div>
            <p className="text-caption font-ui uppercase text-ink-soft">
              {job.agencyName}
            </p>
            <h3 className="text-display-m font-display text-ink mt-0.5">
              {job.title}
            </h3>
          </div>
        </div>

        {/* Spec Ledger Strip */}
        <dl className="grid grid-cols-3 gap-2 pt-3 border-t border-rule text-num font-mono">
          <div>
            <dt className="text-caption font-ui uppercase text-ink-muted">
              Bank
            </dt>
            <dd className="text-ink font-semibold mt-0.5">
              {job.totalMcqs.toLocaleString()} MCQs
            </dd>
          </div>
          <div>
            <dt className="text-caption font-ui uppercase text-ink-muted">
              Mock
            </dt>
            <dd className="text-ink font-semibold mt-0.5">
              {job.mockQuestions}Q · {job.mockMinutes}m
            </dd>
          </div>
          <div>
            <dt className="text-caption font-ui uppercase text-ink-muted">
              Subjects
            </dt>
            <dd className="text-ink font-semibold mt-0.5">
              {job.subjectsCount} topics
            </dd>
          </div>
        </dl>

        <div className="flex items-center justify-between text-caption font-mono text-ink-soft">
          <span className="mono-condensed">PREFIX {job.rollPrefix}</span>
          <span>{negLabel}</span>
        </div>
      </div>

      {/* Perforated Right Ticket Stub */}
      <div className="sm:w-36 border-t sm:border-t-0 sm:border-l border-dashed border-rule-strong bg-sunk px-5 py-3.5 sm:py-5 flex sm:flex-col items-center justify-between sm:justify-center gap-2 text-center transition-transform duration-150 group-hover:sm:translate-x-0.5">
        <span className="text-caption font-mono uppercase text-ink-muted">
          Track Ready
        </span>
        <span className="inline-flex items-center gap-1.5 text-ui font-ui font-semibold text-lapis">
          {ctaLabel}
          <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
            →
          </span>
        </span>
      </div>
    </Link>
  );
}
