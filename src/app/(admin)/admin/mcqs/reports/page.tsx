import { Suspense } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAdminAccess } from "@/lib/data/admin";
import {
  AdminReportsWorkspace,
  type StaffReportRow,
} from "@/components/admin/AdminReportsWorkspace";

async function AdminReportsContent() {
  const whoami = await requireAdminAccess({
    requireContentAccess: true,
    nextPath: "/admin/mcqs/reports",
  });

  const supabase = await createSupabaseServerClient();
  const { data } = supabase
    ? await supabase.rpc("staff_list_reports", {
        p_status: "open",
        p_exam_id: null,
        p_limit: 50,
        p_offset: 0,
      })
    : { data: null };

  const payload = (data ?? {}) as { total?: number; reports?: StaffReportRow[] };

  return (
    <AdminReportsWorkspace
      whoami={whoami}
      initialReports={Array.isArray(payload.reports) ? payload.reports : []}
      initialTotal={payload.total ?? 0}
    />
  );
}

export default function AdminReportsPage() {
  return (
    <Suspense
      fallback={
        <div className="h-80 rounded-md bg-sheet border border-rule animate-pulse" />
      }
    >
      <AdminReportsContent />
    </Suspense>
  );
}
