import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/session";
import { requireAdminAccess } from "@/lib/data/admin";
import { AdminSettingsWorkspace } from "@/components/admin/AdminSettingsWorkspace";

async function AdminSettingsContent() {
  await requireAdminAccess({ nextPath: "/admin/settings" });
  const account = await getCurrentAccount();
  if (!account) {
    notFound();
  }

  return <AdminSettingsWorkspace account={account} />;
}

export default function AdminSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-narrow h-80 rounded-md bg-sheet border border-rule animate-pulse" />
      }
    >
      <AdminSettingsContent />
    </Suspense>
  );
}
