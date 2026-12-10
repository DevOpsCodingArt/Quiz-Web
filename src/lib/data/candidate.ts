import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  CatalogJobOption,
  CatalogJobStatusItem,
  JobAnnouncementItem,
  JobProgressPayload,
  MyJobSummary,
  ThemeAccent,
} from "@/lib/types/candidate";

function toAccent(raw: string | null | undefined): ThemeAccent {
  if (raw === "firoza" || raw === "sabz" || raw === "turmeric") return raw;
  return "lapis";
}

export const getMyJobsList = cache(async (): Promise<MyJobSummary[]> => {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("get_my_jobs");
  if (error || !Array.isArray(data)) return [];
  return data as MyJobSummary[];
});

export const getMyJobCatalogStatus = cache(
  async (): Promise<CatalogJobStatusItem[]> => {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return [];

    const { data, error } = await supabase.rpc("get_my_job_catalog_status");
    if (error || !Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((row) => ({
      ...(row as unknown as CatalogJobStatusItem),
      negative_marking_penalty: Number(row.negative_marking_penalty ?? 0),
      access_price_pkr: Number(row.access_price_pkr ?? 0),
      theme_accent: toAccent(String(row.theme_accent ?? "")),
    }));
  }
);

export const getPublishedCatalogJobs = cache(
  async (): Promise<CatalogJobOption[]> => {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return [];

    const { data, error } = await supabase
      .from("exams")
      .select(
        "id, slug, title, short_title, bps_scale, department, roll_prefix, total_mcqs, mock_total_questions, mock_duration_minutes, negative_marking_penalty, official_test_date, employment_type, contract_duration, apply_url, access_price_pkr, agencies(short_name, name, theme_accent), subjects(id)"
      )
      .eq("is_published", true)
      .order("display_order", { ascending: true });

    if (error || !data) return [];

    return data.map((row) => {
      const agency = Array.isArray(row.agencies)
        ? row.agencies[0]
        : row.agencies;
      const subjects = Array.isArray(row.subjects) ? row.subjects : [];
      return {
        id: row.id,
        slug: row.slug,
        title: row.title,
        short_title: row.short_title,
        bps_scale: row.bps_scale || "",
        department: row.department || "",
        roll_prefix: row.roll_prefix || "JOB",
        total_mcqs: row.total_mcqs ?? 0,
        mock_total_questions: row.mock_total_questions ?? 100,
        mock_duration_minutes: row.mock_duration_minutes ?? 90,
        negative_marking_penalty: Number(row.negative_marking_penalty ?? 0),
        official_test_date: row.official_test_date ?? null,
        employment_type:
          row.employment_type === "contract" ? "contract" : "permanent",
        contract_duration: row.contract_duration || "",
        apply_url: row.apply_url || "",
        access_price_pkr: Number(row.access_price_pkr ?? 0),
        agency_short: agency?.short_name ?? "JOB",
        agency_name: agency?.name ?? "Competitive Examination",
        theme_accent: toAccent(agency?.theme_accent),
        subjects_count: subjects.length,
      };
    });
  }
);

interface JobContextData {
  examId: number;
  progress: JobProgressPayload;
  myJobs: MyJobSummary[];
  announcements: JobAnnouncementItem[];
}

export const getJobContextBySlug = cache(
  async (
    slug: string
  ): Promise<
    | { status: "ok"; data: JobContextData }
    | { status: "not_found" }
    | { status: "not_enrolled"; examId: number; slug: string }
  > => {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return { status: "not_found" };

    const { data: exam, error: examErr } = await supabase
      .from("exams")
      .select("id, slug")
      .eq("slug", slug)
      .eq("is_published", true)
      .maybeSingle();

    if (examErr || !exam) {
      return { status: "not_found" };
    }

    const [progressRes, myJobsRes, annRes] = await Promise.all([
      supabase.rpc("get_job_progress", { p_exam_id: exam.id }),
      supabase.rpc("get_my_jobs"),
      supabase
        .from("job_announcements")
        .select("id, kind, title, body_md, official_url, published_at")
        .eq("exam_id", exam.id)
        .eq("is_published", true)
        .order("published_at", { ascending: false })
        .limit(3),
    ]);

    if (progressRes.error) {
      if (
        progressRes.error.message.includes("not_enrolled_in_job") ||
        progressRes.error.code === "42501"
      ) {
        return { status: "not_enrolled", examId: exam.id, slug: exam.slug };
      }
      throw new Error(`get_job_progress failed: ${progressRes.error.message}`);
    }
    if (!progressRes.data) {
      return { status: "not_enrolled", examId: exam.id, slug: exam.slug };
    }

    return {
      status: "ok",
      data: {
        examId: exam.id,
        progress: progressRes.data as JobProgressPayload,
        myJobs: Array.isArray(myJobsRes.data)
          ? (myJobsRes.data as MyJobSummary[])
          : [],
        announcements: (annRes.data ?? []) as JobAnnouncementItem[],
      },
    };
  }
);
