import { Suspense, type ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/session";
import { getJobContextBySlug } from "@/lib/data/candidate";
import { JobScopedShell } from "@/components/layout/JobScopedShell";

interface JobLayoutProps {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}

async function JobLayoutGuard({ children, params }: JobLayoutProps) {
  const { slug } = await params;
  const account = await getCurrentAccount();

  if (!account) {
    redirect(`/login?next=${encodeURIComponent(`/jobs/${slug}/home`)}`);
  }

  const ctx = await getJobContextBySlug(slug);

  if (ctx.status === "not_found") {
    notFound();
  }

  if (ctx.status === "not_enrolled") {
    redirect(`/my-jobs?enroll=${encodeURIComponent(slug)}`);
  }

  return (
    <JobScopedShell
      progress={ctx.data.progress}
      myJobs={ctx.data.myJobs}
      userLabel={account.username || account.fullName}
    >
      {children}
    </JobScopedShell>
  );
}

export default function JobLayout({ children, params }: JobLayoutProps) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-paper" />}>
      <JobLayoutGuard params={params}>{children}</JobLayoutGuard>
    </Suspense>
  );
}
