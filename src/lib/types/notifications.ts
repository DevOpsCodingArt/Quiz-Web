import type { AppRole } from "@/lib/auth/session";

export type NotificationKind =
  | "key_regraded"
  | "report_resolved"
  | "due_review"
  | "announcement"
  | "entitlement"
  | "system"
  | "personal"
  | "product_update"
  | "exam_alert"
  | "maintenance";

export type AdminCreatableKind =
  | "personal"
  | "product_update"
  | "exam_alert"
  | "announcement"
  | "maintenance"
  | "system";

export type NotificationPriority = "normal" | "important" | "urgent";

export type NotificationAudienceType =
  | "single"
  | "selected_users"
  | "all"
  | "exam"
  | "paid"
  | "free"
  | "inactive_7d"
  | "role";

export type NotificationSource = "direct" | "broadcast";

export type NotificationFilterTab =
  | "all"
  | "unread"
  | "updates"
  | "exams"
  | "personal";

export type JobAnnouncementKind =
  | "update"
  | "test_date"
  | "syllabus"
  | "admit_card"
  | "result";

export interface NotificationItem {
  uid: string;
  source: NotificationSource;
  raw_id: number;
  exam_id: number | null;
  exam_short_title: string | null;
  exam_slug: string | null;
  kind: NotificationKind;
  priority: NotificationPriority;
  title: string;
  body: string;
  action_url: string;
  action_label: string;
  is_pinned_banner: boolean;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface MyNotificationsPayload {
  unread_count: number;
  total: number;
  has_more: boolean;
  pinned_banners: NotificationItem[];
  items: NotificationItem[];
}

export interface NotificationPrefs {
  announcements: boolean;
  product_updates: boolean;
  exam_alerts: boolean;
  due_reviews: boolean;
}

export interface RecipientOption {
  id: string;
  username: string;
  full_name: string;
  email: string;
  city: string;
  role: AppRole;
  status: string;
}

export interface AudiencePreview {
  estimated_count: number;
  sample_recipients: Array<{
    id: string;
    username: string;
    full_name: string;
    email: string;
    role: AppRole;
  }>;
}

export interface AdminCampaignRow {
  id: number;
  delivery_mode: "direct" | "broadcast";
  audience_type: NotificationAudienceType;
  target_exam_id: number | null;
  exam_short_title: string | null;
  target_role: AppRole | null;
  kind: NotificationKind;
  priority: NotificationPriority;
  title: string;
  body: string;
  action_url: string;
  action_label: string;
  is_pinned_banner: boolean;
  show_to_new_signups: boolean;
  job_announcement_id: number | null;
  estimated_recipients: number;
  effective_status: "sent" | "scheduled" | "paused" | "archived" | "expired";
  status: "sent" | "paused" | "archived";
  starts_at: string;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  sender_username: string | null;
  target_users: Array<{
    id: string;
    username: string;
    full_name: string;
  }>;
  sent_count: number;
  read_count: number;
  clicked_count: number;
  dismissed_count: number;
}

export interface AdminCampaignsKpis {
  total_campaigns: number;
  broadcast_campaigns: number;
  direct_messages: number;
  active_pinned: number;
}

export interface AdminCampaignsPayload {
  kpis: AdminCampaignsKpis;
  total: number;
  limit: number;
  offset: number;
  campaigns: AdminCampaignRow[];
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  announcements: true,
  product_updates: true,
  exam_alerts: true,
  due_reviews: true,
};

export const NOTIFICATION_KIND_LABEL: Record<NotificationKind, string> = {
  personal: "Personal",
  product_update: "Product Update",
  exam_alert: "Exam Alert",
  announcement: "Announcement",
  maintenance: "Maintenance",
  system: "System",
  key_regraded: "Key Re-graded",
  report_resolved: "Report Fixed",
  due_review: "Due Review",
  entitlement: "Pass Active",
};

export const AUDIENCE_LABEL: Record<NotificationAudienceType, string> = {
  single: "Single Person",
  selected_users: "Selected Users",
  all: "All Users",
  exam: "Specific Job",
  paid: "Paid Pass Holders",
  free: "Free Tier Users",
  inactive_7d: "Inactive (7d+)",
  role: "By Role",
};

export function priorityBadgeClass(priority: NotificationPriority): string {
  if (priority === "urgent") {
    return "border-sindoor-border bg-sindoor-tint text-sindoor";
  }
  if (priority === "important") {
    return "border-turmeric-border bg-turmeric-tint text-turmeric-ink";
  }
  return "border-rule bg-sunk text-ink-soft";
}

export function priorityLeftBorderClass(priority: NotificationPriority): string {
  if (priority === "urgent") return "border-l-4 border-l-sindoor";
  if (priority === "important") return "border-l-4 border-l-turmeric";
  return "border-l-4 border-l-lapis";
}

export function formatNotifTimePkt(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-PK", {
      timeZone: "Asia/Karachi",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

export function isExternalHttpUrl(url: string): boolean {
  return url.startsWith("https://");
}
