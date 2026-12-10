import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { validatePassword } from "@/lib/security/passwords";
import type { AdminWhoAmI } from "@/lib/types/admin";

interface CreateUserBody {
  email?: string;
  password?: string;
  username?: string;
  full_name?: string;
  phone?: string;
  city?: string;
  role?: "candidate" | "moderator" | "support" | "superadmin";
  enroll_exam_ids?: number[];
  access_mode?: "no_jobs" | "free_full_access" | "paid_pass";
  access_scope?: "all_access" | "jobs";
  access_exam_ids?: number[];
  valid_days?: number;
  amount_pkr?: number;
  payment_ref?: string;
  reason?: string;
}

const VALID_ROLES = new Set(["candidate", "moderator", "support", "superadmin"]);
const VALID_MODES = new Set(["no_jobs", "free_full_access", "paid_pass"]);

export async function POST(request: Request) {
  try {
    const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase client unavailable." },
      { status: 500 }
    );
  }

  const { data: whoamiRaw, error: whoErr } = await supabase.rpc("admin_whoami");
  const whoami = whoamiRaw as AdminWhoAmI | null;
  if (whoErr || !whoami?.is_superadmin) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.service_role;
  if (!url || !serviceKey) {
    return NextResponse.json(
      { error: "Server provisioning key is not configured." },
      { status: 500 }
    );
  }

  let body: CreateUserBody;
  try {
    body = (await request.json()) as CreateUserBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const username = String(body.username ?? "").trim().toLowerCase();
  const fullName = String(body.full_name ?? "").trim();
  const phone = String(body.phone ?? "").trim();
  const city = String(body.city ?? "Lahore").trim() || "Lahore";
  const role = VALID_ROLES.has(String(body.role))
    ? (body.role as "candidate" | "moderator" | "support" | "superadmin")
    : "candidate";
  const accessMode = VALID_MODES.has(String(body.access_mode))
    ? (body.access_mode as "no_jobs" | "free_full_access" | "paid_pass")
    : "no_jobs";

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json(
      { error: "Valid email address is required." },
      { status: 400 }
    );
  }
  const passwordErr = validatePassword(password);
  if (passwordErr) {
    return NextResponse.json({ error: passwordErr }, { status: 400 });
  }
  if (!/^[a-z0-9_]{3,32}$/.test(username)) {
    return NextResponse.json(
      { error: "Username must be 3–32 lowercase letters, numbers, or underscores." },
      { status: 400 }
    );
  }

  const enrollExamIds = Array.isArray(body.enroll_exam_ids)
    ? body.enroll_exam_ids.filter((n) => Number.isInteger(n) && n > 0)
    : [];
  const accessExamIds = Array.isArray(body.access_exam_ids)
    ? body.access_exam_ids.filter((n) => Number.isInteger(n) && n > 0)
    : enrollExamIds;
  const accessScope = body.access_scope === "all_access" ? "all_access" : "jobs";

  if (
    accessMode !== "no_jobs" &&
    accessScope === "jobs" &&
    accessExamIds.length === 0
  ) {
    return NextResponse.json(
      { error: "Select at least one job track or choose 'No Job Access Yet'." },
      { status: 400 }
    );
  }

  const supabaseAdmin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: created, error: createErr } =
    await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { username, full_name: fullName || username },
    });

  if (createErr || !created.user) {
    return NextResponse.json(
      { error: createErr?.message || "Failed to create Auth user." },
      { status: 400 }
    );
  }

  const newUserId = created.user.id;

  const { data: provisioned, error: provErr } = await supabase.rpc(
    "admin_provision_user_access",
    {
      p_payload: {
        user_id: newUserId,
        username,
        full_name: fullName,
        phone,
        city,
        role,
        enroll_exam_ids: accessMode === "no_jobs" ? [] : enrollExamIds,
        access_mode: accessMode,
        access_scope: accessScope,
        access_exam_ids: accessMode === "no_jobs" ? [] : accessExamIds,
        valid_days: Number(body.valid_days) || 90,
        amount_pkr: accessMode === "paid_pass" ? Math.max(0, Number(body.amount_pkr) || 0) : 0,
        payment_ref: String(body.payment_ref ?? "").trim(),
        reason:
          String(body.reason ?? "").trim() || "Account created by administrator",
      },
    }
  );

  if (provErr) {
    await supabaseAdmin.auth.admin.deleteUser(newUserId);
    return NextResponse.json({ error: provErr.message }, { status: 400 });
  }

    return NextResponse.json({
      ok: true,
      user_id: newUserId,
      email,
      username,
      role,
      access_mode: accessMode,
      provisioned,
    });
  } catch {
    return NextResponse.json(
      { error: "Unexpected error while provisioning user account." },
      { status: 500 }
    );
  }
}
