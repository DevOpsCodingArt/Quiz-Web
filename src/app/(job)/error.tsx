"use client";

import { ErrorStateView } from "@/components/ui/ErrorStateView";

export default function JobWorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorStateView
      code="ERROR"
      eyebrow="Job Preparation Track"
      title="Could not load this job view"
      description="A temporary error interrupted loading this exam workspace. Your saved answers and mastery stats remain intact."
      digest={error.digest}
      onRetry={reset}
      links={[
        { href: "/my-jobs", label: "All My Jobs", variant: "outline" },
      ]}
    />
  );
}
