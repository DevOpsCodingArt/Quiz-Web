import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/session";
import { getSessionPageData } from "@/lib/data/session";
import { MockExamHall } from "@/components/mock/MockExamHall";

interface MockSessionPageProps {
  params: Promise<{ id: string }>;
}

function MockHallSkeleton() {
  return (
    <div className="min-h-dvh bg-paper">
      <div className="h-topbar border-b border-rule bg-sheet" />
      <div className="mx-auto max-w-app px-4 py-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 h-96 rounded-md bg-sheet border border-rule" />
        <div className="hidden lg:block lg:col-span-4 h-96 rounded-md bg-sheet border border-rule" />
      </div>
    </div>
  );
}

async function MockSessionLoader({ params }: MockSessionPageProps) {
  const { id } = await params;
  const account = await getCurrentAccount();
  if (!account) {
    redirect(`/login?next=${encodeURIComponent(`/mock/${id}`)}`);
  }

  const res = await getSessionPageData(id);
  if (res.status === "revoked") {
    redirect("/my-jobs");
  }
  if (
    res.status !== "ok" ||
    (res.session.mode !== "mock_full" && res.session.mode !== "mock_mini")
  ) {
    notFound();
  }

  if (res.session.status !== "active" || res.session.submitted_at !== null) {
    redirect(`/mock/${id}/result`);
  }

  return <MockExamHall session={res.session} job={res.job} />;
}

export default function MockSessionPage({ params }: MockSessionPageProps) {
  return (
    <Suspense fallback={<MockHallSkeleton />}>
      <MockSessionLoader params={params} />
    </Suspense>
  );
}
