import { Suspense, type ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/session";
import { getJobContextBySlug } from "@/lib/data/candidate";
import { getMyNotificationsServer } from "@/lib/data/notifications";
import { JobScopedShell } from "@/components/layout/JobScopedShell";
import { ShellSkeleton } from "@/components/layout/ShellSkeleton";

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

  const [ctx, initialNotifications] = await Promise.all([
    getJobContextBySlug(slug),
    getMyNotificationsServer(15, 0, "all"),
  ]);

  if (ctx.status === "not_found") {
    notFound();
  }

  if (ctx.status === "not_enrolled") {
    redirect(`/my-jobs?request=${encodeURIComponent(slug)}`);
  }

  return (
    <JobScopedShell
      progress={ctx.data.progress}
      myJobs={ctx.data.myJobs}
      userId={account.id}
      userLabel={account.username || account.fullName}
      initialNotifications={initialNotifications}
    >
      {children}
    </JobScopedShell>
  );
}

export default function JobLayout({ children, params }: JobLayoutProps) {
  return (
    <Suspense fallback={<ShellSkeleton variant="job" />}>
      <JobLayoutGuard params={params}>{children}</JobLayoutGuard>
    </Suspense>
  );
}
