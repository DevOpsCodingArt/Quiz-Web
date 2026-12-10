import { Suspense } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getStaffCatalog, requireAdminAccess } from "@/lib/data/admin";
import type {
  AdminJobAccessRequestsPayload,
  AdminProfileChangeRequestsPayload,
  AdminUserListRow,
} from "@/lib/types/admin";
import { AdminUsersDirectory } from "@/components/admin/AdminUsersDirectory";

interface AdminUsersPageProps {
  searchParams: Promise<{ tab?: string }>;
}

async function AdminUsersContent({ searchParams }: AdminUsersPageProps) {
  const [query, whoami] = await Promise.all([
    searchParams,
    requireAdminAccess({
      requireUsersAccess: true,
      nextPath: "/admin/users",
    }),
  ]);

  const supabase = await createSupabaseServerClient();
  const [usersRes, catalog, changeReqsRes, jobReqsRes] = await Promise.all([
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
    supabase && whoami.is_superadmin
      ? supabase.rpc("admin_list_profile_change_requests", {
          p_status: "pending",
          p_limit: 40,
          p_offset: 0,
        })
      : Promise.resolve({ data: null, error: null }),
    supabase && whoami.is_superadmin
      ? supabase.rpc("admin_list_job_access_requests", {
          p_status: "pending",
          p_exam_id: null,
          p_limit: 50,
          p_offset: 0,
        })
      : Promise.resolve({ data: null, error: null }),
  ]);

  const payload = (usersRes.data ?? {}) as {
    total?: number;
    users?: AdminUserListRow[];
  };
  const changePayload = (changeReqsRes.data ?? {}) as Partial<
    AdminProfileChangeRequestsPayload
  >;
  const jobReqPayload = (jobReqsRes.data ?? {}) as Partial<
    AdminJobAccessRequestsPayload
  >;

  const initialTab =
    whoami.is_superadmin && query.tab === "job_requests"
      ? "job_requests"
      : whoami.is_superadmin && query.tab === "requests"
        ? "requests"
        : "users";

  return (
    <AdminUsersDirectory
      key={initialTab}
      initialTab={initialTab}
      initialUsers={Array.isArray(payload.users) ? payload.users : []}
      initialTotal={payload.total ?? 0}
      exams={catalog.exams}
      canNotify={whoami.is_superadmin}
      initialChangeRequests={
        Array.isArray(changePayload.requests) ? changePayload.requests : []
      }
      initialChangeRequestsTotal={changePayload.total ?? 0}
      initialPendingChanges={changePayload.pending_count ?? 0}
      initialJobRequests={
        Array.isArray(jobReqPayload.items) ? jobReqPayload.items : []
      }
      initialJobRequestsTotal={jobReqPayload.total ?? 0}
      initialPendingJobRequests={jobReqPayload.pending_count ?? 0}
    />
  );
}

export default function AdminUsersPage({ searchParams }: AdminUsersPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-14 rounded-md bg-sheet border border-rule" />
          <div className="h-80 rounded-md bg-sheet border border-rule" />
        </div>
      }
    >
      <AdminUsersContent searchParams={searchParams} />
    </Suspense>
  );
}
