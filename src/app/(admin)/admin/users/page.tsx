import { Suspense } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getStaffCatalog, requireAdminAccess } from "@/lib/data/admin";
import type { AdminUserListRow } from "@/lib/types/admin";
import { AdminUsersDirectory } from "@/components/admin/AdminUsersDirectory";

async function AdminUsersContent() {
  const whoami = await requireAdminAccess({
    requireUsersAccess: true,
    nextPath: "/admin/users",
  });

  const supabase = await createSupabaseServerClient();
  const [usersRes, catalog] = await Promise.all([
    supabase
      ? supabase.rpc("admin_list_users", {
          p_query: "",
          p_exam_id: null,
          p_status: null,
          p_paid_only: false,
          p_readiness_min: null,
          p_readiness_max: null,
          p_sort_by: "last_active",
          p_limit: 25,
          p_offset: 0,
        })
      : Promise.resolve({ data: null, error: null }),
    whoami.can_edit_content
      ? getStaffCatalog()
      : Promise.resolve({ agencies: [], exams: [] }),
  ]);

  const payload = (usersRes.data ?? {}) as {
    total?: number;
    users?: AdminUserListRow[];
  };

  return (
    <AdminUsersDirectory
      initialUsers={Array.isArray(payload.users) ? payload.users : []}
      initialTotal={payload.total ?? 0}
      exams={catalog.exams}
      canNotify={whoami.is_superadmin}
    />
  );
}

export default function AdminUsersPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 animate-pulse">
          <div className="h-14 rounded-md bg-sheet border border-rule" />
          <div className="h-80 rounded-md bg-sheet border border-rule" />
        </div>
      }
    >
      <AdminUsersContent />
    </Suspense>
  );
}
