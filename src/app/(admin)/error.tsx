"use client";

import { ErrorStateView } from "@/components/ui/ErrorStateView";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorStateView
      code="ERROR"
      eyebrow="Admin Console"
      title="Failed to load admin workspace"
      description="A database or network request failed while loading this console view. Retry or return to Admin Overview."
      digest={error.digest}
      onRetry={reset}
      links={[
        { href: "/admin", label: "Admin Overview", variant: "outline" },
      ]}
    />
  );
}
