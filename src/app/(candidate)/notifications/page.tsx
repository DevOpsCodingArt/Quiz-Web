import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentAccount } from "@/lib/auth/session";
import { getMyNotificationsServer } from "@/lib/data/notifications";
import { CandidateNotificationsInbox } from "@/components/notifications/CandidateNotificationsInbox";

function NotificationsSkeleton() {
  return (
    <div className="max-w-narrow space-y-5 animate-pulse">
      <div className="h-14 w-72 rounded-sm bg-sheet border border-rule" />
      <div className="h-28 rounded-md bg-sheet border border-rule" />
      <div className="h-28 rounded-md bg-sheet border border-rule" />
    </div>
  );
}

async function CandidateNotificationsContent() {
  const account = await getCurrentAccount();
  if (!account) redirect("/login?next=/notifications");

  const initialPayload = await getMyNotificationsServer(20, 0, "all");
  return <CandidateNotificationsInbox initialPayload={initialPayload} />;
}

export default function CandidateNotificationsPage() {
  return (
    <Suspense fallback={<NotificationsSkeleton />}>
      <CandidateNotificationsContent />
    </Suspense>
  );
}
