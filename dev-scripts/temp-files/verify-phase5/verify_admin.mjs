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

const env = loadEnv();
const baseUrl = process.env.BASE_URL || "http://localhost:3016";

for (let i = 0; i < 25; i++) {
  try {
    await fetch(`${baseUrl}/`, { redirect: "manual" });
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 500));
  }
}

// 1. Anon + Candidate cloaking -> 404
for (const p of ["/admin", "/admin/users", "/admin/audit"]) {
  const r = await fetch(`${baseUrl}${p}`, { redirect: "manual" });
  if (r.status !== 404) throw new Error(`Expected 404 for anon ${p}, got ${r.status}`);
}
const cand = await signIn(env, "candidate@tayyari.pk", "TayyariUser#2026");
for (const p of ["/admin", "/admin/users"]) {
  const r = await fetch(`${baseUrl}${p}`, { headers: { cookie: cand.cookie }, redirect: "manual" });
  if (r.status !== 404) throw new Error(`Expected 404 for candidate ${p}, got ${r.status}`);
}
console.log("1. Anon & Candidate /admin/* cloaking -> HTTP 404 ✓");

// 2. Superadmin simple email+password login -> direct access to ALL 9 Control Room pages
const admin = await signIn(env, "superadmin@tayyari.pk", "TayyariAdmin#2026");
const { data: whoami, error: whoErr } = await admin.sb.rpc("admin_whoami");
if (whoErr || whoami?.is_superadmin !== true || whoami?.requires_mfa !== false) {
  throw new Error(`Unexpected admin_whoami: ${JSON.stringify(whoami)}`);
}
console.log("2. admin_whoami (is_superadmin=true, requires_mfa=false) ✓");

const pages = [
  { path: "/admin", mustContain: "Platform Overview" },
  { path: "/admin/users", mustContain: "Users Directory" },
  { path: `/admin/users/${cand.userId}`, mustContain: "Job Progress Mirror" },
  { path: "/admin/jobs", mustContain: "Jobs &amp; Syllabus Studio" },
  { path: "/admin/jobs/ppsc-intelligence-officer-bs16", mustContain: "Candidate Activation Funnel" },
  { path: "/admin/mcqs", mustContain: "MCQ Bank" },
  { path: "/admin/mcqs/reports", mustContain: "MCQ Reports Triage" },
  { path: "/admin/mcqs/psychometrics", mustContain: "Item Psychometrics" },
  { path: "/admin/audit", mustContain: "Audit Logs &amp; User Interest Telemetry" },
];

for (const pg of pages) {
  const res = await fetch(`${baseUrl}${pg.path}`, {
    headers: { cookie: admin.cookie },
    redirect: "manual",
  });
  const html = await res.text();
  if (res.status !== 200 || !html.includes(pg.mustContain)) {
    throw new Error(`${pg.path}: HTTP ${res.status}, missing "${pg.mustContain}"`);
  }
  console.log(`   GET ${pg.path}: HTTP 200 ✓`);
}

// 3. Fire a real PostgREST log_user_activity('login') call to verify auto IP capture
const { error: logErr } = await cand.sb.rpc("log_user_activity", {
  p_event_type: "login",
  p_exam_id: null,
  p_path: "/login",
  p_metadata: { method: "password", verify_test: true },
});
if (logErr) throw new Error(`log_user_activity failed: ${logErr.message}`);

// 4. Verify User Activity Telemetry & Engagement Summary RPCs
const { data: engData, error: engErr } = await admin.sb.rpc("admin_get_user_engagement_summary", {
  p_limit: 50,
});
if (engErr || !Array.isArray(engData?.candidates) || engData.candidates.length === 0) {
  throw new Error(`admin_get_user_engagement_summary failed: ${engErr?.message}`);
}
const topLead = engData.candidates[0];
console.log(
  `3. admin_get_user_engagement_summary (${engData.candidates.length} candidates, top=${topLead.username} score=${topLead.interest_score} last_ip=${topLead.last_ip}) ✓`
);

const { data: actData, error: actErr } = await admin.sb.rpc("admin_list_user_activity", {
  p_user_id: cand.userId,
  p_event_type: "login",
  p_query: "",
  p_limit: 5,
  p_offset: 0,
});
if (actErr || !Array.isArray(actData?.events) || actData.events.length === 0) {
  throw new Error(`admin_list_user_activity(login) failed: ${actErr?.message}`);
}
const latestIp = actData.events[0]?.ip_address || "";
if (!latestIp) {
  throw new Error("Expected non-empty auto-captured ip_address on latest login event!");
}
console.log(`4. admin_list_user_activity(login): ${actData.total} login events, auto-captured IP=${latestIp} ✓`);

const { data: u360Data, error: u360Err } = await admin.sb.rpc("admin_get_user_360", {
  p_user_id: cand.userId,
});
if (u360Err || !u360Data?.login_stats?.last_ip) {
  throw new Error(`admin_get_user_360 login_stats.last_ip missing: ${u360Err?.message}`);
}
console.log(
  `5. admin_get_user_360 login_stats (7d=${u360Data.login_stats.logins_7d}, last_ip=${u360Data.login_stats.last_ip}, events=${u360Data.recent_user_activity.length}) ✓`
);

console.log("ALL 9 SUPERADMIN CONTROL ROOM PAGES + TELEMETRY VERIFIED LIVE.");
