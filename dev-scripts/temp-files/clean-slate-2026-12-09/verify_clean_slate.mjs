import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const BASE_URL = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3000";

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
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const serviceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.service_role;

if (!url || !anonKey || !serviceKey) {
  throw new Error("Missing Supabase env vars in .env.local");
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function getPage(routePath, cookieHeader = "") {
  const res = await fetch(`${BASE_URL}${routePath}`, {
    headers: cookieHeader ? { cookie: cookieHeader } : {},
    redirect: "manual",
  });
  const html = await res.text();
  return { status: res.status, html, location: res.headers.get("location") };
}

// 1. Public Empty-State SSR Verification
const home = await getPage("/");
assert.equal(home.status, 200, "GET / must return 200");
assert.ok(
  home.html.includes("No Open Job Tracks Published Yet"),
  "GET / must render empty-state copy for jobs rail"
);
assert.ok(
  home.html.includes("Live Exam Sheet Preview"),
  "GET / must render Live Exam Sheet Preview when no sample MCQ exists"
);
assert.ok(
  !home.html.includes("Lord Louis Mountbatten"),
  "GET / must not contain FALLBACK_SAMPLE_MCQ"
);
assert.ok(
  !home.html.includes("ppsc-intelligence-officer-bs16"),
  "GET / must not contain FALLBACK_JOBS slug"
);
console.log("PASS: Public / renders clean empty state without fallback dummy data.");

const jobsPage = await getPage("/jobs");
assert.equal(jobsPage.status, 200, "GET /jobs must return 200");
assert.ok(
  jobsPage.html.includes("No Open Job Tracks Published Yet"),
  "GET /jobs must render JaaliEmptyState when 0 jobs exist"
);
console.log("PASS: Public /jobs renders clean empty state.");

const guidesPage = await getPage("/guides");
assert.equal(guidesPage.status, 200, "GET /guides must return 200");
assert.ok(
  !guidesPage.html.includes("ppsc-intelligence-officer-bs16") &&
    !guidesPage.html.includes("psca-pco-2026"),
  "GET /guides must not reference deleted dummy job slugs"
);

const guideArticle = await getPage("/guides/ppsc-negative-marking-strategy");
assert.equal(guideArticle.status, 200, "GET guide article must return 200");
assert.ok(
  guideArticle.html.includes('href="/jobs"') &&
    !guideArticle.html.includes("ppsc-intelligence-officer-bs16"),
  "Guide article CTA must link cleanly to /jobs"
);
console.log("PASS: Public /guides & article route have zero dead dummy job links.");

// 2. Superadmin SSR Cookie via Active Superadmin Profile
const { data: superadmins, error: saErr } = await admin
  .from("profiles")
  .select("id, email, role, status")
  .eq("role", "superadmin")
  .eq("status", "active");

if (saErr || !superadmins || superadmins.length !== 1) {
  throw new Error(
    `Expected exactly 1 active superadmin, got: ${JSON.stringify(superadmins)} (${saErr?.message ?? "ok"})`
  );
}

const activeSuperadmin = superadmins[0];
assert.ok(
  !activeSuperadmin.email.includes("tayyari") &&
    !activeSuperadmin.email.includes("quiz") &&
    !activeSuperadmin.email.includes("superadmin"),
  `Active superadmin email must not match domain/project/placeholder: ${activeSuperadmin.email}`
);

const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
  type: "magiclink",
  email: activeSuperadmin.email,
});
if (linkErr || !linkData?.properties?.hashed_token) {
  throw new Error(`Failed generating superadmin verify token: ${linkErr?.message}`);
}

const cookieStore = new Map();
const ssrClient = createServerClient(url, anonKey, {
  cookies: {
    getAll() {
      return Array.from(cookieStore.entries()).map(([name, value]) => ({
        name,
        value,
      }));
    },
    setAll(cookiesToSet) {
      for (const { name, value } of cookiesToSet) {
        if (value) cookieStore.set(name, value);
        else cookieStore.delete(name);
      }
    },
  },
});

const { error: otpErr } = await ssrClient.auth.verifyOtp({
  type: "magiclink",
  token_hash: linkData.properties.hashed_token,
});
if (otpErr) {
  throw new Error(`verifyOtp failed: ${otpErr.message}`);
}

const cookieHeader = Array.from(cookieStore.entries())
  .map(([k, v]) => `${k}=${v}`)
  .join("; ");

const adminChecks = [
  {
    route: "/admin",
    mustInclude: "No job tracks created yet",
  },
  {
    route: "/admin/jobs",
    mustInclude: "No job tracks created yet",
  },
  {
    route: "/admin/users",
    mustInclude: activeSuperadmin.email,
  },
  {
    route: "/admin/mcqs",
    mustInclude: "No Job Tracks Created Yet",
  },
  {
    route: "/admin/mcqs/psychometrics",
    mustInclude: "No Psychometric Rows Match",
  },
  {
    route: "/admin/audit",
    mustInclude: "Audit",
  },
  {
    route: "/admin/notifications",
    mustInclude: "Notification",
  },
];

for (const check of adminChecks) {
  const res = await getPage(check.route, cookieHeader);
  assert.equal(
    res.status,
    200,
    `${check.route} expected 200, got ${res.status} (location: ${res.location})`
  );
  assert.ok(
    !res.html.includes("Application error") &&
      !res.html.includes("NEXT_HTTP_ERROR_FALLBACK"),
    `${check.route} rendered Next.js error boundary`
  );
  assert.ok(
    res.html.includes(check.mustInclude),
    `${check.route} missing expected content: ${check.mustInclude}`
  );
  console.log(`PASS: Authenticated SSR ${check.route} -> 200`);
}

// 3. Verify DB Clean State Counts
const zeroTables = [
  "exams",
  "subjects",
  "mcqs",
  "concept_guides",
  "job_announcements",
  "user_exam_enrollments",
  "entitlements",
  "quiz_sessions",
  "quiz_attempts",
  "session_items",
  "user_mcq_progress",
  "user_subject_stats",
  "user_exam_stats",
  "user_daily_activity",
  "mcq_reports",
  "mcq_revisions",
  "user_notifications",
  "broadcast_notices",
  "broadcast_receipts",
  "profile_change_requests",
];

for (const t of zeroTables) {
  const { count, error } = await admin
    .from(t)
    .select("*", { count: "exact", head: true });
  assert.equal(error, null, `Count check error on ${t}: ${error?.message}`);
  assert.equal(count, 0, `Expected public.${t} = 0, got ${count}`);
}

const { count: agenciesCount } = await admin
  .from("agencies")
  .select("*", { count: "exact", head: true });
assert.equal(agenciesCount, 4, `Expected public.agencies = 4, got ${agenciesCount}`);

console.log("ALL CLEAN SLATE CHECKS PASSED.");
