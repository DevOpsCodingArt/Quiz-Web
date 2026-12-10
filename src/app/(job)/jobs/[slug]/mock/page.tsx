import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getMockLobbyData } from "@/lib/data/mock";
import { MockLobbyWorkspace } from "@/components/mock/MockLobbyWorkspace";

interface MockLobbyPageProps {
  params: Promise<{ slug: string }>;
}

function MockLobbySkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-20 w-80 rounded-sm bg-sheet border border-rule" />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="h-64 rounded-md bg-sheet border border-rule" />
        <div className="h-64 rounded-md bg-sheet border border-rule" />
        <div className="h-64 rounded-md bg-sheet border border-rule" />
      </div>
      <div className="h-48 rounded-md bg-sheet border border-rule" />
    </div>
  );
}

async function MockLobbyContent({ params }: MockLobbyPageProps) {
  const { slug } = await params;
  const res = await getMockLobbyData(slug);

  if (res.status === "not_found") notFound();
  if (res.status === "not_enrolled") {
    redirect(`/my-jobs?request=${encodeURIComponent(slug)}`);
  }

  return <MockLobbyWorkspace key={res.data.progress.job.exam_id} lobby={res.data} />;
}

export default function JobMockLobbyPage({ params }: MockLobbyPageProps) {
  return (
    <Suspense fallback={<MockLobbySkeleton />}>
      <MockLobbyContent params={params} />
    </Suspense>
  );
}
