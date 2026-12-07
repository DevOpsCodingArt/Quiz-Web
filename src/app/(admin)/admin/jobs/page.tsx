import { Suspense } from "react";
import { getStaffCatalog, requireAdminAccess } from "@/lib/data/admin";
import { AdminJobsWorkspace } from "@/components/admin/AdminJobsWorkspace";

async function AdminJobsContent() {
  await requireAdminAccess({ requireSuperadmin: true, nextPath: "/admin/jobs" });
  const catalog = await getStaffCatalog();
  return (
    <AdminJobsWorkspace agencies={catalog.agencies} exams={catalog.exams} />
  );
}

export default function AdminJobsPage() {
  return (
    <Suspense
      fallback={
        <div className="h-72 rounded-md bg-sheet border border-rule animate-pulse" />
      }
    >
      <AdminJobsContent />
    </Suspense>
  );
}
