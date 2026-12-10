import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { getCurrentAccount, isStaffRole } from "@/lib/auth/session";
import { getMyNotificationsServer } from "@/lib/data/notifications";
import { AppNavShell } from "@/components/layout/AppNavShell";
import { SessionTimeoutGuard } from "@/components/auth/SessionTimeoutGuard";
import type { NavItem } from "@/components/layout/NavLinks";

interface AuthNavShellProps {
  homeHref: string;
  brandBadge?: string;
  navItems: readonly NavItem[];
  staffNotice?: string;
  containerWidth?: "app" | "admin";
  requireStaff?: boolean;
  children: ReactNode;
}

export async function AuthNavShell({
  homeHref,
  brandBadge,
  navItems,
  staffNotice,
  containerWidth = "app",
  requireStaff = false,
  children,
}: AuthNavShellProps) {
  const account = await getCurrentAccount();

  if (requireStaff) {
    if (!account || !isStaffRole(account.role)) {
      notFound();
    }
  } else if (!account) {
    redirect("/login");
  }

  const initialNotifications =
    !staffNotice && !requireStaff
      ? await getMyNotificationsServer(15, 0, "all")
      : null;

  return (
    <>
      <SessionTimeoutGuard isStaff={isStaffRole(account.role)} />
      <AppNavShell
        homeHref={homeHref}
        brandBadge={brandBadge}
        navItems={navItems}
        userId={account.id}
        userLabel={account.username || account.fullName}
        roleLabel={account.role}
        staffNotice={staffNotice}
        containerWidth={containerWidth}
        initialNotifications={initialNotifications}
      >
        {children}
      </AppNavShell>
    </>
  );
}
