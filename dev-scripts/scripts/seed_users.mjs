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

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.service_role;
if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or service_role in .env.local");
  process.exit(1);
}

const sb = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const USERS = [
  {
    email: process.env.SEED_SUPERADMIN_EMAIL || "superadmin@tayyari.pk",
    password: process.env.SEED_SUPERADMIN_PASSWORD || "TayyariAdmin#2026",
    full_name: "Founder Superadmin",
    username: "superadmin",
    role: "superadmin",
  },
  {
    email: process.env.SEED_CANDIDATE_EMAIL || "candidate@tayyari.pk",
    password: process.env.SEED_CANDIDATE_PASSWORD || "TayyariUser#2026",
    full_name: "Ahmed Candidate",
    username: "ahmed_candidate",
    role: "candidate",
  },
];

// Verify schema exists first
const { error: schemaErr } = await sb.from("exams").select("id").limit(1);
if (schemaErr) {
  console.error("Schema is not pushed yet:", schemaErr.message);
  process.exit(1);
}

const { data: listed, error: listErr } = await sb.auth.admin.listUsers({ page: 1, perPage: 200 });
if (listErr) throw listErr;

for (const u of USERS) {
  const existing = listed.users.find((x) => x.email?.toLowerCase() === u.email.toLowerCase());
  let userId = existing?.id;

  if (!userId) {
    const { data: created, error: createErr } = await sb.auth.admin.createUser({
      email: u.email,
      password: u.password,
      email_confirm: true,
      user_metadata: { full_name: u.full_name, username: u.username },
    });
    if (createErr) throw createErr;
    userId = created.user.id;
    console.log(`Created auth user: ${u.email} (${userId})`);
  } else {
    const { error: updErr } = await sb.auth.admin.updateUserById(userId, {
      password: u.password,
      email_confirm: true,
    });
    if (updErr) throw updErr;
    console.log(`Updated existing auth user: ${u.email} (${userId})`);
  }

  const { error: profErr } = await sb
    .from("profiles")
    .update({ role: u.role, full_name: u.full_name, username: u.username, status: "active" })
    .eq("id", userId);
  if (profErr) throw profErr;

  if (u.role === "candidate") {
    const { data: exam } = await sb
      .from("exams")
      .select("id")
      .eq("slug", "ppsc-intelligence-officer-bs16")
      .maybeSingle();

    if (exam) {
      const { error: enrErr } = await sb
        .from("user_exam_enrollments")
        .upsert(
          { user_id: userId, exam_id: exam.id, target_score: 85, status: "active" },
          { onConflict: "user_id,exam_id" }
        );
      if (enrErr) throw enrErr;

      await sb.from("profiles").update({ active_exam_id: exam.id }).eq("id", userId);
      console.log(`Enrolled candidate in PPSC Intelligence Officer (exam_id=${exam.id}).`);
    }
  }
}

console.log("Seeded users successfully.");
