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

const DEMO_USERS = [
  {
    email: "ayesha.khan@tayyari.pk",
    password: "DemoUser#2026",
    full_name: "Ayesha Khan",
    username: "ayesha_khan",
    city: "Lahore",
    phone: "0300-4129871",
    status: "active",
    streak_days: 14,
    longest_streak_days: 21,
    enrollments: [{ exam_id: 1, target_score: 85, days_offset: 38 }],
  },
  {
    email: "bilal.ahmed@tayyari.pk",
    password: "DemoUser#2026",
    full_name: "Bilal Ahmed",
    username: "bilal_ahmed",
    city: "Rawalpindi",
    phone: "0321-5581204",
    status: "active",
    streak_days: 8,
    longest_streak_days: 12,
    enrollments: [
      { exam_id: 1, target_score: 80, days_offset: 42 },
      { exam_id: 2, target_score: 75, days_offset: 29 },
    ],
  },
  {
    email: "fatima.zahra@tayyari.pk",
    password: "DemoUser#2026",
    full_name: "Fatima Zahra",
    username: "fatima_zahra",
    city: "Multan",
    phone: "0333-6120987",
    status: "active",
    streak_days: 5,
    longest_streak_days: 9,
    enrollments: [{ exam_id: 2, target_score: 80, days_offset: 25 }],
  },
  {
    email: "usman.tariq@tayyari.pk",
    password: "DemoUser#2026",
    full_name: "Usman Tariq",
    username: "usman_tariq",
    city: "Faisalabad",
    phone: "0345-7891122",
    status: "active",
    streak_days: 3,
    longest_streak_days: 6,
    enrollments: [{ exam_id: 1, target_score: 75, days_offset: 50 }],
  },
  {
    email: "hamza.ali@tayyari.pk",
    password: "DemoUser#2026",
    full_name: "Hamza Ali",
    username: "hamza_ali",
    city: "Islamabad",
    phone: "0312-9012345",
    status: "suspended",
    streak_days: 0,
    longest_streak_days: 4,
    enrollments: [{ exam_id: 1, target_score: 70, days_offset: 60 }],
  },
];

const { data: listed, error: listErr } = await sb.auth.admin.listUsers({
  page: 1,
  perPage: 200,
});
if (listErr) throw listErr;

for (const u of DEMO_USERS) {
  const existing = listed.users.find(
    (x) => x.email?.toLowerCase() === u.email.toLowerCase()
  );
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
    console.log(`Created ${u.email} (${userId})`);
  } else {
    console.log(`Exists  ${u.email} (${userId})`);
  }

  for (const enr of u.enrollments) {
    const testDate = new Date(Date.now() + enr.days_offset * 86400000)
      .toISOString()
      .slice(0, 10);
    await sb.from("user_exam_enrollments").upsert(
      {
        user_id: userId,
        exam_id: enr.exam_id,
        target_score: enr.target_score,
        test_date: testDate,
        daily_goal_mcqs: 30,
        status: "active",
      },
      { onConflict: "user_id,exam_id" }
    );
  }

  const { error: profErr } = await sb
    .from("profiles")
    .update({
      full_name: u.full_name,
      username: u.username,
      city: u.city,
      phone: u.phone,
      role: "candidate",
      status: u.status,
      streak_days: u.streak_days,
      longest_streak_days: u.longest_streak_days,
      active_exam_id: u.enrollments[0].exam_id,
      last_active_date: new Date().toISOString().slice(0, 10),
    })
    .eq("id", userId);
  if (profErr) throw profErr;
}

// Also give primary candidate@tayyari.pk a realistic test date & streak
const candUser = listed.users.find(
  (x) => x.email?.toLowerCase() === "candidate@tayyari.pk"
);
if (candUser) {
  const testDate = new Date(Date.now() + 34 * 86400000)
    .toISOString()
    .slice(0, 10);
  await sb
    .from("user_exam_enrollments")
    .update({ test_date: testDate, target_score: 85, daily_goal_mcqs: 30 })
    .eq("user_id", candUser.id)
    .eq("exam_id", 1);

  await sb
    .from("profiles")
    .update({
      city: "Lahore",
      phone: "0301-8845120",
      streak_days: 7,
      longest_streak_days: 11,
      last_active_date: new Date().toISOString().slice(0, 10),
    })
    .eq("id", candUser.id);
}

console.log("Demo users provisioned cleanly.");
