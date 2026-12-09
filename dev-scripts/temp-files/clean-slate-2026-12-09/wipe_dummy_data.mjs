import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const SUPERADMIN_ID = "ececd0c9-10c4-4770-9a1c-2aa5ba626141";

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

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.service_role;

if (!supabaseUrl || !serviceRoleKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or service_role in .env.local");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// Verify superadmin exists first
const { data: saCheck, error: saErr } = await supabase.auth.admin.getUserById(SUPERADMIN_ID);
if (saErr || saCheck?.user?.email !== "superadmin@tayyari.pk") {
  console.error("Refusing to wipe: superadmin@tayyari.pk check failed:", saErr, saCheck);
  process.exit(1);
}

async function wipePublicTable(table, notNullCol) {
  const { error } = await supabase.from(table).delete().not(notNullCol, "is", null);
  if (error) {
    throw new Error(`Failed wiping public.${table}: ${error.message}`);
  }
  console.log(`Cleared public.${table}`);
}

// 1. Wipe child/dependent public tables in FK-safe order
await wipePublicTable("broadcast_receipts", "broadcast_id");
await wipePublicTable("broadcast_notices", "id");
await wipePublicTable("user_notifications", "id");
await wipePublicTable("profile_change_requests", "id");

await wipePublicTable("mcq_reports", "id");
await wipePublicTable("mcq_revisions", "id");
await wipePublicTable("session_items", "session_id");
await wipePublicTable("quiz_attempts", "id");
await wipePublicTable("quiz_sessions", "id");
await wipePublicTable("user_mcq_progress", "user_id");
await wipePublicTable("user_subject_stats", "user_id");
await wipePublicTable("user_exam_stats", "user_id");
await wipePublicTable("user_daily_activity", "user_id");

await wipePublicTable("entitlements", "id");
await wipePublicTable("user_exam_enrollments", "user_id");
await wipePublicTable("job_announcements", "id");
await wipePublicTable("concept_guides", "id");

// 2. Clear active_exam_id & streak counters on superadmin profile before deleting exams
const { error: resetErr } = await supabase
  .from("profiles")
  .update({
    active_exam_id: null,
    streak_days: 0,
    longest_streak_days: 0,
    last_active_date: null,
  })
  .eq("id", SUPERADMIN_ID);
if (resetErr) {
  throw new Error(`Failed resetting superadmin profile: ${resetErr.message}`);
}
console.log("Reset superadmin profile stats & active_exam_id.");

// 3. Wipe exams catalog (keep public.agencies intact!)
await wipePublicTable("mcqs", "id");
await wipePublicTable("subjects", "id");
await wipePublicTable("exams", "id");

// 4. Delete all non-superadmin users via Auth Admin API
const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({
  page: 1,
  perPage: 1000,
});
if (listErr) {
  throw new Error(`Failed listing auth users: ${listErr.message}`);
}
for (const u of listData.users) {
  if (u.id === SUPERADMIN_ID) continue;
  const { error: delErr } = await supabase.auth.admin.deleteUser(u.id);
  if (delErr) {
    throw new Error(`Failed deleting auth user ${u.email} (${u.id}): ${delErr.message}`);
  }
  console.log(`Deleted auth user: ${u.email} (${u.id})`);
}

// Sweep any non-cascade leftover profiles
const { error: profErr } = await supabase.from("profiles").delete().neq("id", SUPERADMIN_ID);
if (profErr) {
  throw new Error(`Failed sweeping leftover profiles: ${profErr.message}`);
}

// 5. Verify final counts across all public tables
const publicTables = [
  "agencies",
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
  "profiles",
];

const summary = [];
for (const t of publicTables) {
  const { count, error } = await supabase
    .from(t)
    .select("*", { count: "exact", head: true });
  summary.push({ table: `public.${t}`, rows: error ? `ERR:${error.message}` : count });
}
const { data: remainingAuth } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
summary.unshift({ table: "auth.users", rows: remainingAuth?.users?.length ?? -1 });
console.table(summary);
console.log(
  "Remaining auth users:",
  (remainingAuth?.users ?? []).map((u) => ({ id: u.id, email: u.email }))
);
