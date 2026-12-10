interface ShellSkeletonProps {
  variant: "candidate" | "job" | "admin";
  staffNotice?: string;
}

/**
 * Layout-preserving shell placeholder for Suspense boundaries.
 * Keeps topbar height (`h-topbar`) and job sidebar width (`w-60`) locked
 * so route transitions never flash blank paper or shift chrome horizontally/vertically.
 */
export function ShellSkeleton({ variant, staffNotice }: ShellSkeletonProps) {
  const maxWidthClass = variant === "admin" ? "max-w-admin" : "max-w-app";

  return (
    <div
      className="min-h-dvh flex flex-col bg-paper text-ink"
      aria-busy="true"
      aria-label="Loading workspace"
    >
      {staffNotice && (
        <div className="bg-sindoor text-on-sindoor text-caption font-mono uppercase tracking-wider text-center py-1 px-4">
          {staffNotice}
        </div>
      )}
      {variant === "job" && (
        <div className="h-1 w-full bg-rule" aria-hidden="true" />
      )}

      <header className="sticky top-0 z-30 border-b border-rule bg-sheet/95">
        <div
          className={`mx-auto ${maxWidthClass} px-4 sm:px-6 lg:px-8 h-topbar flex items-center justify-between gap-4`}
        >
          <div className="flex items-center gap-4">
            <div className="h-6 w-28 rounded-xs bg-sunk" />
            <div className="hidden md:flex items-center gap-3">
              <div className="h-4 w-16 rounded-xs bg-sunk" />
              <div className="h-4 w-16 rounded-xs bg-sunk" />
              <div className="h-4 w-16 rounded-xs bg-sunk" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-20 rounded-sm bg-sunk" />
            <div className="size-9 rounded-sm bg-sunk" />
          </div>
        </div>
      </header>

      {variant === "job" ? (
        <div className="flex-1 mx-auto w-full max-w-app flex">
          <aside className="hidden lg:flex flex-col w-60 shrink-0 border-r border-rule px-4 py-6 gap-4">
            <div className="h-24 rounded-md border border-rule bg-sheet" />
            <div className="space-y-2">
              <div className="h-9 rounded-sm bg-sunk" />
              <div className="h-9 rounded-sm bg-sunk" />
              <div className="h-9 rounded-sm bg-sunk" />
              <div className="h-9 rounded-sm bg-sunk" />
            </div>
          </aside>
          <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
            <div className="h-36 rounded-md border border-rule bg-sheet" />
            <div className="h-64 rounded-md border border-rule bg-sheet" />
          </main>
        </div>
      ) : (
        <main
          className={`flex-1 mx-auto w-full ${maxWidthClass} px-4 sm:px-6 lg:px-8 py-8 space-y-5`}
        >
          <div className="h-12 w-56 rounded-sm bg-sunk" />
          <div className="h-64 rounded-md border border-rule bg-sheet" />
        </main>
      )}
    </div>
  );
}
