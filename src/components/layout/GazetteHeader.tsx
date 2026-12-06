import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { Button } from "@/components/ui/Button";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

export function GazetteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-rule bg-paper/95">
      <div className="mx-auto max-w-app px-4 sm:px-6 lg:px-8 h-topbar flex items-center justify-between gap-4">
        {/* Brand Wordmark + Khatam Star Mark */}
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 text-ink hover:opacity-90 transition-opacity"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 28 28"
            fill="none"
            aria-hidden="true"
            className="text-lapis shrink-0"
          >
            <rect
              x="6"
              y="6"
              width="16"
              height="16"
              stroke="currentColor"
              strokeWidth="1.75"
            />
            <rect
              x="6"
              y="6"
              width="16"
              height="16"
              transform="rotate(45 14 14)"
              stroke="currentColor"
              strokeWidth="1.75"
            />
            <circle cx="14" cy="14" r="2.75" className="fill-turmeric" />
          </svg>
          <span className="font-display text-display-m leading-none tracking-tight">
            {BRAND.name}
          </span>
          <span className="hidden md:inline-block ml-1 pl-3 border-l border-rule text-caption font-mono uppercase text-ink-muted">
            PPSC · PSCA
          </span>
        </Link>

        {/* Minimal Editorial Nav */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-6 text-ui font-ui text-ink-soft"
        >
          <a href="#jobs" className="hover:text-ink transition-colors">
            Open Jobs
          </a>
          <a href="#how-it-works" className="hover:text-ink transition-colors">
            How It Works
          </a>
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
