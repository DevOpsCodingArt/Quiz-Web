import { FALLBACK_SAMPLE_MCQ, getFeaturedJobs } from "@/lib/data/featured-jobs";
import { GazetteHeader } from "@/components/layout/GazetteHeader";
import { GazetteFooter } from "@/components/layout/GazetteFooter";
import { HeroGazette } from "@/components/landing/HeroGazette";
import { OpenJobsRail } from "@/components/landing/OpenJobsRail";
import { HowItWorksStrip } from "@/components/landing/HowItWorksStrip";

export default async function HomePage() {
  const jobs = await getFeaturedJobs();

  return (
    <div className="min-h-dvh flex flex-col bg-kashi grain">
      <GazetteHeader />
      <main className="flex-1">
        <HeroGazette sampleMcq={FALLBACK_SAMPLE_MCQ} />
        <OpenJobsRail jobs={jobs} />
        <HowItWorksStrip />
      </main>
      <GazetteFooter />
    </div>
  );
}
