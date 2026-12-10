"use client";

import { ErrorStateView } from "@/components/ui/ErrorStateView";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-dvh flex items-center justify-center bg-kashi grain">
      <ErrorStateView
        code="ERROR"
        eyebrow="Temporary Interruption"
        title="We could not load this page"
        description="A temporary server or network error interrupted loading. Your progress and account data remain safe."
        digest={error.digest}
        onRetry={reset}
        links={[
          { href: "/my-jobs", label: "My Jobs", variant: "outline" },
          { href: "/", label: "Home", variant: "outline" },
        ]}
      />
    </div>
  );
}
