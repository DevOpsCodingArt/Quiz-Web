import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/session";
import { getPrepareSummaryData } from "@/lib/data/session";
import { PrepareSummaryView } from "@/components/prepare/PrepareSummaryView";

interface PrepareSummaryPageProps {
  params: Promise<{ id: string }>;
}

function SummarySkeleton() {
  return (
    <div className="min-h-dvh bg-paper">
      <div className="h-topbar border-b border-rule bg-sheet" />
      <div className="mx-auto max-w-narrow px-4 py-8 space-y-6 animate-pulse">
        <div className="h-72 rounded-md bg-sheet border border-rule" />
        <div className="h-64 rounded-md bg-sheet border border-rule" />
      </div>
    </div>
  );
}

async function PrepareSummaryLoader({ params }: PrepareSummaryPageProps) {
  const { id } = await params;
  const account = await getCurrentAccount();
  if (!account) {
    redirect(
      `/login?next=${encodeURIComponent(`/prepare/session/${id}/summary`)}`
    );
  }

  const data = await getPrepareSummaryData(id);
  if (!data || data.review.mode !== "prepare") {
    notFound();
  }

  return (
    <PrepareSummaryView
      summary={data.summary}
      review={data.review}
      job={data.job}
    />
  );
}

export default function PrepareSummaryPage({
  params,
}: PrepareSummaryPageProps) {
  return (
    <Suspense fallback={<SummarySkeleton />}>
      <PrepareSummaryLoader params={params} />
    </Suspense>
  );
}
