import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getJobContextBySlug } from "@/lib/data/candidate";
import { JobProgressDashboard } from "@/components/progress/JobProgressDashboard";

interface ProgressPageProps {
  params: Promise<{ slug: string }>;
}

function ProgressSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-52 rounded-md bg-sheet border border-rule" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 h-44 rounded-md bg-sheet border border-rule" />
        <div className="lg:col-span-5 h-44 rounded-md bg-sheet border border-rule" />
      </div>
      <div className="h-72 rounded-md bg-sheet border border-rule" />
    </div>
  );
}

async function ProgressContent({ params }: ProgressPageProps) {
  const { slug } = await params;
  const ctx = await getJobContextBySlug(slug);

  if (ctx.status === "not_found") notFound();
  if (ctx.status === "not_enrolled") {
    redirect(`/my-jobs?request=${encodeURIComponent(slug)}`);
  }

  // PKT calendar date (computed on server after io() inside getJobContextBySlug)
  const todayIso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
  }).format(new Date());

  return (
    <JobProgressDashboard
      key={ctx.data.examId}
      progress={ctx.data.progress}
      todayIso={todayIso}
    />
  );
}

export default function JobProgressPage({ params }: ProgressPageProps) {
  return (
    <Suspense fallback={<ProgressSkeleton />}>
      <ProgressContent params={params} />
    </Suspense>
  );
}
