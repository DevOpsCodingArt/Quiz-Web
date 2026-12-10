"use client";

import { ErrorStateView } from "@/components/ui/ErrorStateView";

export default function CandidateError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorStateView
      code="ERROR"
      eyebrow="Candidate Workspace"
      title="Unable to load this section"
      description="Your connection may have dropped or your session changed. Retry loading, or return to My Jobs."
      digest={error.digest}
      onRetry={reset}
      links={[
        { href: "/my-jobs", label: "Back to My Jobs", variant: "outline" },
        { href: "/login", label: "Sign In", variant: "outline" },
      ]}
    />
  );
}
