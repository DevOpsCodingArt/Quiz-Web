import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BRAND } from "@/lib/brand";
import { getCurrentAccount, isStaffRole } from "@/lib/auth/session";
import { sanitizeNextPath } from "@/lib/security/urls";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { LoginCard } from "@/components/auth/LoginCard";

export const metadata: Metadata = {
  title: "Candidate Login",
  description: `Sign in to your ${BRAND.name} account to prepare for competitive job tests.`,
};

interface LoginPageProps {
  searchParams: Promise<{ job?: string; next?: string; error?: string }>;
}

async function LoginCardWithParams({ searchParams }: LoginPageProps) {
  const [params, account] = await Promise.all([
    searchParams,
    getCurrentAccount(),
  ]);

  if (account) {
    const safeNext = params.next ? sanitizeNextPath(params.next) : null;
    if (safeNext && safeNext !== "/" && !safeNext.startsWith("/login")) {
      redirect(safeNext);
    }
    if (isStaffRole(account.role)) {
      redirect("/admin");
    }
    redirect(
      params.job
        ? `/my-jobs?request=${encodeURIComponent(params.job)}`
        : "/my-jobs"
    );
  }

  return (
    <LoginCard
      selectedJobSlug={params.job}
      redirectTo={params.next}
      initialError={params.error}
    />
  );
}

export default function LoginPage({ searchParams }: LoginPageProps) {
  return (
    <div className="min-h-dvh flex flex-col bg-kashi grain">
      {/* Distraction-Free Top Bar */}
      <header className="mx-auto w-full max-w-app px-4 sm:px-6 lg:px-8 h-topbar flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-ui font-ui font-medium text-ink-soft hover:text-ink transition-colors"
        >
          <span aria-hidden="true">←</span>
          <span>Back to {BRAND.name}</span>
        </Link>

        <ThemeToggle />
      </header>

      {/* Centered Login Sheet */}
      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:py-16">
        <Suspense fallback={<LoginCard />}>
          <LoginCardWithParams searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
