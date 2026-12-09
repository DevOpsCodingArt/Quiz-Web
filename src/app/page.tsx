import { getFeaturedJobs, getHeroSampleMcq } from "@/lib/data/featured-jobs";
import { GazetteHeader } from "@/components/layout/GazetteHeader";
import { GazetteFooter } from "@/components/layout/GazetteFooter";
import { HeroGazette } from "@/components/landing/HeroGazette";
import { OpenJobsRail } from "@/components/landing/OpenJobsRail";
import { HowItWorksStrip } from "@/components/landing/HowItWorksStrip";

export default async function HomePage() {
  const [jobs, sampleMcq] = await Promise.all([
    getFeaturedJobs(),
    getHeroSampleMcq(),
  ]);

  return (
    <div className="min-h-dvh flex flex-col bg-kashi grain">
      <GazetteHeader />
      <main className="flex-1">
        <HeroGazette sampleMcq={sampleMcq} />
        <OpenJobsRail jobs={jobs} />
        <HowItWorksStrip />
      </main>
      <GazetteFooter />
    </div>
  );
}
