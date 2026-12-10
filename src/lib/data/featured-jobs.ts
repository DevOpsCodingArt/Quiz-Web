import { createClient } from "@supabase/supabase-js";
import { cacheLife, cacheTag } from "next/cache";

export type AgencyAccent = "ppsc" | "psca" | "fpsc" | "nts";

export interface FeaturedJob {
  id: number;
  slug: string;
  agencyShort: string;
  agencyName: string;
  accent: AgencyAccent;
  title: string;
  bpsScale: string;
  rollPrefix: string;
  totalMcqs: number;
  mockQuestions: number;
  mockMinutes: number;
  negativePenalty: number;
  subjectsCount: number;
  employmentType?: "permanent" | "contract";
  contractDuration?: string;
  applyUrl?: string;
  accessPricePkr?: number;
  accessPolicy?: "approval_required" | "open_free";
}

interface SampleMcqOption {
  label: "A" | "B" | "C" | "D";
  key: "A" | "B" | "C" | "D";
  text: string;
}

export interface SampleMcq {
  id: number;
  jobLabel: string;
  subjectName: string;
  question: string;
  options: SampleMcqOption[];
  correctKey: "A" | "B" | "C" | "D";
  why: string;
  extraInfo: string;
  sourceLabel: string;
}

export const HERO_SAMPLE_MCQ: SampleMcq = {
  id: 101,
  jobLabel: "PPSC One-Paper · Sample MCQ",
  subjectName: "Pakistan Studies",
  question:
    "Who administered the oath of office to Quaid-e-Azam Muhammad Ali Jinnah as the first Governor-General of Pakistan on 15 August 1947?",
  options: [
    { label: "A", key: "A", text: "Lord Louis Mountbatten" },
    { label: "B", key: "B", text: "Justice Mian Abdul Rashid" },
    { label: "C", key: "C", text: "Liaquat Ali Khan" },
    { label: "D", key: "D", text: "Sir Francis Mudie" },
  ],
  correctKey: "B",
  why: "Justice Sir Mian Abdul Rashid, then Chief Justice of the Lahore High Court (and later Pakistan's first Chief Justice of the Federal Court), administered the oath to Quaid-e-Azam in Karachi on 15 August 1947.",
  extraInfo:
    "Frequently confused with Lord Mountbatten, who attended the power transfer ceremony on 14 August 1947 but did not administer the Governor-General oath. Liaquat Ali Khan took oath as the first Prime Minister the same day.",
  sourceLabel: "PPSC One-Paper Past Papers",
};

export function normalizeAgencyAccent(slug: string | null | undefined): AgencyAccent {
  if (slug === "psca" || slug === "fpsc" || slug === "nts") return slug;
  return "ppsc";
}

export function getPublicAnonClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    // "use cache" owns the cache lifetime; bypass Next fetch-cache so stale build snapshots never stick across rebuilds or revalidateTag.
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    },
  });
}

export async function getFeaturedJobs(): Promise<FeaturedJob[]> {
  "use cache";
  cacheTag("featured-jobs");

  const supabase = getPublicAnonClient();
  if (!supabase) {
    cacheLife("minutes");
    return [];
  }

  try {
    const { data, error } = await supabase
      .from("exams")
      .select(
        "id, slug, title, bps_scale, roll_prefix, total_mcqs, mock_total_questions, mock_duration_minutes, negative_marking_penalty, employment_type, contract_duration, apply_url, access_price_pkr, access_policy, agencies(slug, short_name, name), subjects(id)"
      )
      .eq("is_published", true)
      .order("display_order", { ascending: true })
      .limit(6);

    if (error || !data || data.length === 0) {
      cacheLife("minutes");
      return [];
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
        accent: normalizeAgencyAccent(agency?.slug),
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
        accessPolicy:
          row.access_policy === "open_free" ? "open_free" : "approval_required",
      };
    });
  } catch {
    cacheLife("minutes");
    return [];
  }
}

export async function getHeroSampleMcq(): Promise<SampleMcq | null> {
  "use cache";
  cacheTag("featured-jobs");

  const supabase = getPublicAnonClient();
  if (!supabase) {
    cacheLife("minutes");
    return null;
  }

  try {
    const { data: exam } = await supabase
      .from("exams")
      .select("slug, short_title, title, bps_scale, agencies(short_name)")
      .eq("is_published", true)
      .gt("total_mcqs", 0)
      .order("display_order", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!exam) {
      cacheLife("minutes");
      return null;
    }

    const { data: samples, error } = await supabase.rpc("get_public_job_samples", {
      p_exam_slug: exam.slug,
    });
    if (error || !Array.isArray(samples) || samples.length === 0) {
      cacheLife("minutes");
      return null;
    }

    const first = samples[0] as {
      mcq_id?: number;
      subject_name?: string;
      question?: string;
      options?: Array<{ key?: string; label?: string; text?: string }>;
      correct_option?: string;
      explanation_why_md?: string;
      explanation_extra_md?: string;
    };

    const opts: SampleMcqOption[] = (first.options ?? [])
      .filter(
        (o): o is { key: "A" | "B" | "C" | "D"; label?: string; text: string } =>
          (o.key === "A" || o.key === "B" || o.key === "C" || o.key === "D") &&
          typeof o.text === "string"
      )
      .slice(0, 4)
      .map((o) => ({
        label: o.key,
        key: o.key,
        text: o.text,
      }));

    const key = first.correct_option;
    const validKey: "A" | "B" | "C" | "D" =
      key === "A" || key === "B" || key === "C" || key === "D" ? key : "A";

    if (!first.mcq_id || !first.question || opts.length < 2) {
      cacheLife("minutes");
      return null;
    }

    const agency = Array.isArray(exam.agencies)
      ? exam.agencies[0]
      : exam.agencies;

    cacheLife("hours");
    return {
      id: first.mcq_id,
      jobLabel: `${exam.short_title || exam.title}${exam.bps_scale ? ` · ${exam.bps_scale}` : ""}`,
      subjectName: first.subject_name || "General",
      question: first.question,
      options: opts,
      correctKey: validKey,
      why:
        first.explanation_why_md ||
        "Answer key verified in the live exam question bank.",
      extraInfo: first.explanation_extra_md || "",
      sourceLabel: agency?.short_name
        ? `${agency.short_name} Verified Bank`
        : "Verified Question Bank",
    };
  } catch {
    cacheLife("minutes");
    return null;
  }
}
