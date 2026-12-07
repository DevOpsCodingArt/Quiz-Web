import fs from "node:fs";
import path from "node:path";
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

const env = loadEnv();
const baseUrl = process.env.BASE_URL || "http://localhost:3013";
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

const { error: authErr } = await sb.auth.signInWithPassword({
  email: "candidate@tayyari.pk",
  password: "TayyariUser#2026",
});
if (authErr) throw new Error(`Auth failed: ${authErr.message}`);

const candCookie = Array.from(jar.entries())
  .map(([k, v]) => `${k}=${v}`)
  .join("; ");

// 1. Progress Dashboard SSR
const progRes = await fetch(`${baseUrl}/jobs/ppsc-intelligence-officer-bs16/progress`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const progHtml = await progRes.text();
if (
  progRes.status !== 200 ||
  !progHtml.includes("Progress Ledger") ||
  !progHtml.includes("Syllabus Subject Ledger") ||
  !progHtml.includes("12-Week Study Activity")
) {
  throw new Error(`Progress SSR failed: HTTP ${progRes.status}`);
}
console.log("1. GET /jobs/ppsc-intelligence-officer-bs16/progress: HTTP 200 ✓");

// 2. Question Bank SSR + Unseen answer protection
const bankRes = await fetch(`${baseUrl}/jobs/ppsc-intelligence-officer-bs16/bank`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const bankHtml = await bankRes.text();
if (bankRes.status !== 200 || !bankHtml.includes("Question Bank")) {
  throw new Error(`Bank SSR failed: HTTP ${bankRes.status}`);
}
const { data: unseenBank, error: bankErr } = await sb.rpc("search_job_bank_paginated", {
  p_exam_id: 1,
  p_subject_id: null,
  p_state_filter: "unseen",
  p_query: "",
  p_limit: 5,
  p_offset: 0,
});
if (bankErr) throw new Error(`search_job_bank_paginated failed: ${bankErr.message}`);
for (const item of unseenBank.items || []) {
  if (item.correct_option !== null || item.explanation_why_md !== null) {
    throw new Error("SECURITY: unseen bank item leaked correct_option or explanation!");
  }
}
console.log(`2. GET /jobs/ppsc-intelligence-officer-bs16/bank + unseen protection (${(unseenBank.items || []).length} unseen checked) ✓`);

// 3. Cross-Job History SSR
const histRes = await fetch(`${baseUrl}/history`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const histHtml = await histRes.text();
if (histRes.status !== 200 || !histHtml.includes("Session History")) {
  throw new Error(`History SSR failed: HTTP ${histRes.status}`);
}
console.log("3. GET /history: HTTP 200 ✓");

// 4. Candidate Profile SSR + export_my_data RPC
const profRes = await fetch(`${baseUrl}/profile`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const profHtml = await profRes.text();
if (
  profRes.status !== 200 ||
  !profHtml.includes("Candidate Identity") ||
  !profHtml.includes("Download My Data")
) {
  throw new Error(`Profile SSR failed: HTTP ${profRes.status}`);
}
const { data: exported, error: expErr } = await sb.rpc("export_my_data");
if (expErr || !exported?.profile || !Array.isArray(exported.enrollments)) {
  throw new Error(`export_my_data failed: ${expErr?.message}`);
}
console.log("4. GET /profile + export_my_data RPC ✓");
console.log("ALL PHASE 4 LIVE CHECKS PASSED CLEANLY.");
