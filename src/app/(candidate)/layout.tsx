import { Suspense, type ReactNode } from "react";
import { AuthNavShell } from "@/components/layout/AuthNavShell";
import type { NavItem } from "@/components/layout/NavLinks";

const CANDIDATE_NAV_ITEMS: readonly NavItem[] = [
  { href: "/my-jobs", label: "My Jobs", exact: true },
  { href: "/history", label: "History" },
  { href: "/profile", label: "Profile" },
];

export default function CandidateLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-paper" />}>
      <AuthNavShell
        homeHref="/my-jobs"
        navItems={CANDIDATE_NAV_ITEMS}
        containerWidth="app"
      >
        {children}
      </AuthNavShell>
    </Suspense>
  );
}
