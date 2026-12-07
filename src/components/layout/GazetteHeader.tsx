import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

export function GazetteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-paper/95">
      <div className="mx-auto max-w-app px-4 sm:px-6 lg:px-8 h-topbar flex items-center justify-between gap-4">
        <BrandLogo href="/" />

        {/* Minimal Editorial Nav */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-6 text-ui font-ui text-ink-soft"
        >
          <Link href="/jobs" className="hover:text-ink transition-colors">
            Open Jobs
          </Link>
          <Link href="/guides" className="hover:text-ink transition-colors">
            Guides
          </Link>
          <Link href="/#how-it-works" className="hover:text-ink transition-colors">
            How It Works
          </Link>
        </nav>

        {/* Right Controls: Theme Toggle + Login Only (No Sign Up) */}
        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          <Button href="/login" variant="lapis" size="sm">
            Candidate Login
          </Button>
        </div>
      </div>
    </header>
  );
}
