import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getJobContextBySlug } from "@/lib/data/candidate";
import { JobHubWorkspace } from "@/components/jobs/JobHubWorkspace";

interface JobHomePageProps {
  params: Promise<{ slug: string }>;
}

function JobHubSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-44 rounded-md bg-sheet border border-rule" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 h-56 rounded-md bg-sheet border border-rule" />
        <div className="lg:col-span-5 h-56 rounded-md bg-sunk border border-rule" />
      </div>
      <div className="h-44 rounded-md bg-sheet border border-rule" />
    </div>
  );
}

async function JobHomeContent({ params }: JobHomePageProps) {
  const { slug } = await params;
  const ctx = await getJobContextBySlug(slug);

  if (ctx.status === "not_found") {
    notFound();
  }

  if (ctx.status === "not_enrolled") {
    redirect(`/my-jobs?request=${encodeURIComponent(slug)}`);
  }

  return (
    <JobHubWorkspace
      key={ctx.data.examId}
      progress={ctx.data.progress}
      announcements={ctx.data.announcements}
    />
  );
}

export default function JobHomePage({ params }: JobHomePageProps) {
  return (
    <Suspense fallback={<JobHubSkeleton />}>
      <JobHomeContent params={params} />
    </Suspense>
  );
}
