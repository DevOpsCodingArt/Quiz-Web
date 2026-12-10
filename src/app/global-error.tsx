"use client";

import Link from "next/link";
import "./globals.css";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" dir="ltr">
      <body className="min-h-dvh flex items-center justify-center bg-paper text-ink px-4">
        <section className="gazette-frame border-t-3 border-t-lapis w-full max-w-narrow p-6 sm:p-10 space-y-5">
          <div className="flex items-center justify-between gap-2 border-b border-rule pb-3 text-caption font-mono uppercase text-ink-muted">
            <span className="px-2 py-0.5 rounded-xs border border-sindoor-border bg-sindoor-tint text-sindoor font-semibold">
              500
            </span>
            {error.digest && <span>Ref: {error.digest}</span>}
          </div>

          <h1 className="font-display text-display-l text-ink">
            Something went wrong
          </h1>
          <p className="font-read text-body text-ink-soft">
            An unexpected application error occurred. Reload to continue safely.
          </p>

          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={reset}
              className="btn-lapis inline-flex items-center justify-center min-h-tap px-5 text-ui font-ui font-semibold cursor-pointer"
            >
              Reload Page
            </button>
            <Link
              href="/"
              className="inline-flex items-center justify-center min-h-tap px-4 rounded-sm border border-rule bg-sheet hover:bg-paper-hover text-ui font-ui font-semibold text-ink"
            >
              Return Home
            </Link>
          </div>
        </section>
      </body>
    </html>
  );
}
