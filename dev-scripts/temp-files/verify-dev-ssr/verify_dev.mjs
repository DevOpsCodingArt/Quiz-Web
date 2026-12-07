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

async function getAuthCookieHeader(env, email, password) {
  const jar = new Map();
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const sb = createServerClient(url, key, {
    cookies: {
      getAll() {
        return Array.from(jar.entries()).map(([name, value]) => ({ name, value }));
      },
      setAll(cookies) {
        for (const { name, value } of cookies) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
  });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Auth failed for ${email}: ${error.message}`);
  return Array.from(jar.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

const env = loadEnv();
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const devLogPath = path.resolve(".next/dev/logs/next-development.log");
const startOffset = fs.existsSync(devLogPath) ? fs.statSync(devLogPath).size : 0;

const candCookie = await getAuthCookieHeader(env, "candidate@tayyari.pk", "TayyariUser#2026");
const adminCookie = await getAuthCookieHeader(env, "superadmin@tayyari.pk", "TayyariAdmin#2026");

const checks = [
  { name: "GET / (anon)", path: "/", cookie: "", expect: [200] },
  { name: "GET /login (anon)", path: "/login", cookie: "", expect: [200] },
  { name: "GET /admin (anon)", path: "/admin", cookie: "", expect: [404] },
  { name: "GET /my-jobs (anon)", path: "/my-jobs", cookie: "", expect: [307] },
  { name: "GET /my-jobs (candidate)", path: "/my-jobs", cookie: candCookie, expect: [200], mustContain: "PPSC Intelligence Officer" },
  { name: "GET /jobs/ppsc-intelligence-officer-bs16/home (anon)", path: "/jobs/ppsc-intelligence-officer-bs16/home", cookie: "", expect: [307], mustContain: "/login" },
  { name: "GET /jobs/ppsc-intelligence-officer-bs16/home (candidate)", path: "/jobs/ppsc-intelligence-officer-bs16/home", cookie: candCookie, expect: [200], mustContain: "Prepare Mode" },
  { name: "GET /jobs/psca-pco-2026/home (not enrolled)", path: "/jobs/psca-pco-2026/home", cookie: candCookie, expect: [200, 307], mustContain: "/my-jobs?enroll=psca-pco-2026" },
  { name: "GET /jobs/ppsc-intelligence-officer-bs16/prepare (candidate)", path: "/jobs/ppsc-intelligence-officer-bs16/prepare", cookie: candCookie, expect: [200] },
  { name: "GET /jobs/ppsc-intelligence-officer-bs16/mock (candidate)", path: "/jobs/ppsc-intelligence-officer-bs16/mock", cookie: candCookie, expect: [200] },
  { name: "GET /jobs/ppsc-intelligence-officer-bs16/progress (candidate)", path: "/jobs/ppsc-intelligence-officer-bs16/progress", cookie: candCookie, expect: [200] },
  { name: "GET /jobs/ppsc-intelligence-officer-bs16/bank (candidate)", path: "/jobs/ppsc-intelligence-officer-bs16/bank", cookie: candCookie, expect: [200] },
  { name: "GET /history (candidate)", path: "/history", cookie: candCookie, expect: [200] },
  { name: "GET /profile (candidate)", path: "/profile", cookie: candCookie, expect: [200] },
  { name: "GET /admin (candidate)", path: "/admin", cookie: candCookie, expect: [404] },
  { name: "GET /admin (superadmin)", path: "/admin", cookie: adminCookie, expect: [200] },
  { name: "GET /admin/users (superadmin)", path: "/admin/users", cookie: adminCookie, expect: [200] },
  { name: "GET /admin/jobs (superadmin)", path: "/admin/jobs", cookie: adminCookie, expect: [200] },
  { name: "GET /admin/mcqs (superadmin)", path: "/admin/mcqs", cookie: adminCookie, expect: [200] },
  { name: "GET /admin/audit (superadmin)", path: "/admin/audit", cookie: adminCookie, expect: [200] },
  { name: "GET /dashboard (superadmin)", path: "/dashboard", cookie: adminCookie, expect: [200, 307], mustContain: "/admin" },
];

for (const c of checks) {
  const t0 = performance.now();
  const res = await fetch(`${baseUrl}${c.path}`, {
    headers: c.cookie ? { cookie: c.cookie } : {},
    redirect: "manual",
  });
  const body = await res.text();
  const ms = Math.round(performance.now() - t0);
  console.log(`${c.name}: HTTP ${res.status}, ${ms}ms, bytes=${body.length}`);
  if (!c.expect.includes(res.status)) {
    throw new Error(`Unexpected status for ${c.name}: got ${res.status}`);
  }
  const loc = res.headers.get("location") || "";
  if (c.mustContain && !body.includes(c.mustContain) && !loc.includes(c.mustContain)) {
    throw new Error(`Expected ${c.mustContain} in ${c.name} (location=${loc})`);
  }
}

await new Promise((r) => setTimeout(r, 1500));

const newLogContent = fs.existsSync(devLogPath)
  ? fs.readFileSync(devLogPath, "utf8").slice(startOffset)
  : "";

const forbiddenPatterns = [
  "Date.now()",
  "blocking-prerender",
  "ERR_STREAM_DESTROYED",
  "Cannot call write after a stream was destroyed",
  "uncaughtException",
];
for (const pat of forbiddenPatterns) {
  if (newLogContent.includes(pat)) {
    throw new Error(`Found forbidden error in dev logs: ${pat}\n${newLogContent}`);
  }
}

console.log("NEW_LOG_LINES:", newLogContent.trim().split(/\r?\n/).filter(Boolean).length);
console.log("ALL LIVE NEXT DEV CHECKS PASSED CLEANLY.");
