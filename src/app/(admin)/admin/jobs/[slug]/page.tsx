import { Suspense } from "react";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getStaffCatalog, requireAdminAccess } from "@/lib/data/admin";
import type { AdminJobAnalyticsPayload } from "@/lib/types/admin";
import { AdminJobDetailWorkspace } from "@/components/admin/AdminJobDetailWorkspace";

interface AdminJobDetailPageProps {
  params: Promise<{ slug: string }>;
}

async function AdminJobDetailContent({ params }: AdminJobDetailPageProps) {
  const { slug } = await params;
  await requireAdminAccess({
    requireSuperadmin: true,
    nextPath: `/admin/jobs/${slug}`,
  });

  const catalog = await getStaffCatalog();
  const exam = catalog.exams.find((e) => e.slug === slug);
  if (!exam) notFound();

  const supabase = await createSupabaseServerClient();
  const { data: analyticsRaw } = supabase
    ? await supabase.rpc("admin_get_job_analytics", { p_exam_id: exam.id })
    : { data: null };

  return (
    <AdminJobDetailWorkspace
      exam={exam}
      analytics={(analyticsRaw as AdminJobAnalyticsPayload) ?? null}
    />
  );
}

export default function AdminJobDetailPage({
  params,
}: AdminJobDetailPageProps) {
  return (
    <Suspense
      fallback={
        <div className="h-96 rounded-md bg-sheet border border-rule animate-pulse" />
      }
    >
      <AdminJobDetailContent params={params} />
    </Suspense>
  );
}
