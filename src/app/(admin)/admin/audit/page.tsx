import { Suspense } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAdminAccess } from "@/lib/data/admin";
import {
  AdminAuditLogWorkspace,
  type AuditLogRow,
  type UserActivityRow,
  type UserEngagementRow,
} from "@/components/admin/AdminAuditLogWorkspace";

async function AdminAuditContent() {
  await requireAdminAccess({
    requireSuperadmin: true,
    nextPath: "/admin/audit",
  });

  const supabase = await createSupabaseServerClient();
  const [engRes, actRes, staffRes] = supabase
    ? await Promise.all([
        supabase.rpc("admin_get_user_engagement_summary", { p_limit: 50 }),
        supabase.rpc("admin_list_user_activity", {
          p_user_id: null,
          p_event_type: null,
          p_query: "",
          p_limit: 50,
          p_offset: 0,
        }),
        supabase.rpc("admin_list_audit_logs", {
          p_actor_id: null,
          p_target_user_id: null,
          p_action: null,
          p_limit: 50,
          p_offset: 0,
        }),
      ])
    : [{ data: null }, { data: null }, { data: null }];

  const engPayload = (engRes.data ?? {}) as {
    candidates?: UserEngagementRow[];
  };
  const actPayload = (actRes.data ?? {}) as {
    total?: number;
    events?: UserActivityRow[];
  };
  const staffPayload = (staffRes.data ?? {}) as {
    total?: number;
    logs?: AuditLogRow[];
  };

  return (
    <AdminAuditLogWorkspace
      initialEngagement={
        Array.isArray(engPayload.candidates) ? engPayload.candidates : []
      }
      initialActivity={
        Array.isArray(actPayload.events) ? actPayload.events : []
      }
      initialActivityTotal={actPayload.total ?? 0}
      initialStaffLogs={
        Array.isArray(staffPayload.logs) ? staffPayload.logs : []
      }
      initialStaffTotal={staffPayload.total ?? 0}
    />
  );
}

export default function AdminAuditPage() {
  return (
    <Suspense
      fallback={
        <div className="h-96 rounded-md bg-sheet border border-rule animate-pulse" />
      }
    >
      <AdminAuditContent />
    </Suspense>
  );
}
