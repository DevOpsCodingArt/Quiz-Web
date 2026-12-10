import type { ReactNode } from "react";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { SessionTimeoutGuard } from "@/components/auth/SessionTimeoutGuard";
import { NotificationPopover } from "@/components/layout/NotificationPopover";
import { PinnedNoticeBanner } from "@/components/layout/PinnedNoticeBanner";
import { InkProgressBar } from "@/components/ui/InkProgressBar";
import { NavLinks, type NavItem } from "@/components/layout/NavLinks";
import { JobSwitcherDropdown } from "@/components/layout/JobSwitcherDropdown";
import { JobSidebarNav } from "@/components/layout/JobSidebarNav";
import { ACCENT_BAR_BG } from "@/components/jobs/accentStyles";
import type { JobProgressPayload, MyJobSummary } from "@/lib/types/candidate";
import type { MyNotificationsPayload } from "@/lib/types/notifications";

interface JobScopedShellProps {
  progress: JobProgressPayload;
  myJobs: MyJobSummary[];
  userId?: string;
  userLabel: string;
  initialNotifications?: MyNotificationsPayload | null;
  children: ReactNode;
}

export function JobScopedShell({
  progress,
  myJobs,
  userId,
  userLabel,
  initialNotifications = null,
  children,
}: JobScopedShellProps) {
  const { job, enrollment, readiness } = progress;
  const base = `/jobs/${job.slug}`;

  const primaryNav: readonly NavItem[] = [
    { href: `${base}/home`, label: "Home", exact: true },
    { href: `${base}/prepare`, label: "Prepare" },
    { href: `${base}/mock`, label: "Mock Test" },
    { href: `${base}/progress`, label: "Progress" },
  ];

  const mobileNav: readonly NavItem[] = [
    { href: `${base}/home`, label: "Home", exact: true },
    { href: `${base}/prepare`, label: "Prepare" },
    { href: `${base}/mock`, label: "Mock" },
    { href: `${base}/progress`, label: "Progress" },
  ];

  const secondaryNav: readonly NavItem[] = [
    { href: `${base}/bank`, label: "Question Bank" },
    { href: "/my-jobs", label: "← All My Jobs", exact: true },
  ];

  const countdownLabel =
    enrollment.days_left === null
      ? "Date not set"
      : enrollment.days_left > 0
        ? `${enrollment.days_left}d left`
        : enrollment.days_left === 0
          ? "Test today"
          : "Date passed";

  return (
    <div className="min-h-dvh flex flex-col bg-paper text-ink">
      <SessionTimeoutGuard />
      {/* 3px Agency Accent Top Bar */}
      <div
        className={`h-1 w-full ${ACCENT_BAR_BG[job.theme_accent]}`}
        aria-hidden="true"
      />

      {/* Sticky Job Topbar */}
      <header className="sticky top-0 z-30 border-b border-rule bg-sheet/95">
        <div className="mx-auto max-w-app px-4 sm:px-6 lg:px-8 h-topbar flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="hidden sm:block shrink-0">
              <BrandLogo href="/my-jobs" />
            </div>
            <span
              aria-hidden="true"
              className="hidden sm:inline text-rule-strong select-none"
            >
              /
            </span>
            <JobSwitcherDropdown currentJob={job} myJobs={myJobs} />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-sm border border-rule bg-sunk text-caption font-mono uppercase text-ink-soft">
              {enrollment.has_paid_pass
                ? "Job Pass"
                : job.access_policy === "open_free"
                  ? "Open Free"
                  : "Authorized"}
            </span>
            <span className="hidden xl:inline text-caption font-ui text-ink-soft truncate max-w-32">
              {userLabel}
            </span>
            <NotificationPopover
              userId={userId}
              initialFeed={initialNotifications}
            />
            <ThemeToggle />
            <SignOutButton />
          </div>
        </div>
      </header>

      {/* Desktop Left Sidebar + Content Body */}
      <div className="flex-1 mx-auto w-full max-w-app flex">
        <aside className="hidden lg:flex flex-col w-60 shrink-0 border-r border-rule px-4 py-6 gap-5">
          {/* Mini Admit Stub */}
          <div className="rounded-md border border-rule bg-sheet p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-caption font-mono text-ink-muted">
              <span className="mono-condensed truncate">{job.roll_number}</span>
              <span className="shrink-0">{countdownLabel}</span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between">
                <span className="text-caption font-ui text-ink-soft">
                  Readiness
                </span>
                <span className="text-num font-mono font-semibold text-ink">
                  {readiness.is_unlocked
                    ? `${Math.round(Number(readiness.score))}%`
                    : "Locked"}
                </span>
              </div>
              <InkProgressBar
                value={readiness.is_unlocked ? Number(readiness.score) : 0}
                tone={
                  readiness.is_unlocked &&
                  Number(readiness.score) >= enrollment.target_score
                    ? "sabz"
                    : "lapis"
                }
                label="Job readiness progress"
              />
            </div>
          </div>

          <JobSidebarNav
            primaryItems={primaryNav}
            secondaryItems={secondaryNav}
          />
        </aside>

        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 lg:pb-10">
          <PinnedNoticeBanner
            initialBanners={initialNotifications?.pinned_banners ?? []}
          />
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Nav */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-bottomnav border-t border-rule bg-sheet shadow-drawer">
        <NavLinks items={mobileNav} variant="bottom" />
      </div>
    </div>
  );
}
