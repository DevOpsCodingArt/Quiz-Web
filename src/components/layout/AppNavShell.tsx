import type { ReactNode } from "react";
import Link from "next/link";
import type { MyNotificationsPayload } from "@/lib/types/notifications";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { NotificationPopover } from "@/components/layout/NotificationPopover";
import { PinnedNoticeBanner } from "@/components/layout/PinnedNoticeBanner";
import { NavLinks, type NavItem } from "@/components/layout/NavLinks";

interface AppNavShellProps {
  homeHref: string;
  brandBadge?: string;
  navItems: readonly NavItem[];
  userId?: string;
  userLabel: string;
  roleLabel: string;
  staffNotice?: string;
  containerWidth?: "app" | "admin";
  initialNotifications?: MyNotificationsPayload | null;
  children: ReactNode;
}

export function AppNavShell({
  homeHref,
  brandBadge,
  navItems,
  userId,
  userLabel,
  roleLabel,
  staffNotice,
  containerWidth = "app",
  initialNotifications = null,
  children,
}: AppNavShellProps) {
  const maxWidthClass =
    containerWidth === "admin" ? "max-w-admin" : "max-w-app";

  return (
    <div className="min-h-dvh flex flex-col bg-paper text-ink">
      {staffNotice && (
        <div className="bg-sindoor text-on-sindoor text-caption font-mono uppercase tracking-wider text-center py-1 px-4">
          {staffNotice}
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-rule bg-sheet/95">
        <div
          className={`mx-auto ${maxWidthClass} px-4 sm:px-6 lg:px-8 h-topbar flex items-center justify-between gap-4`}
        >
          <div className="flex items-center gap-6 min-w-0">
            <BrandLogo href={homeHref} badge={brandBadge} />
            <NavLinks items={navItems} variant="top" />
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              href={staffNotice ? "/admin/settings" : "/profile"}
              title="Account & Password Settings"
              className="hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-sm bg-sunk border border-rule hover:border-lapis transition-colors"
            >
              <span className="text-caption font-ui text-ink truncate max-w-36">
                {userLabel}
              </span>
              <span className="text-caption font-mono uppercase text-ink-muted">
                {roleLabel}
              </span>
            </Link>
            {!staffNotice && (
              <NotificationPopover
                userId={userId}
                initialFeed={initialNotifications}
              />
            )}
            <ThemeToggle />
            <SignOutButton />
          </div>
        </div>
      </header>

      <main
        className={`flex-1 mx-auto w-full ${maxWidthClass} px-4 sm:px-6 lg:px-8 py-8 pb-24 md:pb-8`}
      >
        {!staffNotice && (
          <PinnedNoticeBanner
            initialBanners={initialNotifications?.pinned_banners ?? []}
          />
        )}
        {children}
      </main>

      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 h-bottomnav border-t border-rule bg-sheet shadow-drawer">
        <NavLinks items={navItems} variant="bottom" />
      </div>
    </div>
  );
}
