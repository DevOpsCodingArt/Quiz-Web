import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/session";
import {
  getMyJobCatalogStatus,
  getMyJobsList,
} from "@/lib/data/candidate";
import { MyJobsWorkspace } from "@/components/jobs/MyJobsWorkspace";

export const metadata: Metadata = {
  title: "My Jobs",
};

interface MyJobsPageProps {
  searchParams: Promise<{ enroll?: string; request?: string }>;
}

function MyJobsSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading your jobs">
      <div className="h-12 w-56 rounded-sm bg-sunk" />
      <div className="h-52 max-w-3xl rounded-sheet bg-sheet border border-rule" />
    </div>
  );
}

async function MyJobsContent({ searchParams }: MyJobsPageProps) {
  const [account, params] = await Promise.all([
    getCurrentAccount(),
    searchParams,
  ]);

  if (!account) {
    redirect("/login?next=/my-jobs");
  }

  const [myJobs, catalogStatus] = await Promise.all([
    getMyJobsList(),
    getMyJobCatalogStatus(),
  ]);

  return (
    <MyJobsWorkspace
      key={`${myJobs.map((j) => `${j.exam_id}:${j.target_score}:${j.test_date ?? ""}`).join("|")}#${catalogStatus.map((c) => `${c.id}:${c.has_access ? 1 : 0}:${c.pending_request?.id ?? 0}`).join("|")}`}
      userId={account.id}
      initialJobs={myJobs}
      initialCatalog={catalogStatus}
      initialRequestSlug={params.request || params.enroll}
    />
  );
}

export default function MyJobsPage({ searchParams }: MyJobsPageProps) {
  return (
    <Suspense fallback={<MyJobsSkeleton />}>
      <MyJobsContent searchParams={searchParams} />
    </Suspense>
  );
}
