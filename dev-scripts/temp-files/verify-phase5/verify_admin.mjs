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
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Auth failed for ${email}: ${error.message}`);
  const cookie = Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
  return { sb, cookie };
}

const env = loadEnv();
const baseUrl = process.env.BASE_URL || "http://localhost:3014";

// 1. Anon cloaking -> 404
for (const p of ["/admin", "/admin/mfa", "/admin/users", "/admin/mcqs/reports"]) {
  const r = await fetch(`${baseUrl}${p}`, { redirect: "manual" });
  if (r.status !== 404) throw new Error(`Expected 404 for anon ${p}, got ${r.status}`);
}
console.log("1. Anon /admin/* cloaking (4/4 -> HTTP 404) ✓");

// 2. Candidate cloaking -> 404
const cand = await signIn(env, "candidate@tayyari.pk", "TayyariUser#2026");
for (const p of ["/admin", "/admin/mfa", "/admin/users"]) {
  const r = await fetch(`${baseUrl}${p}`, { headers: { cookie: cand.cookie }, redirect: "manual" });
  if (r.status !== 404) throw new Error(`Expected 404 for candidate ${p}, got ${r.status}`);
}
console.log("2. Candidate /admin/* cloaking (3/3 -> HTTP 404) ✓");

// 3. Superadmin aal1 -> admin_whoami + DB aal2 enforcement + /admin/mfa 200 + redirect gate
const admin = await signIn(env, "superadmin@tayyari.pk", "TayyariAdmin#2026");
const { data: whoami, error: whoErr } = await admin.sb.rpc("admin_whoami");
if (whoErr || whoami?.role !== "superadmin" || whoami?.requires_mfa !== true) {
  throw new Error(`Unexpected admin_whoami: ${JSON.stringify(whoami)} err=${whoErr?.message}`);
}
console.log(`3. admin_whoami (role=${whoami.role}, aal=${whoami.aal}, requires_mfa=${whoami.requires_mfa}) ✓`);

const { error: dbGateErr } = await admin.sb.rpc("admin_get_platform_overview");
if (!dbGateErr || !dbGateErr.message.includes("aal2")) {
  throw new Error(`Expected Postgres aal2 rejection at aal1, got: ${dbGateErr?.message}`);
}
console.log("4. DB aal2 enforcement on admin_get_platform_overview at aal1 ✓");

const mfaRes = await fetch(`${baseUrl}/admin/mfa`, {
  headers: { cookie: admin.cookie },
  redirect: "manual",
});
const mfaHtml = await mfaRes.text();
if (
  mfaRes.status !== 200 ||
  !mfaHtml.includes("STAFF VIEW") ||
  !mfaHtml.includes("Control Room Security Gate")
) {
  throw new Error(`GET /admin/mfa failed: HTTP ${mfaRes.status}`);
}
console.log("5. GET /admin/mfa (superadmin aal1): HTTP 200 ✓");

for (const p of ["/admin", "/admin/users", "/admin/jobs", "/admin/mcqs", "/admin/mcqs/reports", "/admin/mcqs/psychometrics", "/admin/audit"]) {
  const r = await fetch(`${baseUrl}${p}`, {
    headers: { cookie: admin.cookie },
    redirect: "manual",
  });
  const body = await r.text();
  const loc = r.headers.get("location") || "";
  if (!loc.includes("/admin/mfa") && !body.includes("/admin/mfa")) {
    throw new Error(`Expected ${p} at aal1 to redirect to /admin/mfa, status=${r.status}, loc=${loc}`);
  }
}
console.log("6. All 7 /admin/* routes cleanly enforce /admin/mfa step-up at aal1 ✓");
console.log("ALL PHASE 5 LIVE SECURITY & ROUTE CHECKS PASSED CLEANLY.");
