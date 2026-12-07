import type { Metadata } from "next";
import Link from "next/link";
import { STUDY_GUIDES } from "@/lib/data/guides";
import { GazetteHeader } from "@/components/layout/GazetteHeader";
import { GazetteFooter } from "@/components/layout/GazetteFooter";

export const metadata: Metadata = {
  title: "Competitive Exam Study Guides — Tayyari.pk",
  description:
    "Practical, evidence-backed exam strategies, negative-marking guides, and syllabus blueprints for PPSC, PSCA, FPSC, and NTS written tests.",
};

export default function GuidesIndexPage() {
  return (
    <div className="min-h-dvh flex flex-col bg-kashi grain">
      <GazetteHeader />
      <main className="flex-1 mx-auto w-full max-w-app px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8">
        <header className="max-w-2xl space-y-2">
          <p className="text-caption font-mono uppercase tracking-wider text-turmeric-ink font-semibold">
            Examiner Briefings
          </p>
          <h1 className="font-display text-display-l text-ink">
            Study Guides &amp; Exam Strategy
          </h1>
          <p className="text-body font-read text-ink-soft">
            Concise, practical playbooks on negative marking, syllabus
            prioritization, and active-recall scheduling for Pakistan&apos;s
            competitive examinations.
          </p>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {STUDY_GUIDES.map((g) => (
            <Link
              key={g.slug}
              href={`/guides/${g.slug}`}
              className="group sheet-card p-6 flex flex-col justify-between gap-4 hover:shadow-lifted transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-caption font-mono">
                  <span className="px-2 py-0.5 rounded-xs border border-lapis-border bg-lapis-tint text-lapis font-semibold uppercase">
                    {g.agencyTag}
                  </span>
                  <span className="text-ink-muted">
                    {g.readTimeMinutes} min read
                  </span>
                </div>

                <h2 className="font-display text-display-m text-ink leading-snug group-hover:text-lapis transition-colors">
                  {g.title}
                </h2>
                <p className="font-read text-ui text-ink-soft">{g.summary}</p>
              </div>

              <span className="text-caption font-ui font-semibold text-lapis">
                Read Briefing →
              </span>
            </Link>
          ))}
        </div>
      </main>
      <GazetteFooter />
    </div>
  );
}
