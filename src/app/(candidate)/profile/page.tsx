import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getCurrentAccount } from "@/lib/auth/session";
import { getMyJobsList } from "@/lib/data/candidate";
import {
  ProfileWorkspace,
  type EntitlementItem,
  type ProfileData,
} from "@/components/profile/ProfileWorkspace";
import {
  DEFAULT_NOTIFICATION_PREFS,
  type NotificationPrefs,
} from "@/lib/types/notifications";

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

  const [profRes, entRes, myJobs] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "id, username, email, full_name, phone, city, preferred_theme, show_urdu_default, notification_prefs, streak_days, longest_streak_days, deletion_requested_at"
      )
      .eq("id", account.id)
      .maybeSingle(),
    supabase
      .from("entitlements")
      .select("id, plan, status, valid_from, valid_until, exams(title)")
      .eq("user_id", account.id)
      .order("valid_until", { ascending: false }),
    getMyJobsList(),
  ]);

  const raw = profRes.data;
  const rawPrefs = (raw?.notification_prefs ?? {}) as Partial<NotificationPrefs>;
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
    notification_prefs: {
      announcements: rawPrefs.announcements ?? DEFAULT_NOTIFICATION_PREFS.announcements,
      product_updates: rawPrefs.product_updates ?? DEFAULT_NOTIFICATION_PREFS.product_updates,
      exam_alerts: rawPrefs.exam_alerts ?? DEFAULT_NOTIFICATION_PREFS.exam_alerts,
      due_reviews: rawPrefs.due_reviews ?? DEFAULT_NOTIFICATION_PREFS.due_reviews,
    },
    streak_days: raw?.streak_days ?? 0,
    longest_streak_days: raw?.longest_streak_days ?? 0,
    deletion_requested_at: raw?.deletion_requested_at ?? null,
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

  return (
    <ProfileWorkspace
      profile={profile}
      entitlements={entitlements}
      enrolledJobs={myJobs}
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
