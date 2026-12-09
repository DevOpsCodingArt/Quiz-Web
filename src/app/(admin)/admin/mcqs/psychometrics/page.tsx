import { Suspense } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getStaffCatalog, requireAdminAccess } from "@/lib/data/admin";
import {
  AdminPsychometricsWorkspace,
  type PsychometricRow,
} from "@/components/admin/AdminPsychometricsWorkspace";

async function AdminPsychometricsContent() {
  const whoami = await requireAdminAccess({
    requireContentAccess: true,
    nextPath: "/admin/mcqs/psychometrics",
  });
  const catalog = await getStaffCatalog();
  const initialExamId = catalog.exams[0]?.id ?? 0;

  const supabase = await createSupabaseServerClient();
  const { data } =
    supabase && initialExamId > 0
      ? await supabase.rpc("admin_list_item_psychometrics", {
          p_exam_id: initialExamId,
          p_suspect_only: false,
          p_limit: 50,
          p_offset: 0,
        })
      : { data: null };

  const payload = (data ?? {}) as {
    total?: number;
    items?: PsychometricRow[];
  };

  return (
    <AdminPsychometricsWorkspace
      whoami={whoami}
      exams={catalog.exams}
      initialExamId={initialExamId}
      initialItems={Array.isArray(payload.items) ? payload.items : []}
      initialTotal={payload.total ?? 0}
    />
  );
}

export default function AdminPsychometricsPage() {
  return (
    <Suspense
      fallback={
        <div className="h-80 rounded-md bg-sheet border border-rule animate-pulse" />
      }
    >
      <AdminPsychometricsContent />
    </Suspense>
  );
}
