import { Suspense } from "react";
import { requireAdminAccess } from "@/lib/data/admin";
import { AdminMfaGate } from "@/components/admin/AdminMfaGate";

interface AdminMfaPageProps {
  searchParams: Promise<{ next?: string }>;
}

async function AdminMfaContent({ searchParams }: AdminMfaPageProps) {
  const [whoami, query] = await Promise.all([
    requireAdminAccess({ allowMfaPage: true }),
    searchParams,
  ]);
  const nextPath =
    query.next && query.next.startsWith("/admin") ? query.next : "/admin";

  return <AdminMfaGate whoami={whoami} nextPath={nextPath} />;
}

export default function AdminMfaPage({ searchParams }: AdminMfaPageProps) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md py-6">
          <div className="h-80 rounded-md bg-sheet border border-rule animate-pulse" />
        </div>
      }
    >
      <AdminMfaContent searchParams={searchParams} />
    </Suspense>
  );
}
