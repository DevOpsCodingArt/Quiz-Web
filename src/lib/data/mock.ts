import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getJobProgressBySlug } from "@/lib/data/candidate";
import type { JobProgressPayload, ThemeAccent } from "@/lib/types/candidate";
import type { SessionJobMeta, SessionReviewPayload } from "@/lib/types/session";

function toAccent(raw: string | null | undefined): ThemeAccent {
  if (raw === "firoza" || raw === "sabz" || raw === "turmeric") return raw;
  return "lapis";
}

interface ActiveMockSnapshot {
  session_id: string;
  title: string;
  mode: "mock_full" | "mock_mini";
  total_questions: number;
  expires_at: string | null;
  remaining_seconds: number;
}

interface PastMockAttempt {
  id: number;
  session_id: string;
  mode: "mock_full" | "mock_mini";
  title: string;
  total_questions: number;
  correct: number;
  wrong: number;
  skipped: number;
  final_score: number;
  max_score: number;
  percentage: number;
  duration_seconds: number;
  was_auto_submitted: boolean;
  created_at: string;
  delta_pct: number | null;
}

export interface MockLobbyData {
  progress: JobProgressPayload;
  freeMockLimit: number;
  fullMocksTaken: number;
  marksPerCorrect: number;
  activeMock: ActiveMockSnapshot | null;
  pastMocks: PastMockAttempt[];
}

export async function getMockLobbyData(
  slug: string
): Promise<
  | { status: "ok"; data: MockLobbyData }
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
  const [examRes, activeSessRes, attemptsRes] = await Promise.all([
    supabase
      .from("exams")
      .select("free_mock_limit, marks_per_correct")
      .eq("id", examId)
      .maybeSingle(),
    supabase
      .from("quiz_sessions")
      .select("id, title, mode, total_questions, expires_at")
      .eq("exam_id", examId)
      .in("mode", ["mock_full", "mock_mini"])
      .eq("status", "active")
      .is("submitted_at", null)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("quiz_attempts")
      .select(
        "id, session_id, mode, title, total_questions, correct, wrong, skipped, final_score, max_score, percentage, duration_seconds, was_auto_submitted, created_at"
      )
      .eq("exam_id", examId)
      .in("mode", ["mock_full", "mock_mini"])
      .order("created_at", { ascending: false })
      .limit(25),
  ]);

  let activeMock: ActiveMockSnapshot | null = null;
  if (activeSessRes.data) {
    const row = activeSessRes.data;
    const remSec = row.expires_at
      ? Math.max(
          0,
          Math.floor((new Date(row.expires_at).getTime() - Date.now()) / 1000)
        )
      : 0;
    if (!row.expires_at || remSec > 0) {
      activeMock = {
        session_id: row.id,
        title: row.title,
        mode: row.mode as "mock_full" | "mock_mini",
        total_questions: row.total_questions,
        expires_at: row.expires_at,
        remaining_seconds: remSec,
      };
    }
  }

  const rawAttempts = attemptsRes.data ?? [];
  const pastMocks: PastMockAttempt[] = rawAttempts.map((a, idx) => {
    const prevSameMode = rawAttempts
      .slice(idx + 1)
      .find((p) => p.mode === a.mode);
    const pct = Number(a.percentage ?? 0);
    const delta =
      prevSameMode !== undefined
        ? Number((pct - Number(prevSameMode.percentage ?? 0)).toFixed(2))
        : null;

    return {
      id: a.id,
      session_id: a.session_id,
      mode: a.mode as "mock_full" | "mock_mini",
      title: a.title,
      total_questions: a.total_questions,
      correct: a.correct,
      wrong: a.wrong,
      skipped: a.skipped,
      final_score: Number(a.final_score ?? 0),
      max_score: Number(a.max_score ?? 0),
      percentage: pct,
      duration_seconds: a.duration_seconds ?? 0,
      was_auto_submitted: Boolean(a.was_auto_submitted),
      created_at: a.created_at,
      delta_pct: delta,
    };
  });

  const fullMocksTaken = pastMocks.filter((m) => m.mode === "mock_full").length;

  return {
    status: "ok",
    data: {
      progress: ctx.data.progress,
      freeMockLimit: examRes.data?.free_mock_limit ?? 1,
      fullMocksTaken,
      marksPerCorrect: Number(examRes.data?.marks_per_correct ?? 1),
      activeMock,
      pastMocks,
    },
  };
}

