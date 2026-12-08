import { Suspense } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getStaffCatalog, requireAdminAccess } from "@/lib/data/admin";
import type { PlatformOverviewPayload } from "@/lib/types/admin";
import { AdminOverviewWorkspace } from "@/components/admin/AdminOverviewWorkspace";

function OverviewSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-28 rounded-md bg-sheet border border-rule" />
        ))}
      </div>
      <div className="h-64 rounded-md bg-sheet border border-rule" />
    </div>
  );
}

async function AdminOverviewContent() {
  await requireAdminAccess({ requireSuperadmin: true, nextPath: "/admin" });

  const supabase = await createSupabaseServerClient();
  const [overviewRes, catalog] = await Promise.all([
    supabase
      ? supabase.rpc("admin_get_platform_overview")
      : Promise.resolve({ data: null, error: null }),
    getStaffCatalog(),
  ]);
  const { data, error } = overviewRes;

  if (error || !data) {
    return (
      <div className="sheet-card p-6 text-sindoor text-ui">
        Could not load platform overview: {error?.message || "Unknown error"}
      </div>
    );
  }

  return (
    <AdminOverviewWorkspace
      overview={data as PlatformOverviewPayload}
      exams={catalog.exams}
    />
  );
}

export default function AdminOverviewPage() {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <AdminOverviewContent />
    </Suspense>
  );
}
