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
      <div className="mx-auto max-w-app px-4 py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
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

  const data = await getSessionPageData(id);
  if (
    !data ||
    (data.session.mode !== "mock_full" && data.session.mode !== "mock_mini")
  ) {
    notFound();
  }

  if (data.session.status !== "active" || data.session.submitted_at !== null) {
    redirect(`/mock/${id}/result`);
  }

  return <MockExamHall session={data.session} job={data.job} />;
}

export default function MockSessionPage({ params }: MockSessionPageProps) {
  return (
    <Suspense fallback={<MockHallSkeleton />}>
      <MockSessionLoader params={params} />
    </Suspense>
  );
}
