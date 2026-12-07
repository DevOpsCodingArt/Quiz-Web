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
const baseUrl = process.env.BASE_URL || "http://localhost:3011";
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

// 1. Check Prepare Exam Slip page
const slipRes = await fetch(`${baseUrl}/jobs/ppsc-intelligence-officer-bs16/prepare`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const slipHtml = await slipRes.text();
if (slipRes.status !== 200 || !slipHtml.includes("Configure Prepare Paper")) {
  throw new Error(`Prepare slip failed: HTTP ${slipRes.status}`);
}
console.log("1. GET /jobs/ppsc-intelligence-officer-bs16/prepare: HTTP 200 ✓");

// 2. Create a 3-question Prepare session and verify ZERO answer keys leak
const { data: created, error: createErr } = await sb.rpc("create_prepare_session", {
  p_exam_id: 1,
  p_config: { pool: "mix", count: 3, time_mode: "exam", pause_on_reveal: true },
  p_remember_defaults: false,
});
if (createErr || !created?.session_id) {
  throw new Error(`create_prepare_session failed: ${createErr?.message}`);
}
const leaked = JSON.stringify(created.questions).includes("correct_option");
if (leaked) throw new Error("SECURITY: correct_option leaked in create_prepare_session!");
console.log(`2. create_prepare_session (${created.session_id}, ${created.total_questions}Q, zero key leak) ✓`);

// 3. Check anon guard on /prepare/session/[id]
const anonRes = await fetch(`${baseUrl}/prepare/session/${created.session_id}`, {
  redirect: "manual",
});
if (anonRes.status !== 307 || !(anonRes.headers.get("location") || "").includes("/login")) {
  throw new Error(`Expected 307 to /login for anon session hit, got ${anonRes.status}`);
}
console.log("3. GET /prepare/session/[id] (anon): HTTP 307 -> /login ✓");

// 4. Check authenticated runner SSR
const runnerRes = await fetch(`${baseUrl}/prepare/session/${created.session_id}`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const runnerHtml = await runnerRes.text();
const q1Snippet = created.questions[0].question.slice(0, 25);
if (runnerRes.status !== 200 || !runnerHtml.includes(q1Snippet)) {
  throw new Error(`Runner SSR failed: HTTP ${runnerRes.status}, bytes=${runnerHtml.length}`);
}
console.log("4. GET /prepare/session/[id] (candidate): HTTP 200 ✓");

// 5. Answer Q1 & Q2 via check_prepare_answer
for (const seq of [1, 2]) {
  const q = created.questions[seq - 1];
  const { data: ans, error: ansErr } = await sb.rpc("check_prepare_answer", {
    p_session_id: created.session_id,
    p_seq_no: seq,
    p_selected_option: q.options[0].key,
    p_time_spent_ms: 4200,
    p_confidence: "sure",
  });
  if (ansErr || !ans?.revealed || !ans?.correct_option) {
    throw new Error(`check_prepare_answer Q${seq} failed: ${ansErr?.message}`);
  }
}
console.log("5. check_prepare_answer Q1 & Q2 instant reveal ✓");

// 6. Reload runner mid-session (resume test)
const resumeRes = await fetch(`${baseUrl}/prepare/session/${created.session_id}`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
if (resumeRes.status !== 200) {
  throw new Error(`Resume runner failed: HTTP ${resumeRes.status}`);
}
console.log("6. Mid-session reload resume: HTTP 200 ✓");

// 7. Finish session & render Summary page
const { data: finished, error: finErr } = await sb.rpc("finish_prepare_session", {
  p_session_id: created.session_id,
});
if (finErr || finished?.attempted !== 2) {
  throw new Error(`finish_prepare_session failed: ${finErr?.message}`);
}

const sumRes = await fetch(`${baseUrl}/prepare/session/${created.session_id}/summary`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const sumHtml = await sumRes.text();
if (sumRes.status !== 200 || !sumHtml.includes("Prepare Paper Complete")) {
  throw new Error(`Summary SSR failed: HTTP ${sumRes.status}`);
}
console.log("7. GET /prepare/session/[id]/summary: HTTP 200 ✓");
console.log("ALL PHASE 2 LIVE CHECKS PASSED CLEANLY.");
