import type { Metadata } from "next";
import { getPublicCatalogJobs } from "@/lib/data/public-catalog";
import { GazetteHeader } from "@/components/layout/GazetteHeader";
import { GazetteFooter } from "@/components/layout/GazetteFooter";
import { PublicJobsCatalog } from "@/components/public/PublicJobsCatalog";

export const metadata: Metadata = {
  title: "Open Competitive Job Tracks — Tayyari.pk",
  description:
    "Browse isolated MCQ question banks, official syllabus weights, and timed negative-marking mock simulations for PPSC, PSCA, FPSC, and NTS jobs.",
};

export default async function PublicJobsPage() {
  const jobs = await getPublicCatalogJobs();

  return (
    <div className="min-h-dvh flex flex-col bg-kashi grain">
      <GazetteHeader />
      <main className="flex-1 mx-auto w-full max-w-app px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-8">
        <header className="max-w-2xl space-y-2">
          <p className="text-caption font-mono uppercase tracking-wider text-turmeric-ink font-semibold">
            Pakistan Competitive Exam Catalog
          </p>
          <h1 className="font-display text-display-l text-ink">
            Open Competitive Job Tracks
          </h1>
          <p className="text-body font-read text-ink-soft">
            Each job track maintains its own isolated MCQ bank, syllabus weight
            distribution, negative-marking mock hall, and readiness score.
          </p>
        </header>

        <PublicJobsCatalog jobs={jobs} />
      </main>
      <GazetteFooter />
    </div>
  );
}
