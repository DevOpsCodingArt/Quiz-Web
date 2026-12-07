import Link from "next/link";
import { BRAND } from "@/lib/brand";

export function GazetteFooter() {
  return (
    <footer className="mt-auto border-t border-rule bg-sheet">
      <div className="mx-auto max-w-app px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
        <div className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
          <p className="font-display text-heading leading-none text-ink">{BRAND.name}</p>
          <p className="text-caption font-mono text-ink-muted uppercase">
            {BRAND.edition} · {BRAND.tagline}
          </p>
        </div>

        <nav
          aria-label="Footer"
          className="flex items-center gap-6 text-ui font-ui text-ink-soft"
        >
          <Link href="/jobs" className="hover:text-ink transition-colors">
            Open Jobs
          </Link>
          <Link href="/#how-it-works" className="hover:text-ink transition-colors">
            How It Works
          </Link>
          <Link
            href="/login"
            className="text-lapis font-semibold underline decoration-dotted underline-offset-4 hover:decoration-solid"
          >
            Login
          </Link>
        </nav>
      </div>
    </footer>
  );
}
