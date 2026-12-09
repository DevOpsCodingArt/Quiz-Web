import { Suspense } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getStaffCatalog, requireAdminAccess } from "@/lib/data/admin";
import {
  AdminMcqBankWorkspace,
  type StaffMcqRow,
} from "@/components/admin/AdminMcqBankWorkspace";

interface AdminMcqsPageProps {
  searchParams: Promise<{ exam?: string }>;
}

async function AdminMcqsContent({ searchParams }: AdminMcqsPageProps) {
  const [whoami, query] = await Promise.all([
    requireAdminAccess({ requireContentAccess: true, nextPath: "/admin/mcqs" }),
    searchParams,
  ]);
  const catalog = await getStaffCatalog();
  const parsedExam = query.exam ? parseInt(query.exam, 10) : NaN;
  const initialExamId =
    !Number.isNaN(parsedExam) && catalog.exams.some((e) => e.id === parsedExam)
      ? parsedExam
      : (catalog.exams[0]?.id ?? 0);

  const supabase = await createSupabaseServerClient();
  const { data } =
    supabase && initialExamId > 0
      ? await supabase.rpc("staff_list_mcqs", {
          p_exam_id: initialExamId,
          p_subject_id: null,
          p_status: null,
          p_missing_why: false,
          p_query: "",
          p_limit: 30,
          p_offset: 0,
        })
      : { data: null };

  const payload = (data ?? {}) as { total?: number; items?: StaffMcqRow[] };

  return (
    <AdminMcqBankWorkspace
      whoami={whoami}
      exams={catalog.exams}
      initialExamId={initialExamId}
      initialItems={Array.isArray(payload.items) ? payload.items : []}
      initialTotal={payload.total ?? 0}
    />
  );
}

export default function AdminMcqsPage({ searchParams }: AdminMcqsPageProps) {
  return (
    <Suspense
      fallback={
        <div className="h-96 rounded-md bg-sheet border border-rule animate-pulse" />
      }
    >
      <AdminMcqsContent searchParams={searchParams} />
    </Suspense>
  );
}
