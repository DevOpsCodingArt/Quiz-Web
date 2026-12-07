import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentAccount, isStaffRole } from "@/lib/auth/session";

async function DashboardRoleRedirect() {
  const account = await getCurrentAccount();
  if (!account) {
    return redirect("/login");
  }
  if (isStaffRole(account.role)) {
    return redirect("/admin");
  }
  return redirect("/my-jobs");
}

export default function DashboardRedirectPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-paper" />}>
      <DashboardRoleRedirect />
    </Suspense>
  );
}
