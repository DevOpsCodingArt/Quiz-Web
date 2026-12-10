"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { revalidatePublicCatalog } from "@/lib/admin/revalidate";
import type {
  AdminJobAnalyticsPayload,
  AdminWhoAmI,
  StaffAgencyRow,
  StaffExamRow,
} from "@/lib/types/admin";
import type { StaffMcqRow } from "@/components/admin/McqEditorModal";
import { JobSubjectsEditor } from "@/components/admin/jobs/JobSubjectsEditor";
import { JobSyllabusEditor } from "@/components/admin/jobs/JobSyllabusEditor";
import { JobMcqsStudioTab } from "@/components/admin/jobs/JobMcqsStudioTab";
import { JobConfigEditor } from "@/components/admin/jobs/JobConfigEditor";
import { JobNoticesAndAnalytics } from "@/components/admin/jobs/JobNoticesAndAnalytics";

type JobStudioTab = "subjects" | "syllabus" | "mcqs" | "config" | "notices";

interface AdminJobDetailWorkspaceProps {
  whoami: AdminWhoAmI;
  exam: StaffExamRow;
  agencies: StaffAgencyRow[];
  analytics: AdminJobAnalyticsPayload | null;
  initialMcqs: StaffMcqRow[];
  initialMcqsTotal: number;
  initialTab?: string;
}

function resolveInitialTab(
  rawTab: string | undefined,
  subjectCount: number
): JobStudioTab {
  if (rawTab === "cohort") return "notices";
  if (
    rawTab === "subjects" ||
    rawTab === "syllabus" ||
    rawTab === "mcqs" ||
    rawTab === "config" ||
    rawTab === "notices"
  ) {
    return rawTab;
  }
  return subjectCount === 0 ? "subjects" : "notices";
}

export function AdminJobDetailWorkspace({
  whoami,
  exam,
  agencies,
  analytics,
  initialMcqs,
  initialMcqsTotal,
  initialTab,
}: AdminJobDetailWorkspaceProps) {
  const router = useRouter();
  const [tab, setTab] = useState<JobStudioTab>(() =>
    resolveInitialTab(initialTab, exam.subjects.length)
  );
  const [mcqSubjectFilter, setMcqSubjectFilter] = useState<number | null>(null);

  const isContract = exam.employment_type === "contract";
  const pricePkr = Number(exam.access_price_pkr ?? 0);
  const isOpenFree = exam.access_policy === "open_free";

  function handleStudioRefresh() {
    revalidatePublicCatalog(exam.slug);
    router.refresh();
  }

  return (
    <div className="space-y-6 text-admin">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <Link
            href="/admin/jobs"
            className="text-caption font-ui font-semibold text-lapis hover:underline"
          >
            ← All Jobs CMS
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-display-m text-ink">
              {exam.title}
            </h1>
            <span
              className={`px-2 py-0.5 rounded-sm border text-caption font-mono uppercase ${
                exam.is_published
                  ? "bg-sabz-tint border-sabz-border text-sabz"
                  : "bg-turmeric-tint border-turmeric-border text-turmeric-ink"
              }`}
            >
              {exam.is_published ? "Published" : "Draft"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption font-mono text-ink-muted">
            <span>{exam.agency_name || exam.agency_short}</span>
            <span>·</span>
            <span>
              {isContract
                ? `Contract${exam.contract_duration ? ` (${exam.contract_duration})` : ""}`
                : "Permanent"}
            </span>
            <span>·</span>
            <span
              className={
                isOpenFree
                  ? "text-sabz font-semibold"
                  : "text-lapis font-semibold"
              }
            >
              {isOpenFree
                ? "Free Open Access"
                : pricePkr > 0
                  ? `PKR ${pricePkr} · Approval Required`
                  : "Approval Required"}
            </span>
            <span>·</span>
            <span>/{exam.slug}</span>
            <span>·</span>
            <span>{exam.total_mcqs} verified MCQs</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {exam.apply_url && (
            <a
              href={exam.apply_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center min-h-9 px-3.5 rounded-sm border border-rule bg-sheet hover:bg-paper-hover text-caption font-ui font-semibold text-ink"
            >
              Official Apply URL ↗
            </a>
          )}
          <Link
            href={`/jobs/${exam.slug}`}
            className="inline-flex items-center min-h-9 px-3.5 rounded-sm border border-rule bg-sheet hover:bg-paper-hover text-caption font-ui font-semibold text-ink"
          >
            Public Job Page ↗
          </Link>
          <Link
            href={`/admin/notifications?audience=exam&exam=${exam.id}`}
            className="inline-flex items-center min-h-9 px-3.5 rounded-sm border border-rule bg-sheet hover:bg-paper-hover text-caption font-ui font-semibold text-ink"
          >
            Notify Cohort →
          </Link>
        </div>
      </div>

      {/* 5-Tab Job Studio Bar */}
      <div className="flex flex-wrap items-center gap-1 border-b border-rule">
        {(
          [
            { k: "subjects", l: `Subjects & Weights (${exam.subjects.length})` },
            { k: "syllabus", l: "Syllabus & Details" },
            { k: "mcqs", l: `MCQs & Bulk Import (${exam.total_mcqs})` },
            { k: "config", l: "Config, Pricing & Publish" },
            {
              k: "notices",
              l: `Notices (${exam.announcements?.length ?? 0}) & Cohort`,
            },
          ] as const
        ).map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setTab(t.k)}
            className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 cursor-pointer ${
              tab === t.k
                ? "border-turmeric text-ink"
                : "border-transparent text-ink-soft hover:text-ink"
            }`}
          >
            {t.l}
          </button>
        ))}
      </div>

      {tab === "subjects" && (
        <JobSubjectsEditor
          examId={exam.id}
          subjects={exam.subjects}
          onRefresh={handleStudioRefresh}
          onOpenMcqsForSubject={(subjId) => {
            setMcqSubjectFilter(subjId);
            setTab("mcqs");
          }}
        />
      )}

      {tab === "syllabus" && (
        <JobSyllabusEditor exam={exam} onRefresh={handleStudioRefresh} />
      )}

      {tab === "mcqs" && (
        <JobMcqsStudioTab
          whoami={whoami}
          exam={exam}
          initialItems={initialMcqs}
          initialTotal={initialMcqsTotal}
          subjectFilter={mcqSubjectFilter}
          onSubjectFilterChange={setMcqSubjectFilter}
          onCatalogChange={handleStudioRefresh}
          onGoToSubjects={() => setTab("subjects")}
        />
      )}

      {tab === "config" && (
        <JobConfigEditor
          exam={exam}
          agencies={agencies}
          onRefresh={handleStudioRefresh}
        />
      )}

      {tab === "notices" && (
        <JobNoticesAndAnalytics
          exam={exam}
          analytics={analytics}
          onRefresh={handleStudioRefresh}
        />
      )}
    </div>
  );
}
