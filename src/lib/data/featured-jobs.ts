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

const FALLBACK_JOBS: FeaturedJob[] = [
  {
    id: 1,
    slug: "ppsc-intelligence-officer-bs16",
    agencyShort: "PPSC",
    agencyName: "Punjab Public Service Commission",
    accent: "ppsc",
    title: "Intelligence Officer",
    bpsScale: "BS-16",
    rollPrefix: "PPSC-IO",
    totalMcqs: 2154,
    mockQuestions: 100,
    mockMinutes: 90,
    negativePenalty: 0.25,
    subjectsCount: 10,
    employmentType: "permanent",
    contractDuration: "",
    applyUrl: "",
    accessPricePkr: 1000,
  },
  {
    id: 2,
    slug: "psca-pco-2026",
    agencyShort: "PSCA",
    agencyName: "Punjab Safe Cities Authority",
    accent: "psca",
    title: "Police Communication Officer (PCO)",
    bpsScale: "PCO 2026",
    rollPrefix: "PSCA-PCO",
    totalMcqs: 1221,
    mockQuestions: 100,
    mockMinutes: 90,
    negativePenalty: 0,
    subjectsCount: 7,
    employmentType: "contract",
    contractDuration: "3 Years",
    applyUrl: "",
    accessPricePkr: 1000,
  },
];

export const FALLBACK_SAMPLE_MCQ: SampleMcq = {
  id: 101,
  jobLabel: "PPSC Intelligence Officer · BS-16",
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

function normalizeAccent(slug: string | null | undefined): AgencyAccent {
  if (slug === "psca" || slug === "fpsc" || slug === "nts") return slug;
  return "ppsc";
}

export async function getFeaturedJobs(): Promise<FeaturedJob[]> {
  "use cache";
  cacheTag("featured-jobs");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !anonKey) {
    cacheLife("minutes");
    return FALLBACK_JOBS;
  }

  try {
    const supabase = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data, error } = await supabase
      .from("exams")
      .select(
        "id, slug, title, bps_scale, roll_prefix, total_mcqs, mock_total_questions, mock_duration_minutes, negative_marking_penalty, employment_type, contract_duration, apply_url, access_price_pkr, agencies(slug, short_name, name), subjects(id)"
      )
      .eq("is_published", true)
      .order("display_order", { ascending: true })
      .limit(6);

    if (error || !data || data.length === 0) {
      cacheLife("minutes");
      return FALLBACK_JOBS;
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
    return FALLBACK_JOBS;
  }
}
