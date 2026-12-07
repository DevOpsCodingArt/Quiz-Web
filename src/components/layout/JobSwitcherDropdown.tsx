"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { MyJobSummary, ThemeAccent } from "@/lib/types/candidate";
import { ACCENT_BADGE } from "@/components/jobs/accentStyles";

interface JobSwitcherDropdownProps {
  currentJob: {
    exam_id: number;
    slug: string;
    short_title: string;
    agency_short: string;
    theme_accent: ThemeAccent;
  };
  myJobs: MyJobSummary[];
}

const VALID_TABS = new Set(["home", "prepare", "mock", "progress", "bank"]);

function getCurrentTab(pathname: string): string {
  const parts = pathname.split("/").filter(Boolean);
  // /jobs/[slug]/[tab]
  if (parts[0] === "jobs" && parts[2] && VALID_TABS.has(parts[2])) {
    return parts[2];
  }
  return "home";
}

export function JobSwitcherDropdown({
  currentJob,
  myJobs,
}: JobSwitcherDropdownProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const router = useRouter();

  const activeJobs = myJobs.filter((j) => j.status === "active");

  useEffect(() => {
    if (!open) return;

    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  async function handleSelectJob(job: MyJobSummary) {
    setOpen(false);
    if (job.slug === currentJob.slug) return;

    const tab = getCurrentTab(pathname);
    try {
      const supabase = createSupabaseBrowserClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        await supabase
          .from("profiles")
          .update({ active_exam_id: job.exam_id })
          .eq("id", user.id);
      }
    } catch {
      // Non-blocking: navigation still switches active job context
    }

    router.push(`/jobs/${job.slug}/${tab}`);
  }

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex items-center gap-2 min-h-10 max-w-full px-2.5 py-1.5 rounded-sm border border-rule bg-sunk hover:bg-paper-hover transition-colors cursor-pointer"
      >
        <span
          className={`inline-flex items-center px-1.5 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase shrink-0 ${ACCENT_BADGE[currentJob.theme_accent]}`}
        >
          {currentJob.agency_short}
        </span>
        <span className="text-ui font-ui font-semibold text-ink truncate max-w-36 sm:max-w-56">
          {currentJob.short_title}
        </span>
        <span
          aria-hidden="true"
          className={`text-caption text-ink-muted shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        >
          ▾
        </span>
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Switch active job track"
          className="absolute left-0 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-rule bg-sheet shadow-lifted z-40 overflow-hidden"
        >
          <div className="px-3 py-2 border-b border-rule bg-sunk">
            <p className="text-caption font-mono uppercase tracking-wider text-ink-muted">
              Active Job Tracks ({activeJobs.length})
            </p>
          </div>

          <div className="py-1 max-h-72 overflow-y-auto">
            {activeJobs.map((job) => {
              const isCurrent = job.slug === currentJob.slug;
              return (
                <button
                  key={job.exam_id}
                  type="button"
                  role="menuitem"
                  onClick={() => handleSelectJob(job)}
                  className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isCurrent
                      ? "bg-lapis-tint text-lapis"
                      : "hover:bg-paper-hover text-ink"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase shrink-0 ${ACCENT_BADGE[job.theme_accent]}`}
                      >
                        {job.agency_short}
                      </span>
                      <span className="text-ui font-ui font-semibold truncate">
                        {job.short_title}
                      </span>
                    </div>
                    <p className="mt-0.5 text-caption font-mono text-ink-muted truncate">
                      {job.roll_number}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="text-caption font-mono font-semibold text-ink">
                      {Number(job.readiness_score) > 0
                        ? `${Math.round(Number(job.readiness_score))}%`
                        : "New"}
                    </span>
                    {isCurrent && (
                      <span className="block text-caption font-ui text-lapis">
                        Active
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="border-t border-rule bg-sunk px-3 py-2">
            <Link
              href="/my-jobs"
              onClick={() => setOpen(false)}
              className="block text-caption font-ui font-semibold text-lapis hover:underline"
            >
              Manage or add another job →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
