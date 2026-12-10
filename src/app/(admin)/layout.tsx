import { Suspense, type ReactNode } from "react";
import { AuthNavShell } from "@/components/layout/AuthNavShell";
import { ShellSkeleton } from "@/components/layout/ShellSkeleton";
import type { NavItem } from "@/components/layout/NavLinks";

const ADMIN_NAV_ITEMS: readonly NavItem[] = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/users", label: "Users" },
  { href: "/admin/jobs", label: "Jobs" },
  { href: "/admin/mcqs", label: "MCQs" },
  { href: "/admin/notifications", label: "Notifications" },
  { href: "/admin/audit", label: "Audit Log" },
  { href: "/admin/settings", label: "Settings" },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <ShellSkeleton
          variant="admin"
          staffNotice="STAFF VIEW · ACCESS IS LOGGED"
        />
      }
    >
      <AuthNavShell
        homeHref="/admin"
        brandBadge="Control Room"
        staffNotice="STAFF VIEW · ACCESS IS LOGGED"
        navItems={ADMIN_NAV_ITEMS}
        containerWidth="admin"
        requireStaff
      >
        {children}
      </AuthNavShell>
    </Suspense>
  );
}
