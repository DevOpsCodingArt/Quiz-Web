import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { validatePassword } from "@/lib/security/passwords";
import type { AdminWhoAmI } from "@/lib/types/admin";

interface ResetPasswordBody {
  user_id?: string;
  password?: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  let body: ResetPasswordBody;
  try {
    body = (await request.json()) as ResetPasswordBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const targetUserId = String(body.user_id ?? "").trim();
  const password = String(body.password ?? "");

  if (!UUID_RE.test(targetUserId)) {
    return NextResponse.json({ error: "Invalid target user_id." }, { status: 400 });
  }
  if (targetUserId === whoami.user_id) {
    return NextResponse.json(
      { error: "Use Admin Settings to change your own password." },
      { status: 400 }
    );
  }
  const passwordErr = validatePassword(password);
  if (passwordErr) {
    return NextResponse.json({ error: passwordErr }, { status: 400 });
  }

  const supabaseAdmin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: targetProfile, error: profErr } = await supabaseAdmin
    .from("profiles")
    .select("id, email, username, role")
    .eq("id", targetUserId)
    .maybeSingle();

  if (profErr || !targetProfile) {
    return NextResponse.json({ error: "Target user not found." }, { status: 404 });
  }
  if (targetProfile.role === "superadmin") {
    return NextResponse.json(
      { error: "Cannot reset another superadmin account password here." },
      { status: 403 }
    );
  }

  const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(
    targetUserId,
    { password }
  );
  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 400 });
  }

    // Record password reset in admin_audit_log (non-blocking)
    try {
      await supabase.rpc("admin_log_password_reset", {
        p_target_user_id: targetProfile.id,
      });
    } catch {
      // Audit logging must not mask a completed password reset
    }

    return NextResponse.json({
      ok: true,
      user_id: targetProfile.id,
      email: targetProfile.email,
      username: targetProfile.username,
    });
  } catch {
    return NextResponse.json(
      { error: "Unexpected error while resetting password." },
      { status: 500 }
    );
  }
}
