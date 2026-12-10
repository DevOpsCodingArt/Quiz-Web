import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/session";
import { getMockResultData } from "@/lib/data/mock";
import { GazetteResultView } from "@/components/mock/GazetteResultView";

interface MockResultPageProps {
  params: Promise<{ id: string }>;
}

function ResultSkeleton() {
  return (
    <div className="min-h-dvh bg-paper">
      <div className="h-topbar border-b border-rule bg-sheet" />
      <div className="mx-auto max-w-narrow px-4 py-8 space-y-6">
        <div className="h-96 rounded-md bg-sheet border border-rule" />
        <div className="h-64 rounded-md bg-sheet border border-rule" />
      </div>
    </div>
  );
}

async function MockResultLoader({ params }: MockResultPageProps) {
  const { id } = await params;
  const account = await getCurrentAccount();
  if (!account) {
    redirect(`/login?next=${encodeURIComponent(`/mock/${id}/result`)}`);
  }

  const res = await getMockResultData(
    id,
    account.fullName || account.username || "Candidate"
  );

  if (res.status === "revoked") {
    redirect("/my-jobs");
  }
  if (res.status === "unsubmitted") {
    redirect(`/mock/${id}`);
  }
  if (res.status === "not_found") {
    notFound();
  }

  return <GazetteResultView result={res.data} />;
}

export default function MockResultPage({ params }: MockResultPageProps) {
  return (
    <Suspense fallback={<ResultSkeleton />}>
      <MockResultLoader params={params} />
    </Suspense>
  );
}
