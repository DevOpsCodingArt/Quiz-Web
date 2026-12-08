import { createClient } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";
import {
  getFeaturedJobs,
  type AgencyAccent,
  type FeaturedJob,
} from "@/lib/data/featured-jobs";
import type { SessionOption } from "@/lib/types/session";

interface PublicJobDetail extends FeaturedJob {
  shortTitle: string;
  department: string;
  description: string;
  syllabusSummary: string;
  cutoffGuidance: string;
  passingPercentage: number;
  officialTestDate: string | null;
  subjects: Array<{
    id: number;
    name: string;
    weightPct: number;
    mockAllocation: number;
    questionCount: number;
  }>;
  announcements: Array<{
    id: number;
    kind: string;
    title: string;
    bodyMd: string;
    officialUrl: string;
    publishedAt: string;
  }>;
}

export interface PublicSampleMcqItem {
  mcq_id: number;
  subject_name: string;
  question: string;
  question_urdu: string;
  options: SessionOption[];
  correct_option: string;
  correct_answer: string;
  explanation_why_md: string;
  explanation_extra_md: string;
}

function normalizeAccent(slug: string | null | undefined): AgencyAccent {
  if (slug === "psca" || slug === "fpsc" || slug === "nts") return slug;
  return "ppsc";
}

function getAnonClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function getPublicCatalogJobs(): Promise<FeaturedJob[]> {
  "use cache";
  cacheTag("catalog-jobs");

  const supabase = getAnonClient();
  if (!supabase) {
    cacheLife("minutes");
    return getFeaturedJobs();
  }

  try {
    const { data, error } = await supabase
      .from("exams")
      .select(
        "id, slug, title, bps_scale, roll_prefix, total_mcqs, mock_total_questions, mock_duration_minutes, negative_marking_penalty, employment_type, contract_duration, apply_url, access_price_pkr, agencies(slug, short_name, name), subjects(id)"
      )
      .eq("is_published", true)
      .order("display_order", { ascending: true });

    if (error || !data || data.length === 0) {
      cacheLife("minutes");
      return getFeaturedJobs();
    }

    cacheLife("hours");
    return data.map((row) => {
      const agency = Array.isArray(row.agencies)
        ? row.agencies[0]
        : row.agencies;
      const subjects = Array.isArray(row.subjects) ? row.subjects : [];
      return {
        id: row.id,
        slug: row.slug,
        agencyShort: agency?.short_name ?? "JOB",
        agencyName: agency?.name ?? "Competitive Examination",
        accent: normalizeAccent(agency?.slug),
        title: row.title,
        bpsScale: row.bps_scale || "Competitive",
        rollPrefix: row.roll_prefix || "JOB",
        totalMcqs: row.total_mcqs ?? 0,
        mockQuestions: row.mock_total_questions ?? 100,
        mockMinutes: row.mock_duration_minutes ?? 90,
        negativePenalty: Number(row.negative_marking_penalty ?? 0),
        subjectsCount: subjects.length,
        employmentType:
          row.employment_type === "contract" ? "contract" : "permanent",
        contractDuration: row.contract_duration || "",
        applyUrl: row.apply_url || "",
        accessPricePkr: Number(row.access_price_pkr ?? 0),
      };
    });
  } catch {
    cacheLife("minutes");
    return getFeaturedJobs();
  }
}

export async function getPublicJobDetail(
  slug: string
): Promise<{ job: PublicJobDetail; samples: PublicSampleMcqItem[] } | null> {
  "use cache";
  cacheTag(`public-job-${slug}`);

  const supabase = getAnonClient();
  if (!supabase) {
    cacheLife("minutes");
    return null;
  }

  try {
    const { data: exam, error } = await supabase
      .from("exams")
      .select(
        "id, slug, title, short_title, bps_scale, department, description, syllabus_summary_md, cutoff_guidance_md, roll_prefix, total_mcqs, mock_total_questions, mock_duration_minutes, negative_marking_penalty, passing_percentage, official_test_date, employment_type, contract_duration, apply_url, access_price_pkr, agencies(slug, short_name, name), subjects(id, name, weight_pct, mock_allocation, question_count, display_order, is_active)"
      )
      .eq("slug", slug)
      .eq("is_published", true)
      .maybeSingle();

    if (error || !exam) {
      cacheLife("minutes");
      return null;
    }

    const [annRes, samplesRes] = await Promise.all([
      supabase
        .from("job_announcements")
        .select("id, kind, title, body_md, official_url, published_at")
        .eq("exam_id", exam.id)
        .eq("is_published", true)
        .order("published_at", { ascending: false })
        .limit(5),
      supabase.rpc("get_public_job_samples", { p_exam_slug: slug }),
    ]);

    const agency = Array.isArray(exam.agencies)
      ? exam.agencies[0]
      : exam.agencies;
    const rawSubjs = Array.isArray(exam.subjects) ? exam.subjects : [];
    const activeSubjs = rawSubjs
      .filter((s) => s.is_active !== false)
      .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));

    cacheLife("hours");
    return {
      job: {
        id: exam.id,
        slug: exam.slug,
        agencyShort: agency?.short_name ?? "JOB",
        agencyName: agency?.name ?? "Competitive Examination",
        accent: normalizeAccent(agency?.slug),
        title: exam.title,
        shortTitle: exam.short_title || exam.title,
        bpsScale: exam.bps_scale || "Competitive",
        department: exam.department || "",
        description: exam.description || "",
        syllabusSummary: exam.syllabus_summary_md || "",
        cutoffGuidance: exam.cutoff_guidance_md || "",
        rollPrefix: exam.roll_prefix || "JOB",
        totalMcqs: exam.total_mcqs ?? 0,
        mockQuestions: exam.mock_total_questions ?? 100,
        mockMinutes: exam.mock_duration_minutes ?? 90,
        negativePenalty: Number(exam.negative_marking_penalty ?? 0),
        passingPercentage: Number(exam.passing_percentage ?? 40),
        officialTestDate: exam.official_test_date ?? null,
        employmentType:
          exam.employment_type === "contract" ? "contract" : "permanent",
        contractDuration: exam.contract_duration || "",
        applyUrl: exam.apply_url || "",
        accessPricePkr: Number(exam.access_price_pkr ?? 0),
        subjectsCount: activeSubjs.length,
        subjects: activeSubjs.map((s) => ({
          id: s.id,
          name: s.name,
          weightPct: Number(s.weight_pct ?? 0),
          mockAllocation: s.mock_allocation ?? 0,
          questionCount: s.question_count ?? 0,
        })),
        announcements: (annRes.data ?? []).map((a) => ({
          id: a.id,
          kind: a.kind,
          title: a.title,
          bodyMd: a.body_md || "",
          officialUrl: a.official_url || "",
          publishedAt: a.published_at,
        })),
      },
      samples: Array.isArray(samplesRes.data)
        ? (samplesRes.data as PublicSampleMcqItem[])
        : [],
    };
  } catch {
    cacheLife("minutes");
    return null;
  }
}
