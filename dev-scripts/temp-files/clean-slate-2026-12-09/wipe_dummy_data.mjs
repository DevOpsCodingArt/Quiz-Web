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

const { data: superadmins, error: saErr } = await supabase
  .from("profiles")
  .select("id, email, role, status")
  .eq("role", "superadmin")
  .eq("status", "active");

if (saErr || !superadmins || superadmins.length === 0) {
  console.error("Refusing to wipe: no active superadmin profile found:", saErr, superadmins);
  process.exit(1);
}

const keepIds = new Set(superadmins.map((s) => s.id));

async function wipePublicTable(table, notNullCol) {
  const { error } = await supabase.from(table).delete().not(notNullCol, "is", null);
  if (error) {
    throw new Error(`Failed wiping public.${table}: ${error.message}`);
  }
  console.log(`Cleared public.${table}`);
}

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

for (const id of keepIds) {
  const { error: resetErr } = await supabase
    .from("profiles")
    .update({
      active_exam_id: null,
      streak_days: 0,
      longest_streak_days: 0,
      last_active_date: null,
    })
    .eq("id", id);
  if (resetErr) {
    throw new Error(`Failed resetting superadmin profile ${id}: ${resetErr.message}`);
  }
}
console.log("Reset active superadmin profile stats & active_exam_id.");

await wipePublicTable("mcqs", "id");
await wipePublicTable("subjects", "id");
await wipePublicTable("exams", "id");

const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({
  page: 1,
  perPage: 1000,
});
if (listErr) {
  throw new Error(`Failed listing auth users: ${listErr.message}`);
}
for (const u of listData.users) {
  if (keepIds.has(u.id)) continue;
  const { error: delErr } = await supabase.auth.admin.deleteUser(u.id);
  if (delErr) {
    console.warn(`Skipped deleting auth user ${u.id}: ${delErr.message}`);
  } else {
    console.log(`Deleted auth user: ${u.id}`);
  }
}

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
