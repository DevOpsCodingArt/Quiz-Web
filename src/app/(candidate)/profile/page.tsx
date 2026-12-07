import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getCurrentAccount } from "@/lib/auth/session";
import {
  ProfileWorkspace,
  type EntitlementItem,
  type ProfileChangeRequestItem,
  type ProfileData,
} from "@/components/profile/ProfileWorkspace";

function ProfileSkeleton() {
  return (
    <div className="max-w-narrow space-y-6 animate-pulse">
      <div className="h-14 w-72 rounded-sm bg-sheet border border-rule" />
      <div className="h-64 rounded-md bg-sheet border border-rule" />
      <div className="h-52 rounded-md bg-sheet border border-rule" />
    </div>
  );
}

async function ProfileContent() {
  const account = await getCurrentAccount();
  if (!account) redirect("/login?next=/profile");

  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/login");

  const [profRes, entRes, reqRes] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "id, username, email, full_name, phone, city, preferred_theme, show_urdu_default, streak_days, longest_streak_days"
      )
      .eq("id", account.id)
      .maybeSingle(),
    supabase
      .from("entitlements")
      .select("id, plan, status, valid_from, valid_until, exams(title)")
      .eq("user_id", account.id)
      .order("valid_until", { ascending: false }),
    supabase
      .from("profile_change_requests")
      .select(
        "id, requested_full_name, requested_username, requested_email, requested_phone, requested_city, reason, status, admin_note, reviewed_at, created_at"
      )
      .eq("user_id", account.id)
      .order("created_at", { ascending: false })
      .limit(5),
  ]);

  const raw = profRes.data;
  const profile: ProfileData = {
    id: account.id,
    username: raw?.username ?? account.username,
    email: raw?.email ?? account.email,
    full_name: raw?.full_name ?? account.fullName,
    phone: raw?.phone ?? "",
    city: raw?.city ?? "Lahore",
    preferred_theme:
      raw?.preferred_theme === "kaghaz" || raw?.preferred_theme === "lalten"
        ? raw.preferred_theme
        : "system",
    show_urdu_default: Boolean(raw?.show_urdu_default),
    streak_days: raw?.streak_days ?? 0,
    longest_streak_days: raw?.longest_streak_days ?? 0,
  };

  const entitlements: EntitlementItem[] = (entRes.data ?? []).map((e) => {
    const exam = Array.isArray(e.exams) ? e.exams[0] : e.exams;
    return {
      id: e.id,
      plan: e.plan,
      status: e.status,
      valid_from: e.valid_from,
      valid_until: e.valid_until,
      exam_title: exam?.title ?? null,
    };
  });

  const changeRequests = (reqRes.data ?? []) as ProfileChangeRequestItem[];

  return (
    <ProfileWorkspace
      profile={profile}
      entitlements={entitlements}
      changeRequests={changeRequests}
    />
  );
}

export default function CandidateProfilePage() {
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <ProfileContent />
    </Suspense>
  );
}
