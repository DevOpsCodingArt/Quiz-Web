import { Suspense } from "react";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getStaffCatalog, requireAdminAccess } from "@/lib/data/admin";
import type { AdminJobAnalyticsPayload } from "@/lib/types/admin";
import type { StaffMcqRow } from "@/components/admin/McqEditorModal";
import { AdminJobDetailWorkspace } from "@/components/admin/AdminJobDetailWorkspace";

interface AdminJobDetailPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string }>;
}

async function AdminJobDetailContent({
  params,
  searchParams,
}: AdminJobDetailPageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const whoami = await requireAdminAccess({
    requireSuperadmin: true,
    nextPath: `/admin/jobs/${slug}`,
  });

  const catalog = await getStaffCatalog();
  const exam = catalog.exams.find((e) => e.slug === slug);
  if (!exam) notFound();

  const supabase = await createSupabaseServerClient();
  const [analyticsRes, mcqsRes] = supabase
    ? await Promise.all([
        supabase.rpc("admin_get_job_analytics", { p_exam_id: exam.id }),
        supabase.rpc("staff_list_mcqs", {
          p_exam_id: exam.id,
          p_subject_id: null,
          p_status: null,
          p_missing_why: false,
          p_query: "",
          p_limit: 30,
          p_offset: 0,
        }),
      ])
    : [{ data: null }, { data: null }];

  const mcqPayload = (mcqsRes.data ?? {}) as {
    total?: number;
    items?: StaffMcqRow[];
  };

  return (
    <AdminJobDetailWorkspace
      key={exam.id}
      whoami={whoami}
      exam={exam}
      agencies={catalog.agencies}
      analytics={(analyticsRes.data as AdminJobAnalyticsPayload) ?? null}
      initialMcqs={Array.isArray(mcqPayload.items) ? mcqPayload.items : []}
      initialMcqsTotal={mcqPayload.total ?? 0}
      initialTab={query.tab}
    />
  );
}

export default function AdminJobDetailPage({
  params,
  searchParams,
}: AdminJobDetailPageProps) {
  return (
    <Suspense
      fallback={
        <div className="h-96 rounded-md bg-sheet border border-rule" />
      }
    >
      <AdminJobDetailContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
