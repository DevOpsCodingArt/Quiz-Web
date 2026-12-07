import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/session";
import {
  getMyJobsList,
  getPublishedCatalogJobs,
} from "@/lib/data/candidate";
import { MyJobsWorkspace } from "@/components/jobs/MyJobsWorkspace";

export const metadata: Metadata = {
  title: "My Jobs",
};

interface MyJobsPageProps {
  searchParams: Promise<{ enroll?: string }>;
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

  const [myJobs, catalog] = await Promise.all([
    getMyJobsList(),
    getPublishedCatalogJobs(),
  ]);

  return (
    <MyJobsWorkspace
      userId={account.id}
      initialJobs={myJobs}
      catalog={catalog}
      initialEnrollSlug={params.enroll}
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
