"use client";

import Link from "next/link";
import { Button } from "@/components/ui/Button";

export interface ErrorActionLink {
  href: string;
  label: string;
  variant?: "primary" | "outline";
}

interface ErrorStateViewProps {
  code: string;
  eyebrow?: string;
  title: string;
  description: string;
  digest?: string;
  onRetry?: () => void;
  retryLabel?: string;
  links?: ErrorActionLink[];
}

export function ErrorStateView({
  code,
  eyebrow = "Notice",
  title,
  description,
  digest,
  onRetry,
  retryLabel = "Try Again",
  links = [],
}: ErrorStateViewProps) {
  return (
    <div className="mx-auto w-full max-w-narrow px-4 py-12 sm:py-16">
      <section className="gazette-frame border-t-3 border-t-lapis p-6 sm:p-10 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-4">
          <span className="inline-flex items-center gap-2 text-caption font-mono uppercase tracking-wider text-ink-muted">
            <span className="px-2 py-0.5 rounded-xs border border-sindoor-border bg-sindoor-tint text-sindoor font-semibold">
              {code}
            </span>
            <span>{eyebrow}</span>
          </span>
          {digest && (
            <span className="text-caption font-mono text-ink-muted">
              Ref: {digest}
            </span>
          )}
        </div>

        <div className="space-y-2.5">
          <h1 className="font-display text-display-l text-ink leading-tight">
            {title}
          </h1>
          <p className="font-read text-body text-ink-soft max-w-reading">
            {description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          {onRetry && (
            <Button type="button" variant="lapis" size="md" onClick={onRetry}>
              {retryLabel}
            </Button>
          )}
          {links.map((item) => (
            <Link
              key={`${item.href}:${item.label}`}
              href={item.href}
              className={
                item.variant === "primary"
                  ? "btn-turmeric inline-flex items-center justify-center min-h-tap px-5 text-ui font-ui font-semibold"
                  : "inline-flex items-center justify-center min-h-tap px-4 rounded-sm border border-rule bg-sheet hover:bg-paper-hover text-ui font-ui font-semibold text-ink transition-colors"
              }
            >
              {item.label}
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
