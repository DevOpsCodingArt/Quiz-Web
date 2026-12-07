import { Suspense } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getStaffCatalog, requireAdminAccess } from "@/lib/data/admin";
import { getAdminNotificationCampaignsServer } from "@/lib/data/notifications";
import type {
  NotificationAudienceType,
  RecipientOption,
} from "@/lib/types/notifications";
import { AdminNotificationsWorkspace } from "@/components/admin/notifications/AdminNotificationsWorkspace";

interface AdminNotificationsPageProps {
  searchParams: Promise<{
    audience?: string;
    exam?: string;
    to?: string;
  }>;
}

const VALID_AUDIENCES = new Set<NotificationAudienceType>([
  "single",
  "selected_users",
  "all",
  "exam",
  "paid",
  "free",
  "inactive_7d",
  "role",
]);

async function AdminNotificationsContent({
  searchParams,
}: AdminNotificationsPageProps) {
  await requireAdminAccess({
    requireSuperadmin: true,
    nextPath: "/admin/notifications",
  });

  const sp = await searchParams;
  const [catalog, campaignsPayload] = await Promise.all([
    getStaffCatalog(),
    getAdminNotificationCampaignsServer(30, 0),
  ]);

  let initialRecipient: RecipientOption | null = null;
  if (sp.to && /^[0-9a-f-]{36}$/i.test(sp.to)) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { data: u360 } = await supabase
        .from("profiles")
        .select("id, username, full_name, email, city, role, status")
        .eq("id", sp.to)
        .maybeSingle();
      if (u360) {
        initialRecipient = u360 as RecipientOption;
      }
    }
  }

  const parsedExam = sp.exam ? Number(sp.exam) : null;
  const initialAudience: NotificationAudienceType = initialRecipient
    ? "single"
    : sp.audience && VALID_AUDIENCES.has(sp.audience as NotificationAudienceType)
      ? (sp.audience as NotificationAudienceType)
      : parsedExam
        ? "exam"
        : "all";

  return (
    <AdminNotificationsWorkspace
      exams={catalog.exams}
      initialPayload={campaignsPayload}
      initialAudience={initialAudience}
      initialExamId={Number.isFinite(parsedExam) ? parsedExam : null}
      initialRecipient={initialRecipient}
    />
  );
}

export default function AdminNotificationsPage({
  searchParams,
}: AdminNotificationsPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 animate-pulse">
          <div className="h-14 rounded-md bg-sheet border border-rule" />
          <div className="h-96 rounded-md bg-sheet border border-rule" />
        </div>
      }
    >
      <AdminNotificationsContent searchParams={searchParams} />
    </Suspense>
  );
}
