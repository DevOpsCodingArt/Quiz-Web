import Link from "next/link";
import { BRAND } from "@/lib/brand";

export function GazetteFooter() {
  return (
    <footer className="mt-auto border-t border-rule bg-sheet">
      <div className="mx-auto max-w-app px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="font-display text-heading text-ink">{BRAND.name}</p>
          <p className="text-caption font-mono text-ink-muted uppercase">
            {BRAND.edition} · {BRAND.tagline}
          </p>
        </div>

        <div className="flex items-center gap-5 text-ui text-ink-soft">
          <a href="#jobs" className="hover:text-ink transition-colors">
            Open Jobs
          </a>
          <a href="#how-it-works" className="hover:text-ink transition-colors">
            Methodology
          </a>
          <Link
            href="/login"
            className="text-lapis font-semibold underline decoration-dotted underline-offset-4 hover:decoration-solid"
          >
            Login
          </Link>
        </div>
      </div>
    </footer>
  );
}
