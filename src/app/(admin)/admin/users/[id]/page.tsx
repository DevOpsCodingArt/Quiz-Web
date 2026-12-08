import { Suspense } from "react";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getStaffCatalog, requireAdminAccess } from "@/lib/data/admin";
import type {
  AdminUser360Payload,
  AdminUserJobProgressPayload,
} from "@/lib/types/admin";
import { AdminUser360Workspace } from "@/components/admin/AdminUser360Workspace";

interface AdminUser360PageProps {
  params: Promise<{ id: string }>;
}

async function AdminUser360Content({ params }: AdminUser360PageProps) {
  const { id } = await params;
  const whoami = await requireAdminAccess({
    requireUsersAccess: true,
    nextPath: `/admin/users/${id}`,
  });

  const supabase = await createSupabaseServerClient();
  if (!supabase) notFound();

  const [{ data: u360Raw, error }, catalog] = await Promise.all([
    supabase.rpc("admin_get_user_360", { p_user_id: id }),
    getStaffCatalog(),
  ]);
  if (error || !u360Raw) notFound();

  const user360 = u360Raw as AdminUser360Payload;
  const firstExamId = user360.enrollments[0]?.exam_id ?? null;

  let initialJobProgress: AdminUserJobProgressPayload | null = null;
  if (firstExamId) {
    const { data: progRaw } = await supabase.rpc(
      "admin_get_user_job_progress",
      { p_user_id: id, p_exam_id: firstExamId }
    );
    if (progRaw) initialJobProgress = progRaw as AdminUserJobProgressPayload;
  }

  const todayIso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
  }).format(new Date());

  return (
    <AdminUser360Workspace
      whoami={whoami}
      user360={user360}
      initialJobProgress={initialJobProgress}
      todayIso={todayIso}
      exams={catalog.exams}
    />
  );
}

export default function AdminUser360Page({ params }: AdminUser360PageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 animate-pulse">
          <div className="h-28 rounded-md bg-sheet border border-rule" />
          <div className="h-96 rounded-md bg-sheet border border-rule" />
        </div>
      }
    >
      <AdminUser360Content params={params} />
    </Suspense>
  );
}
