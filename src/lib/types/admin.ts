import type { AppRole } from "@/lib/auth/session";
import type { JobProgressPayload } from "@/lib/types/candidate";

export interface AdminWhoAmI {
  user_id: string;
  role: AppRole;
  aal: "aal1" | "aal2";
  mfa_verified: boolean;
  requires_mfa: boolean;
  can_view_users: boolean;
  can_edit_content: boolean;
  is_superadmin: boolean;
}

export interface PlatformOverviewPayload {
  kpis: {
    total_candidates: number;
    signups_today: number;
    signups_7d: number;
    signups_30d: number;
    dau_today: number;
    wau_7d: number;
    mau_30d: number;
    online_last_5m: number;
    answers_today: number;
    mocks_today: number;
    active_paid_users: number;
    active_free_grants?: number;
    revenue_total_pkr: number;
    open_mcq_reports: number;
    pending_job_requests?: number;
  };
  jobs: Array<{
    exam_id: number;
    slug: string;
    title: string;
    short_title: string;
    is_published: boolean;
    employment_type?: "permanent" | "contract";
    access_price_pkr?: number;
    access_policy?: "approval_required" | "open_free";
    total_mcqs: number;
    enrolled_active: number;
    active_7d_users: number;
    avg_readiness: number;
    mocks_taken: number;
    open_reports: number;
  }>;
}

export interface AdminUserListRow {
  user_id: string;
  username: string;
  full_name: string;
  email: string;
  phone: string | null;
  city: string;
  role: AppRole;
  status: "active" | "suspended" | "deleted";
  streak_days: number;
  last_active_date: string | null;
  created_at: string;
  top_readiness: number;
  total_answers: number;
  has_paid_plan: boolean;
  jobs: Array<{
    exam_id: number;
    short_title: string;
    status: string;
    readiness_score: number;
    seen_count: number;
    mocks_full: number;
    last_mock_pct: number | null;
  }>;
}

export interface AdminUser360Payload {
  profile: {
    id: string;
    username: string;
    full_name: string;
    email: string;
    phone: string | null;
    city: string;
    role: AppRole;
    status: "active" | "suspended" | "deleted";
    timezone: string;
    preferred_theme: string;
    active_exam_id: number | null;
    streak_days: number;
    longest_streak_days: number;
    last_active_date: string | null;
    created_at: string;
  };
  enrollments: Array<{
    exam_id: number;
    slug: string;
    title: string;
    short_title: string;
    roll_number: string;
    status: string;
    target_score: number;
    test_date: string | null;
    enrolled_at: string;
    last_active_at: string;
    readiness_score: number;
    seen_count: number;
    wrong_pool_count: number;
    mastered_count: number;
    answers_total: number;
    mocks_full: number;
    last_mock_pct: number | null;
  }>;
  entitlements: Array<{
    id: number;
    exam_id: number | null;
    plan: string;
    status: string;
    valid_from: string;
    valid_until: string;
    amount_pkr: number;
    access_kind?: "paid" | "free_grant" | "scholarship";
    provider: string;
    notes: string;
    created_at: string;
  }>;
  reports_filed: Array<{
    report_id: number;
    mcq_id: number;
    exam_id: number;
    reason: string;
    details: string;
    status: string;
    created_at: string;
  }>;
  recent_audit_trail: Array<{
    id: number;
    actor_id: string;
    actor_name: string | null;
    action: string;
    exam_id: number | null;
    reason: string;
    created_at: string;
  }>;
  login_stats?: {
    logins_7d: number;
    logins_30d: number;
    total_events: number;
    last_login_at: string | null;
    last_ip?: string;
  };
  recent_user_activity?: Array<{
    id: number;
    event_type: string;
    exam_id: number | null;
    path: string;
    ip_address?: string;
    metadata: Record<string, unknown>;
    created_at: string;
  }>;
  recent_notifications?: Array<{
    id: number;
    campaign_id: number | null;
    kind: string;
    priority: "normal" | "important" | "urgent";
    title: string;
    body: string;
    action_url: string;
    is_read: boolean;
    is_dismissed: boolean;
    read_at: string | null;
    clicked_at: string | null;
    created_at: string;
  }>;
  profile_change_requests?: Array<{
    id: number;
    requested_full_name: string | null;
    requested_username: string | null;
    requested_email: string | null;
    requested_phone: string | null;
    requested_city: string | null;
    reason: string;
    status: "pending" | "approved" | "rejected";
    admin_note: string;
    reviewed_at: string | null;
    created_at: string;
  }>;
}