interface MockResultAttempt {
  id: number;
  session_id: string;
  mode: "mock_full" | "mock_mini";
  title: string;
  total_questions: number;
  attempted: number;
  correct: number;
  wrong: number;
  skipped: number;
  marks_per_correct: number;
  negative_marking: boolean;
  penalty_per_wrong: number;
  raw_score: number;
  negative_deduction: number;
  final_score: number;
  max_score: number;
  percentage: number;
  duration_seconds: number;
  was_auto_submitted: boolean;
  newly_mastered: number;
  added_to_wrong: number;
  created_at: string;
}

export interface MockResultData {
  review: SessionReviewPayload;
  attempt: MockResultAttempt;
  job: SessionJobMeta & { passing_percentage: number; roll_prefix: string };
  rollNumber: string;
  targetScore: number;
  candidateName: string;
  deltaPct: number | null;
}

export async function getMockResultData(
  sessionId: string,
  candidateName: string
): Promise<
  | { status: "ok"; data: MockResultData }
  | { status: "unsubmitted" }
  | { status: "revoked" }
  | { status: "not_found" }
> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "not_found" };

  const { data: reviewRaw, error: revErr } = await supabase.rpc(
    "get_session_review",
    { p_session_id: sessionId, p_filter: "all" }
  );

  if (revErr) {
    if (revErr.message?.includes("forbidden_review_before_submit")) {
      return { status: "unsubmitted" };
    }
    if (revErr.message?.includes("job_access_revoked")) {
      return { status: "revoked" };
    }
    return { status: "not_found" };
  }

  if (!reviewRaw) return { status: "not_found" };

  const review = reviewRaw as SessionReviewPayload;
  if (review.mode !== "mock_full" && review.mode !== "mock_mini") {
    return { status: "not_found" };
  }
  if (!review.attempt) {
    return { status: "unsubmitted" };
  }

  const attempt = review.attempt as unknown as MockResultAttempt;

  const [examRes, enrollRes, prevRes] = await Promise.all([
    supabase
      .from("exams")
      .select(
        "id, slug, title, short_title, roll_prefix, mock_total_questions, mock_duration_minutes, negative_marking_penalty, passing_percentage, agencies(short_name, theme_accent)"
      )
      .eq("id", review.exam_id)
      .maybeSingle(),
    supabase
      .from("user_exam_enrollments")
      .select("roll_seq, target_score")
      .eq("exam_id", review.exam_id)
      .maybeSingle(),
    supabase
      .from("quiz_attempts")
      .select("percentage")
      .eq("exam_id", review.exam_id)
      .eq("mode", review.mode)
      .lt("created_at", attempt.created_at)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (!examRes.data) return { status: "not_found" };
  const examRow = examRes.data;
  const agency = Array.isArray(examRow.agencies)
    ? examRow.agencies[0]
    : examRow.agencies;

  const rollSeq = enrollRes.data?.roll_seq ?? 1;
  const rollPrefix = examRow.roll_prefix || "JOB";
  const rollNumber = `${rollPrefix}-${String(rollSeq).padStart(5, "0")}`;

  const deltaPct =
    prevRes.data?.percentage !== undefined && prevRes.data?.percentage !== null
      ? Number(
          (Number(attempt.percentage) - Number(prevRes.data.percentage)).toFixed(2)
        )
      : null;

  return {
    status: "ok",
    data: {
      review,
      attempt,
      job: {
        exam_id: examRow.id,
        slug: examRow.slug,
        title: examRow.title,
        short_title: examRow.short_title,
        agency_short: agency?.short_name ?? "JOB",
        theme_accent: toAccent(agency?.theme_accent),
        mock_total_questions: examRow.mock_total_questions ?? 100,
        mock_duration_minutes: examRow.mock_duration_minutes ?? 90,
        negative_marking_penalty: Number(examRow.negative_marking_penalty ?? 0),
        passing_percentage: Number(examRow.passing_percentage ?? 40),
        roll_prefix: rollPrefix,
      },
      rollNumber,
      targetScore: enrollRes.data?.target_score ?? 80,
      candidateName,
      deltaPct,
    },
  };
}
