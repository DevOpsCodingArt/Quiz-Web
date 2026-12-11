import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getCurrentAccount } from "@/lib/auth/session";
import { getMyJobsList } from "@/lib/data/candidate";
import {
  HistoryWorkspace,
  type HistorySessionRow,
} from "@/components/history/HistoryWorkspace";

function HistorySkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-14 w-64 rounded-sm bg-sheet border border-rule" />
      <div className="h-16 rounded-md bg-sheet border border-rule" />
      <div className="h-72 rounded-md bg-sheet border border-rule" />
    </div>
  );
}

async function HistoryContent() {
  const account = await getCurrentAccount();
  if (!account) redirect("/login?next=/history");

  const supabase = await createSupabaseServerClient();
  const myJobs = await getMyJobsList();
  const jobByExamId = new Map(myJobs.map((j) => [j.exam_id, j]));
  const allowedExamIds = [...jobByExamId.keys()];

  const sessRes =
    supabase && allowedExamIds.length > 0
      ? await supabase
          .from("quiz_sessions")
          .select(
            "id, exam_id, mode, status, title, total_questions, started_at, submitted_at, quiz_attempts(final_score, max_score, percentage, correct, wrong, skipped, duration_seconds)"
          )
          .in("exam_id", allowedExamIds)
          .order("started_at", { ascending: false })
          .limit(100)
      : { data: [], error: null };

  if (sessRes.error) {
    throw new Error(`Could not load session history: ${sessRes.error.message}`);
  }

  const rows: HistorySessionRow[] = (sessRes.data ?? []).flatMap((s) => {
    const job = jobByExamId.get(s.exam_id);
    if (!job) return [];
    const attempt = Array.isArray(s.quiz_attempts)
      ? s.quiz_attempts[0]
      : s.quiz_attempts;

    return [
      {
        session_id: s.id,
        exam_id: s.exam_id,
        job_slug: job.slug,
        job_short_title: job.short_title,
        agency_short: job.agency_short,
        theme_accent: job.theme_accent,
        mode: s.mode as HistorySessionRow["mode"],
        status: s.status as HistorySessionRow["status"],
        title: s.title,
        total_questions: s.total_questions,
        started_at: s.started_at,
        submitted_at: s.submitted_at,
        percentage: attempt ? Number(attempt.percentage) : null,
        final_score: attempt ? Number(attempt.final_score) : null,
        max_score: attempt ? Number(attempt.max_score) : null,
        correct: attempt ? attempt.correct : null,
        wrong: attempt ? attempt.wrong : null,
        skipped: attempt ? attempt.skipped : null,
        duration_seconds: attempt ? attempt.duration_seconds : null,
      },
    ];
  });

  return (
    <HistoryWorkspace
      rows={rows}
      jobs={myJobs.map((j) => ({
        exam_id: j.exam_id,
        short_title: j.short_title,
      }))}
    />
  );
}

export default function CandidateHistoryPage() {
  return (
    <Suspense fallback={<HistorySkeleton />}>
      <HistoryContent />
    </Suspense>
  );
}
