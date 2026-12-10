import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnvLocal() {
  const envPath = path.resolve(".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnvLocal();

const payloadPath = path.resolve(
  process.argv[2] || "dev-scripts/temp-files/import-web-pages-2026-12-10/payload.json"
);
if (!fs.existsSync(payloadPath)) {
  console.error(`Missing payload JSON: ${payloadPath}`);
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.service_role;
if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or service_role in .env.local");
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const payload = JSON.parse(fs.readFileSync(payloadPath, "utf8"));

// 1. Load existing agencies map
const { data: agencies, error: agErr } = await supabase
  .from("agencies")
  .select("id, slug");
if (agErr || !agencies) {
  throw new Error(`Failed loading public.agencies: ${agErr?.message}`);
}
const agencyIdBySlug = new Map(agencies.map((a) => [a.slug, a.id]));

const examIdBySqliteJob = new Map();
const subjectIdBySqliteSubj = new Map();

// 2. Upsert Jobs (exams), Subjects, and initial Announcement
for (const job of payload.jobs) {
  const agencyId = agencyIdBySlug.get(job.agency_slug);
  if (!agencyId) {
    throw new Error(`Agency slug '${job.agency_slug}' not found in public.agencies`);
  }

  const { data: upsertedExam, error: examErr } = await supabase
    .from("exams")
    .upsert(
      {
        agency_id: agencyId,
        slug: job.slug,
        roll_prefix: job.roll_prefix,
        title: job.title,
        short_title: job.short_title,
        bps_scale: job.bps_scale,
        department: job.department,
        category: job.category,
        description: job.description,
        syllabus_summary_md: job.syllabus_summary_md,
        cutoff_guidance_md: job.cutoff_guidance_md,
        employment_type: job.employment_type,
        contract_duration: job.contract_duration,
        apply_url: job.apply_url,
        access_price_pkr: job.access_price_pkr,
        mock_total_questions: job.mock_total_questions,
        mock_duration_minutes: job.mock_duration_minutes,
        marks_per_correct: job.marks_per_correct,
        negative_marking_penalty: job.negative_marking_penalty,
        passing_percentage: job.passing_percentage,
        free_daily_mcq_limit: job.free_daily_mcq_limit,
        free_mock_limit: job.free_mock_limit,
        has_urdu: job.has_urdu,
        is_published: job.is_published,
        display_order: job.display_order,
      },
      { onConflict: "slug" }
    )
    .select("id, slug, title")
    .single();

  if (examErr || !upsertedExam) {
    throw new Error(`Failed upserting exam ${job.slug}: ${examErr?.message}`);
  }
  examIdBySqliteJob.set(job.sqlite_id, upsertedExam.id);
  console.log(`Exam upserted: #${upsertedExam.id} ${upsertedExam.slug}`);

  for (const subj of job.subjects) {
    const { data: upsertedSubj, error: subjErr } = await supabase
      .from("subjects")
      .upsert(
        {
          exam_id: upsertedExam.id,
          name: subj.name,
          slug: subj.slug,
          syllabus_weight_label: subj.syllabus_weight_label,
          weight_pct: subj.weight_pct,
          mock_allocation: subj.mock_allocation,
          display_order: subj.display_order,
          is_active: subj.is_active,
        },
        { onConflict: "exam_id,slug" }
      )
      .select("id, slug")
      .single();

    if (subjErr || !upsertedSubj) {
      throw new Error(
        `Failed upserting subject ${subj.slug} for ${job.slug}: ${subjErr?.message}`
      );
    }
    subjectIdBySqliteSubj.set(subj.sqlite_id, upsertedSubj.id);
  }
  console.log(`  -> Upserted ${job.subjects.length} subjects.`);

  if (job.announcement) {
    const { count: existingAnn } = await supabase
      .from("job_announcements")
      .select("*", { count: "exact", head: true })
      .eq("exam_id", upsertedExam.id)
      .eq("title", job.announcement.title);

    if ((existingAnn ?? 0) === 0) {
      const { error: annErr } = await supabase.from("job_announcements").insert({
        exam_id: upsertedExam.id,
        kind: job.announcement.kind,
        title: job.announcement.title,
        body_md: job.announcement.body_md,
        official_url: job.announcement.official_url,
        is_published: true,
      });
      if (annErr) {
        throw new Error(`Failed inserting announcement: ${annErr.message}`);
      }
      console.log(`  -> Published initial job announcement.`);
    }
  }
}

// 3. Batch upsert MCQs (200 rows per batch; trigger auto-syncs exam & subject totals)
const BATCH_SIZE = 200;
const totalMcqs = payload.mcqs.length;
for (let i = 0; i < totalMcqs; i += BATCH_SIZE) {
  const slice = payload.mcqs.slice(i, i + BATCH_SIZE).map((m) => {
    const examId = examIdBySqliteJob.get(m.sqlite_job_id);
    const subjectId = subjectIdBySqliteSubj.get(m.sqlite_subject_id);
    if (!examId || !subjectId) {
      throw new Error(
        `Unmapped job/subject for MCQ seq=${m.subject_seq} (${m.sqlite_job_id}/${m.sqlite_subject_id})`
      );
    }
    return {
      exam_id: examId,
      subject_id: subjectId,
      subject_seq: m.subject_seq,
      external_source_id: m.external_source_id,
      content_hash: m.content_hash,
      question: m.question,
      question_urdu: m.question_urdu,
      option_a: m.option_a,
      option_b: m.option_b,
      option_c: m.option_c,
      option_d: m.option_d,
      option_e: m.option_e,
      correct_option: m.correct_option,
      correct_answer: m.correct_answer,
      explanation_why_md: m.explanation_why_md,
      explanation_extra_md: m.explanation_extra_md,
      source_label: m.source_label,
      source_url: m.source_url,
      occurrence_count: m.occurrence_count,
      is_public_sample: m.is_public_sample,
      status: m.status,
    };
  });

  const { error: mcqErr } = await supabase
    .from("mcqs")
    .upsert(slice, { onConflict: "exam_id,content_hash" });

  if (mcqErr) {
    throw new Error(
      `Failed MCQ batch ${i}..${i + slice.length}: ${mcqErr.message}`
    );
  }
  console.log(`Upserted ${Math.min(i + BATCH_SIZE, totalMcqs)} / ${totalMcqs} MCQs`);
}

// 4. Verify live database totals
const { data: verifyExams } = await supabase
  .from("exams")
  .select("id, slug, title, total_mcqs, is_published")
  .order("display_order");
const { count: mcqCount } = await supabase
  .from("mcqs")
  .select("*", { count: "exact", head: true });
const { count: subjCount } = await supabase
  .from("subjects")
  .select("*", { count: "exact", head: true });

console.log("Final verification:", {
  exams: verifyExams,
  subjects: subjCount,
  mcqs: mcqCount,
});
