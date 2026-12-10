import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getJobProgressBySlug } from "@/lib/data/candidate";
import type { JobProgressPayload, ThemeAccent } from "@/lib/types/candidate";
import type {
  PreparePoolCounts,
  PrepareSummaryPayload,
  SessionJobMeta,
  SessionReviewPayload,
  SessionStatePayload,
} from "@/lib/types/session";

function toAccent(raw: string | null | undefined): ThemeAccent {
  if (raw === "firoza" || raw === "sabz" || raw === "turmeric") return raw;
  return "lapis";
}

export interface PrepareSetupData {
  progress: JobProgressPayload;
  poolCounts: PreparePoolCounts;
  freeDailyLimit: number;
  todayPrepareAnswers: number;
}

export async function getPrepareSetupData(
  slug: string
): Promise<
  | { status: "ok"; data: PrepareSetupData }
  | { status: "not_found" }
  | { status: "not_enrolled"; slug: string }
> {
  const ctx = await getJobProgressBySlug(slug);
  if (ctx.status !== "ok") {
    return ctx.status === "not_found"
      ? { status: "not_found" }
      : { status: "not_enrolled", slug: ctx.slug };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "not_found" };

  const examId = ctx.data.examId;
  const [countsRes, examRes] = await Promise.all([
    supabase.rpc("get_prepare_pool_counts", {
      p_exam_id: examId,
      p_subject_ids: null,
    }),
    supabase
      .from("exams")
      .select("free_daily_mcq_limit")
      .eq("id", examId)
      .maybeSingle(),
  ]);

  const counts = (countsRes.data ?? {
    total: ctx.data.progress.coverage.total_mcqs,
    unseen: ctx.data.progress.coverage.unseen_count,
    wrong: ctx.data.progress.coverage.wrong_pool_count,
    due_today: ctx.data.progress.coverage.due_review_count,
    correct1: ctx.data.progress.coverage.correct1_count,
    mastered: ctx.data.progress.coverage.mastered_count,
    bookmarked: ctx.data.progress.coverage.bookmarked_count,
    mix_available:
      ctx.data.progress.coverage.unseen_count +
      ctx.data.progress.coverage.wrong_pool_count,
  }) as PreparePoolCounts;

  return {
    status: "ok",
    data: {
      progress: ctx.data.progress,
      poolCounts: counts,
      freeDailyLimit: examRes.data?.free_daily_mcq_limit ?? 30,
      todayPrepareAnswers: ctx.data.progress.activity.today_answers ?? 0,
    },
  };
}

async function fetchSessionJobMeta(examId: number): Promise<SessionJobMeta | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data } = await supabase
    .from("exams")
    .select(
      "id, slug, title, short_title, mock_total_questions, mock_duration_minutes, negative_marking_penalty, agencies(short_name, theme_accent)"
    )
    .eq("id", examId)
    .maybeSingle();

  if (!data) return null;
  const agency = Array.isArray(data.agencies) ? data.agencies[0] : data.agencies;

  return {
    exam_id: data.id,
    slug: data.slug,
    title: data.title,
    short_title: data.short_title,
    agency_short: agency?.short_name ?? "JOB",
    theme_accent: toAccent(agency?.theme_accent),
    mock_total_questions: data.mock_total_questions ?? 100,
    mock_duration_minutes: data.mock_duration_minutes ?? 90,
    negative_marking_penalty: Number(data.negative_marking_penalty ?? 0),
  };
}

export async function getSessionPageData(sessionId: string): Promise<
  | {
      status: "ok";
      session: SessionStatePayload;
      job: SessionJobMeta;
    }
  | { status: "revoked" }
  | { status: "not_found" }
> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "not_found" };

  const { data, error } = await supabase.rpc("get_session_state", {
    p_session_id: sessionId,
  });
  if (error) {
    if (error.message?.includes("job_access_revoked")) {
      return { status: "revoked" };
    }
    return { status: "not_found" };
  }
  if (!data) return { status: "not_found" };

  const session = data as SessionStatePayload;
  const job = await fetchSessionJobMeta(session.exam_id);
  if (!job) return { status: "not_found" };

  return { status: "ok", session, job };
}

export async function getPrepareSummaryData(sessionId: string): Promise<
  | {
      status: "ok";
      summary: PrepareSummaryPayload;
      review: SessionReviewPayload;
      job: SessionJobMeta;
    }
  | { status: "revoked" }
  | { status: "not_found" }
> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "not_found" };

  const { data: summaryRaw, error: sumErr } = await supabase.rpc(
    "finish_prepare_session",
    { p_session_id: sessionId }
  );
  if (sumErr) {
    if (sumErr.message?.includes("job_access_revoked")) {
      return { status: "revoked" };
    }
    return { status: "not_found" };
  }
  if (!summaryRaw) return { status: "not_found" };

  const { data: reviewRaw, error: revErr } = await supabase.rpc(
    "get_session_review",
    { p_session_id: sessionId, p_filter: "all" }
  );
  if (revErr) {
    if (revErr.message?.includes("job_access_revoked")) {
      return { status: "revoked" };
    }
    return { status: "not_found" };
  }
  if (!reviewRaw) return { status: "not_found" };

  const summary = summaryRaw as PrepareSummaryPayload;
  const review = reviewRaw as SessionReviewPayload;
  const job = await fetchSessionJobMeta(review.exam_id);
  if (!job) return { status: "not_found" };

  return { status: "ok", summary, review, job };
}