export interface AdminUserJobProgressPayload extends JobProgressPayload {
  admin_diagnostics: {
    weakest_mcqs: Array<{
      mcq_id: number;
      subject_name: string;
      question: string;
      state: string;
      times_attempted: number;
      times_wrong: number;
      last_answered_at: string | null;
    }>;
    behavior: {
      avg_answer_time_sec: number;
      guess_tagged_count: number;
      changed_to_wrong: number;
      changed_to_correct: number;
    };
  };
}

export interface StaffAgencyRow {
  id: number;
  slug: string;
  name: string;
  short_name: string;
  theme_accent: string;
  display_order: number;
}

export interface StaffSubjectRow {
  id: number;
  exam_id: number;
  name: string;
  slug: string;
  syllabus_weight_label: string;
  weight_pct: number;
  mock_allocation: number;
  question_count: number;
  display_order: number;
  is_active: boolean;
}

export interface StaffExamRow {
  id: number;
  agency_id: number;
  agency_short: string;
  agency_name: string;
  theme_accent: string;
  slug: string;
  roll_prefix: string;
  title: string;
  short_title: string;
  bps_scale: string;
  department: string;
  category: string;
  description: string;
  syllabus_summary_md: string;
  cutoff_guidance_md: string;
  total_mcqs: number;
  mock_total_questions: number;
  mock_duration_minutes: number;
  marks_per_correct: number;
  negative_marking_penalty: number;
  passing_percentage: number;
  free_daily_mcq_limit: number;
  free_mock_limit: number;
  has_urdu: boolean;
  employment_type?: "permanent" | "contract";
  contract_duration?: string;
  apply_url?: string;
  access_price_pkr?: number;
  access_policy?: "approval_required" | "open_free";
  official_test_date: string | null;
  is_published: boolean;
  display_order: number;
  subjects: StaffSubjectRow[];
  announcements?: StaffAnnouncementRow[];
}

export interface StaffAnnouncementRow {
  id: number;
  exam_id: number;
  kind: "test_date" | "syllabus" | "admit_card" | "result" | "update";
  title: string;
  body_md: string;
  official_url: string;
  is_published: boolean;
  published_at: string;
}

export interface AdminJobAnalyticsPayload {
  funnel: {
    enrolled: number;
    first_answer: number;
    unlocked_20_mcqs: number;
    first_full_mock: number;
    three_full_mocks: number;
  };
  readiness_histogram: {
    band_0_19: number;
    band_20_39: number;
    band_40_59: number;
    band_60_79: number;
    band_80_100: number;
  };
  subjects_cohort: Array<{
    subject_id: number;
    subject_name: string;
    question_count: number;
    avg_accuracy: number;
    avg_mastery: number;
  }>;
  top_candidates: Array<{
    user_id: string;
    username: string;
    full_name: string;
    city: string;
    readiness_score: number;
    mastered_count: number;
    answers_total: number;
    mocks_full_completed: number;
    best_mock_pct: number | null;
  }>;
}

export type ProfileChangeRequestStatus = "pending" | "approved" | "rejected";

export interface AdminProfileChangeRequestRow {
  id: number;
  user_id: string;
  current_username: string;
  current_full_name: string;
  current_email: string;
  current_phone: string;
  current_city: string;
  user_role: string;
  requested_full_name: string | null;
  requested_username: string | null;
  requested_email: string | null;
  requested_phone: string | null;
  requested_city: string | null;
  reason: string;
  status: ProfileChangeRequestStatus;
  admin_note: string;
  reviewed_by: string | null;
  reviewed_by_username: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface AdminProfileChangeRequestsPayload {
  pending_count: number;
  total: number;
  limit: number;
  offset: number;
  requests: AdminProfileChangeRequestRow[];
}

export type JobAccessRequestStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "cancelled";

export interface AdminJobAccessRequestRow {
  id: number;
  user_id: string;
  username: string;
  full_name: string;
  email: string;
  phone: string | null;
  exam_id: number;
  exam_slug: string;
  exam_title: string;
  exam_short_title: string;
  exam_price_pkr: number;
  status: JobAccessRequestStatus;
  payment_method: string;
  payment_ref: string;
  amount_pkr: number;
  candidate_note: string;
  admin_note: string;
  reviewed_at: string | null;
  entitlement_id: number | null;
  created_at: string;
}

export interface AdminJobAccessRequestsPayload {
  pending_count: number;
  total: number;
  items: AdminJobAccessRequestRow[];
}
