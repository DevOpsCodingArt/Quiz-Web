import { Suspense } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAdminAccess } from "@/lib/data/admin";
import {
  AdminAuditLogWorkspace,
  type AuditLogRow,
} from "@/components/admin/AdminAuditLogWorkspace";

async function AdminAuditContent() {
  await requireAdminAccess({
    requireSuperadmin: true,
    nextPath: "/admin/audit",
  });

  const supabase = await createSupabaseServerClient();
  const { data } = supabase
    ? await supabase.rpc("admin_list_audit_logs", {
        p_actor_id: null,
        p_target_user_id: null,
        p_action: null,
        p_limit: 50,
        p_offset: 0,
      })
    : { data: null };

  const payload = (data ?? {}) as { total?: number; logs?: AuditLogRow[] };

  return (
    <AdminAuditLogWorkspace
      initialLogs={Array.isArray(payload.logs) ? payload.logs : []}
      initialTotal={payload.total ?? 0}
    />
  );
}

export default function AdminAuditPage() {
  return (
    <Suspense
      fallback={
        <div className="h-80 rounded-md bg-sheet border border-rule animate-pulse" />
      }
    >
      <AdminAuditContent />
    </Suspense>
  );
}
