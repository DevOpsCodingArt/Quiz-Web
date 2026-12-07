import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/session";
import { getSessionPageData } from "@/lib/data/session";
import { PrepareRunner } from "@/components/prepare/PrepareRunner";

interface PrepareSessionPageProps {
  params: Promise<{ id: string }>;
}

function SessionRunnerSkeleton() {
  return (
    <div className="min-h-dvh bg-paper">
      <div className="h-topbar border-b border-rule bg-sheet" />
      <div className="mx-auto max-w-reading px-4 py-8">
        <div className="h-96 rounded-md bg-sheet border border-rule animate-pulse" />
      </div>
    </div>
  );
}

async function PrepareSessionLoader({ params }: PrepareSessionPageProps) {
  const { id } = await params;
  const account = await getCurrentAccount();
  if (!account) {
    redirect(`/login?next=${encodeURIComponent(`/prepare/session/${id}`)}`);
  }

  const data = await getSessionPageData(id);
  if (!data || data.session.mode !== "prepare") {
    notFound();
  }

  if (data.session.status !== "active") {
    redirect(`/prepare/session/${id}/summary`);
  }

  return <PrepareRunner session={data.session} job={data.job} />;
}

export default function PrepareSessionPage({ params }: PrepareSessionPageProps) {
  return (
    <Suspense fallback={<SessionRunnerSkeleton />}>
      <PrepareSessionLoader params={params} />
    </Suspense>
  );
}
