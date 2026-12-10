"use client";

import { ErrorStateView } from "@/components/ui/ErrorStateView";

export default function SessionError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-dvh flex items-center justify-center bg-paper">
      <ErrorStateView
        code="ERROR"
        eyebrow="Exam Session"
        title="Session interrupted"
        description="Your previously saved answers are safely stored on the server. Try resuming the session or return to My Jobs."
        digest={error.digest}
        onRetry={reset}
        retryLabel="Resume Session"
        links={[
          { href: "/my-jobs", label: "Return to My Jobs", variant: "outline" },
          { href: "/history", label: "Session History", variant: "outline" },
        ]}
      />
    </div>
  );
}
