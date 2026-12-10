import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getPrepareSetupData } from "@/lib/data/session";
import { PrepareExamSlip } from "@/components/prepare/PrepareExamSlip";
import type { PoolMode } from "@/lib/types/session";

interface PreparePageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    pool?: string;
    count?: string;
    subject?: string;
  }>;
}

const VALID_POOLS = new Set<PoolMode>(["mix", "unseen", "wrong", "revision"]);

function PrepareSlipSkeleton() {
  return (
    <div className="max-w-narrow space-y-5 animate-pulse">
      <div className="h-14 w-72 rounded-sm bg-sheet border border-rule" />
      <div className="h-96 rounded-md bg-sheet border border-rule" />
    </div>
  );
}

async function PrepareSetupContent({ params, searchParams }: PreparePageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const res = await getPrepareSetupData(slug);

  if (res.status === "not_found") notFound();
  if (res.status === "not_enrolled") {
    redirect(`/my-jobs?request=${encodeURIComponent(slug)}`);
  }

  const initialPool =
    query.pool && VALID_POOLS.has(query.pool as PoolMode)
      ? (query.pool as PoolMode)
      : undefined;

  const parsedCount = query.count ? parseInt(query.count, 10) : NaN;
  const initialCount =
    !Number.isNaN(parsedCount) && parsedCount >= 1 && parsedCount <= 200
      ? parsedCount
      : undefined;

  const parsedSubj = query.subject ? parseInt(query.subject, 10) : NaN;
  const initialSubjectId =
    !Number.isNaN(parsedSubj) && parsedSubj > 0 ? parsedSubj : null;

  return (
    <PrepareExamSlip
      key={res.data.progress.job.exam_id}
      setup={res.data}
      initialPool={initialPool}
      initialCount={initialCount}
      initialSubjectId={initialSubjectId}
    />
  );
}

export default function JobPreparePage({
  params,
  searchParams,
}: PreparePageProps) {
  return (
    <Suspense fallback={<PrepareSlipSkeleton />}>
      <PrepareSetupContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
