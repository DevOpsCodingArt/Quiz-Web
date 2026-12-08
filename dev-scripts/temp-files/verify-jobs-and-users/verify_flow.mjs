import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

function loadEnv() {
  const env = {};
  for (const raw of fs.readFileSync(path.resolve(".env.local"), "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    const k = line.slice(0, idx).trim();
    let v = line.slice(idx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    env[k] = v;
  }
  return env;
}

async function signIn(env, email, password) {
  const jar = new Map();
  const sb = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => Array.from(jar.entries()).map(([name, value]) => ({ name, value })),
        setAll: (cookies) => {
          for (const { name, value } of cookies) {
            if (value) jar.set(name, value);
            else jar.delete(name);
          }
        },
      },
    }
  );
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Auth failed for ${email}: ${error.message}`);
  const cookie = Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
  return { sb, cookie, userId: data.user.id };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

const env = loadEnv();
const baseUrl = process.env.BASE_URL || "http://localhost:3022";
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || env.service_role;
assert(serviceKey, "Missing SUPABASE_SERVICE_ROLE_KEY or service_role in .env.local");

const serviceClient = createClient(env.NEXT_PUBLIC_SUPABASE_URL, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

for (let i = 0; i < 30; i++) {
  try {
    await fetch(`${baseUrl}/`, { redirect: "manual" });
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 400));
  }
}

const admin = await signIn(env, "superadmin@tayyari.pk", "TayyariAdmin#2026");
const cand = await signIn(env, "candidate@tayyari.pk", "TayyariUser#2026");

const stamp = Date.now();
const testUserEmail = `e2e.free.${stamp}@tayyari.pk`;
const testUsername = `e2e_free_${String(stamp).slice(-6)}`;
const trialUserEmail = `e2e.trial.${stamp}@tayyari.pk`;
const trialUsername = `e2e_trial_${String(stamp).slice(-6)}`;
const testSlug = `e2e-contract-analyst-${stamp}`;
const testAgencyName = `E2E Agency ${stamp}`;

let createdUserId = null;
let trialUserId = null;
let createdExamId = null;

async function cleanupTestUser(uid) {
  if (!uid) return;
  await serviceClient.from("user_notifications").delete().eq("user_id", uid);
  await serviceClient.from("quiz_attempts").delete().eq("user_id", uid);
  await serviceClient.from("session_items").delete().eq("user_id", uid);
  await serviceClient.from("quiz_sessions").delete().eq("user_id", uid);
  await serviceClient.from("user_mcq_progress").delete().eq("user_id", uid);
  await serviceClient.from("user_subject_stats").delete().eq("user_id", uid);
  await serviceClient.from("user_exam_stats").delete().eq("user_id", uid);
  await serviceClient.from("user_daily_activity").delete().eq("user_id", uid);
  await serviceClient.from("entitlements").delete().eq("user_id", uid);
  await serviceClient.from("user_exam_enrollments").delete().eq("user_id", uid);
  await serviceClient.from("profiles").delete().eq("id", uid);
  const { error: delAuthErr } = await serviceClient.auth.admin.deleteUser(uid);
  if (delAuthErr) {
    console.warn(`Warning cleaning auth user ${uid}:`, delAuthErr.message);
  }
}

// Clean any stale E2E test users/exams from interrupted runs
const { data: staleUsers } = await serviceClient.auth.admin.listUsers({ perPage: 200 });
for (const u of staleUsers?.users ?? []) {
  if (u.email?.startsWith("e2e.free.") || u.email?.startsWith("e2e.trial.")) {
    await cleanupTestUser(u.id);
  }
}

const { data: staleExams } = await serviceClient
  .from("exams")
  .select("id, agency_id")
  .like("slug", "e2e-contract-analyst-%");
for (const ex of staleExams ?? []) {
  await serviceClient.from("profiles").update({ active_exam_id: 1 }).eq("active_exam_id", ex.id);
  await serviceClient.from("user_exam_enrollments").delete().eq("exam_id", ex.id);
  await serviceClient.from("job_announcements").delete().eq("exam_id", ex.id);
  await serviceClient.from("mcqs").delete().eq("exam_id", ex.id);
  await serviceClient.from("subjects").delete().eq("exam_id", ex.id);
  await serviceClient.from("exams").delete().eq("id", ex.id);
}
await serviceClient.from("agencies").delete().like("name", "E2E Agency %");

try {
  // 1. SSR hierarchy & UI layout verification
  const adminOverviewRes = await fetch(`${baseUrl}/admin`, {
    headers: { cookie: admin.cookie },
    redirect: "manual",
  });
  assert(adminOverviewRes.status === 200, `Expected 200 on /admin, got ${adminOverviewRes.status}`);
  const adminOverviewHtml = await adminOverviewRes.text();
  const idxCreateBtn = adminOverviewHtml.indexOf("Create User");
  const idxLedger = adminOverviewHtml.indexOf("Per-Job Health");
  assert(idxCreateBtn !== -1 && idxLedger !== -1 && idxCreateBtn < idxLedger, "Create User bar must render above Per-Job Health & Catalog on /admin");
  console.log("1. /admin places Create User & Access bar above Per-Job Health & Catalog");

  const usersRes = await fetch(`${baseUrl}/admin/users`, {
    headers: { cookie: admin.cookie },
    redirect: "manual",
  });
  assert(usersRes.status === 200, `Expected 200 on /admin/users, got ${usersRes.status}`);
  const usersHtml = await usersRes.text();
  assert(usersHtml.includes("Create User"), "Expected Create User CTA on /admin/users");

  // 2. Cloaking security check on /api/admin/users/create
  const anonCreateRes = await fetch(`${baseUrl}/api/admin/users/create`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "x@y.pk" }),
    redirect: "manual",
  });
  assert(anonCreateRes.status === 404, `Anon POST /api/admin/users/create must return 404, got ${anonCreateRes.status}`);

  const candCreateRes = await fetch(`${baseUrl}/api/admin/users/create`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: cand.cookie },
    body: JSON.stringify({ email: "x@y.pk" }),
    redirect: "manual",
  });
  assert(candCreateRes.status === 404, `Candidate POST /api/admin/users/create must return 404, got ${candCreateRes.status}`);
  console.log("2. Non-superadmin /api/admin/users/create cloaked -> HTTP 404");

  // 3. Superadmin creates active user + Free Full Access (0 PKR)
  const createRes = await fetch(`${baseUrl}/api/admin/users/create`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: admin.cookie },
    body: JSON.stringify({
      email: testUserEmail,
      password: "E2eUserPass#2026",
      full_name: "E2E Free Candidate",
      username: testUsername,
      city: "Islamabad",
      role: "candidate",
      access_mode: "free_full_access",
      grant_scope: "all_access",
      valid_days: 30,
      reason: "E2E flow verification",
    }),
  });
  const createBody = await createRes.json();
  if (createBody?.user_id) createdUserId = createBody.user_id;
  assert((createRes.status === 200 || createRes.status === 201) && createBody.ok && createBody.user_id, `Expected 200/201 ok from create route, got ${createRes.status}: ${JSON.stringify(createBody)}`);

  // Created user signs in immediately without confirmation email
  const newUser = await signIn(env, testUserEmail, "E2eUserPass#2026");
  const { error: enrollErr } = await newUser.sb.rpc("enroll_in_job", {
    p_exam_id: 1,
    p_test_date: null,
    p_target_score: 75,
  });
  assert(!enrollErr, `enroll_in_job failed for newly created user: ${enrollErr?.message}`);

  const { data: myJobsBefore } = await newUser.sb.rpc("get_my_jobs");
  const job1Before = (myJobsBefore || []).find((j) => j.exam_id === 1);
  assert(job1Before?.has_paid_pass === true, "Expected free_full_access user to have has_paid_pass=true on paid exam 1");

  // Revoke entitlement -> verify has_paid_pass flips back to false
  const { data: u360 } = await admin.sb.rpc("admin_get_user_360", { p_user_id: createdUserId });
  const activeEnt = (u360?.entitlements || []).find((e) => e.status === "active");
  assert(activeEnt && activeEnt.access_kind === "free_grant", `Expected active free_grant entitlement, got ${JSON.stringify(u360?.entitlements)}`);

  const { error: revErr } = await admin.sb.rpc("admin_revoke_entitlement", {
    p_entitlement_id: activeEnt.id,
    p_reason: "E2E revoke test",
  });
  assert(!revErr, `admin_revoke_entitlement failed: ${revErr?.message}`);

  const { data: myJobsAfter } = await newUser.sb.rpc("get_my_jobs");
  const job1After = (myJobsAfter || []).find((j) => j.exam_id === 1);
  assert(job1After?.has_paid_pass === false, "Expected has_paid_pass=false on exam 1 after revoking free_full_access");
  console.log("3. Create user + immediate login + free_full_access grant & revoke verified");

  // 3B. Limited-Trial (free_standard) user + pre-enrolled job MUST open every job page & RPC cleanly
  const trialRes = await fetch(`${baseUrl}/api/admin/users/create`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: admin.cookie },
    body: JSON.stringify({
      email: trialUserEmail,
      password: "E2eUserPass#2026",
      full_name: "E2E Limited Trial Candidate",
      username: trialUsername,
      city: "Lahore",
      role: "candidate",
      enroll_exam_ids: [1],
      access_mode: "free_standard",
      reason: "E2E limited trial regression test",
    }),
  });
  const trialBody = await trialRes.json();
  if (trialBody?.user_id) trialUserId = trialBody.user_id;
  assert(trialRes.status === 200 && trialBody.ok && trialBody.user_id, `Limited trial create failed: ${trialRes.status}: ${JSON.stringify(trialBody)}`);

  const trialUser = await signIn(env, trialUserEmail, "E2eUserPass#2026");

  // RPC schema verification for get_job_progress
  const { data: prog, error: progErr } = await trialUser.sb.rpc("get_job_progress", { p_exam_id: 1 });
  assert(!progErr && prog?.job?.slug === "ppsc-intelligence-officer-bs16", `get_job_progress failed: ${progErr?.message}`);
  assert(prog.enrollment?.has_paid_pass === false, "Limited trial user must have has_paid_pass=false on paid exam 1");
  assert(Array.isArray(prog.subjects) && prog.subjects.length > 0 && prog.subjects[0].name, "build_job_progress subjects[].name missing");
  assert(Array.isArray(prog.mock_trend), "build_job_progress mock_trend must be an array");
  assert(typeof prog.activity?.today_answers === "number" && Array.isArray(prog.activity?.heatmap_84d), "build_job_progress activity schema mismatch");

  // Every candidate job SSR route must render HTTP 200 (NO redirect back to /my-jobs?enroll=...)
  for (const subPath of [
    "/my-jobs",
    "/jobs/ppsc-intelligence-officer-bs16/home",
    "/jobs/ppsc-intelligence-officer-bs16/prepare",
    "/jobs/ppsc-intelligence-officer-bs16/mock",
    "/jobs/ppsc-intelligence-officer-bs16/bank",
    "/jobs/ppsc-intelligence-officer-bs16/progress",
  ]) {
    const r = await fetch(`${baseUrl}${subPath}`, {
      headers: { cookie: trialUser.cookie },
      redirect: "manual",
    });
    assert(r.status === 200, `Limited-trial user ${subPath} returned HTTP ${r.status} (location=${r.headers.get("location")})`);
  }

  // Test Prepare session lifecycle + Free Mock creation as limited trial user
  const { data: prepSess, error: prepErr } = await trialUser.sb.rpc("create_prepare_session", {
    p_exam_id: 1,
    p_config: { pool: "mix", count: 5, time_mode: "none", fill_fallback: true },
    p_remember_defaults: false,
  });
  assert(!prepErr && prepSess?.session_id, `Limited-trial create_prepare_session failed: ${prepErr?.message}`);

  const { error: ansErr } = await trialUser.sb.rpc("check_prepare_answer", {
    p_session_id: prepSess.session_id,
    p_seq_no: 1,
    p_selected_option: "A",
    p_time_spent_ms: 1500,
    p_confidence: "sure",
  });
  assert(!ansErr, `Limited-trial check_prepare_answer failed: ${ansErr?.message}`);

  const { error: finErr } = await trialUser.sb.rpc("finish_prepare_session", {
    p_session_id: prepSess.session_id,
  });
  assert(!finErr, `Limited-trial finish_prepare_session failed: ${finErr?.message}`);

  const { data: mockSess, error: mockErr } = await trialUser.sb.rpc("create_mock_session", {
    p_exam_id: 1,
    p_kind: "mini_25",
  });
  assert(!mockErr && mockSess?.session_id, `Limited-trial create_mock_session failed: ${mockErr?.message}`);

  // Also test Admin User-360 SSR for limited trial user
  const u360Res = await fetch(`${baseUrl}/admin/users/${trialUserId}`, {
    headers: { cookie: admin.cookie },
    redirect: "manual",
  });
  assert(u360Res.status === 200, `Admin User-360 failed for limited trial user: HTTP ${u360Res.status}`);
  console.log("3B. Limited-trial user job open (/my-jobs, home, prepare, mock, bank, progress, sessions, User-360) verified");

  // 4. Free-text Agency + Extended Job Config + Subjects + Bulk Import + Notice + Publish
  const { data: newExamId, error: examErr } = await admin.sb.rpc("admin_upsert_exam", {
    p_payload: {
      agency_name: testAgencyName,
      title: "E2E Contract Systems Analyst",
      short_title: "E2E Analyst",
      slug: testSlug,
      roll_prefix: "E2ECSA",
      employment_type: "contract",
      contract_duration: "2 Years",
      bps_scale: "BPS-17",
      apply_url: "https://example.com/e2e-apply-portal",
      access_price_pkr: 0,
      mock_total_questions: 10,
      mock_duration_minutes: 15,
      negative_marking_penalty: 0.25,
      passing_percentage: 50,
      is_published: false,
    },
  });
  assert(!examErr && Number(newExamId) > 0, `admin_upsert_exam failed: ${examErr?.message}`);
  createdExamId = Number(newExamId);

  const { data: subjId, error: subjErr } = await admin.sb.rpc("admin_upsert_subject", {
    p_payload: {
      exam_id: createdExamId,
      name: "Network Architecture",
      slug: "network-architecture",
      syllabus_weight_label: "100%",
      weight_pct: 100,
      mock_allocation: 10,
      display_order: 1,
      is_active: true,
    },
  });
  assert(!subjErr && Number(subjId) > 0, `admin_upsert_subject failed: ${subjErr?.message}`);

  const bulkItems = [
    {
      question: `E2E Test Q1 (${stamp}): Which protocol operates at Transport layer?`,
      option_a: "IP",
      option_b: "TCP",
      option_c: "ARP",
      option_d: "ICMP",
      correct_option: "B",
      explanation_why_md: "TCP operates at Layer 4.",
    },
    {
      question: `E2E Test Q2 (${stamp}): Default HTTPS port is?`,
      option_a: "22",
      option_b: "80",
      option_c: "443",
      option_d: "5432",
      correct_option: "C",
      explanation_why_md: "HTTPS uses port 443.",
    },
  ];

  const { data: imp1, error: imp1Err } = await admin.sb.rpc("staff_bulk_import_mcqs", {
    p_exam_id: createdExamId,
    p_subject_id: Number(subjId),
    p_items: bulkItems,
  });
  assert(!imp1Err && imp1?.inserted_count === 2, `Expected 2 inserted MCQs, got ${JSON.stringify(imp1)} (${imp1Err?.message})`);

  const { data: imp2 } = await admin.sb.rpc("staff_bulk_import_mcqs", {
    p_exam_id: createdExamId,
    p_subject_id: Number(subjId),
    p_items: bulkItems,
  });
  assert(imp2?.inserted_count === 0 && imp2?.skipped_count === 2, `Expected duplicate skip (0 inserted, 2 skipped), got ${JSON.stringify(imp2)}`);

  const { data: annId, error: annErr } = await admin.sb.rpc("staff_upsert_job_announcement", {
    p_payload: {
      exam_id: createdExamId,
      kind: "update",
      title: "E2E Initial Schedule Posted",
      body_md: "Apply directly through portal.",
      official_url: "https://example.com/e2e-apply-portal",
      is_published: true,
    },
  });
  assert(!annErr && Number(annId) > 0, `staff_upsert_job_announcement failed: ${annErr?.message}`);

  // Publish exam
  const { error: pubErr } = await admin.sb.rpc("admin_upsert_exam", {
    p_payload: { id: createdExamId, is_published: true },
  });
  assert(!pubErr, `Publish exam failed: ${pubErr?.message}`);

  // Check Admin Job Studio & Public Job Detail SSR
  const studioRes = await fetch(`${baseUrl}/admin/jobs/${testSlug}?tab=subjects`, {
    headers: { cookie: admin.cookie },
    redirect: "manual",
  });
  assert(studioRes.status === 200, `Expected 200 on /admin/jobs/${testSlug}, got ${studioRes.status}`);
  const studioHtml = await studioRes.text();
  assert(studioHtml.includes("Network Architecture") && studioHtml.includes(testAgencyName), "Admin Job Studio did not render created subject or free-text agency");

  const publicRes = await fetch(`${baseUrl}/jobs/${testSlug}`, { redirect: "manual" });
  assert(publicRes.status === 200, `Expected 200 on public /jobs/${testSlug}, got ${publicRes.status}`);
  const publicHtml = await publicRes.text();
  assert(publicHtml.includes("E2E Contract Systems Analyst"), "Missing job title on public SSR");
  assert(publicHtml.includes("Contract") && publicHtml.includes("2 Years"), "Missing contract duration on public SSR");
  assert(publicHtml.includes("Free Open Access"), "Missing Free Open Access label on public SSR");
  assert(publicHtml.includes("https://example.com/e2e-apply-portal"), "Missing Apply URL on public SSR");
  console.log("4. Free-text agency + contract job + bulk import + notice + public SSR verified");

  // Also test enrolled candidate has_paid_pass=true automatically on 0 PKR job
  const { error: enrollFreeErr } = await cand.sb.rpc("enroll_in_job", {
    p_exam_id: createdExamId,
    p_test_date: null,
    p_target_score: 70,
  });
  assert(!enrollFreeErr, `enroll_in_job failed on 0 PKR job: ${enrollFreeErr?.message}`);
  const { data: candJobs } = await cand.sb.rpc("get_my_jobs");
  const freeJobSummary = (candJobs || []).find((j) => j.exam_id === createdExamId);
  assert(freeJobSummary?.has_paid_pass === true, "Expected 0 PKR job to grant automatic paid-level access");
  console.log("5. 0 PKR Free Open Access automatic entitlement bypass verified");
  console.log("ALL NEW JOBS & USER ACCESS E2E CHECKS PASSED!");
} finally {
  if (createdExamId) {
    await serviceClient.from("profiles").update({ active_exam_id: 1 }).eq("active_exam_id", createdExamId);
    await serviceClient.from("user_exam_enrollments").delete().eq("exam_id", createdExamId);
    await serviceClient.from("job_announcements").delete().eq("exam_id", createdExamId);
    await serviceClient.from("mcqs").delete().eq("exam_id", createdExamId);
    await serviceClient.from("subjects").delete().eq("exam_id", createdExamId);
    await serviceClient.from("exams").delete().eq("id", createdExamId);
  }
  await serviceClient.from("agencies").delete().eq("name", testAgencyName);
  if (createdUserId) {
    await cleanupTestUser(createdUserId);
  }
  if (trialUserId) {
    await cleanupTestUser(trialUserId);
  }
}
