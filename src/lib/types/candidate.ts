export type ThemeAccent = "lapis" | "firoza" | "sabz" | "turmeric";

export interface MyJobSummary {
  exam_id: number;
  slug: string;
  title: string;
  short_title: string;
  bps_scale: string;
  employment_type?: "permanent" | "contract";
  contract_duration?: string;
  apply_url?: string;
  access_price_pkr?: number;
  access_policy?: "approval_required" | "open_free";
  agency_short: string;
  theme_accent: ThemeAccent;
  roll_number: string;
  status: "active" | "archived";
  target_score: number;
  test_date: string | null;
  days_left: number | null;
  total_mcqs: number;
  seen_count: number;
  wrong_pool_count: number;
  due_review_count: number;
  readiness_score: number;
  last_mock_pct: number | null;
  job_streak_days: number;
  last_active_at: string;
  has_paid_pass: boolean;
}

export interface CatalogJobOption {
  id: number;
  slug: string;
  title: string;
  short_title: string;
  bps_scale: string;
  department: string;
  roll_prefix: string;
  total_mcqs: number;
  mock_total_questions: number;
  mock_duration_minutes: number;
  negative_marking_penalty: number;
  official_test_date: string | null;
  employment_type?: "permanent" | "contract";
  contract_duration?: string;
  apply_url?: string;
  access_price_pkr?: number;
  access_policy?: "approval_required" | "open_free";
  agency_short: string;
  agency_name: string;
  theme_accent: ThemeAccent;
  subjects_count: number;
}

export interface JobAccessRequestSummary {
  id: number;
  status: "pending" | "approved" | "rejected" | "cancelled";
  payment_method?: string;
  payment_ref?: string;
  amount_pkr?: number;
  candidate_note?: string;
  admin_note?: string;
  reviewed_at?: string | null;
  created_at: string;
}

export interface CatalogJobStatusItem extends CatalogJobOption {
  has_access: boolean;
  is_enrolled: boolean;
  pending_request: JobAccessRequestSummary | null;
  latest_request: JobAccessRequestSummary | null;
}

export interface JobSubjectProgress {
  subject_id: number;
  slug: string;
  name: string;
  weight_label: string;
  weight_pct: number;
  mock_allocation: number;
  total_mcqs: number;
  seen_count: number;
  unseen_count: number;
  correct1_count: number;
  wrong_pool_count: number;
  mastered_count: number;
  coverage_pct: number;
  mastery_pct: number;
  accuracy_pct: number;
}

interface ActivePrepareSnapshot {
  session_id: string;
  title: string;
  total_questions: number;
  answered_count: number;
  current_seq_no: number;
  started_at: string;
}

export interface JobProgressPayload {
  job: {
    exam_id: number;
    slug: string;
    title: string;
    short_title: string;
    bps_scale: string;
    employment_type?: "permanent" | "contract";
    contract_duration?: string;
    apply_url?: string;
    access_price_pkr?: number;
    access_policy?: "approval_required" | "open_free";
    agency_short: string;
    theme_accent: ThemeAccent;
    roll_number: string;
    total_mcqs: number;
    mock_total_questions: number;
    mock_duration_minutes: number;
    negative_marking_penalty: number;
    passing_percentage: number;
  };
  enrollment: {
    status: "active" | "archived";
    target_score: number;
    daily_goal_mcqs: number;
    test_date: string | null;
    days_left: number | null;
    daily_pace_needed: number | null;
    prepare_defaults: Record<string, unknown>;
    has_paid_pass: boolean;
  };
  readiness: {
    score: number;
    band: string;
    is_unlocked: boolean;
    has_full_mock: boolean;
    formula_breakdown: {
      mastery_weighted_pct: number;
      mock_avg_last3_pct: number | null;
      recent_accuracy_pct: number;
    };
  };
  coverage: {
    total_mcqs: number;
    seen_count: number;
    unseen_count: number;
    correct1_count: number;
    wrong_pool_count: number;
    mastered_count: number;
    bookmarked_count: number;
    due_review_count: number;
    coverage_pct: number;
  };
  accuracy: {
    overall_pct: number;
    last_7d_pct: number;
    recent_200_pct: number;
    answers_total: number;
    answers_correct: number;
  };
  activity: {
    job_streak_days: number;
    study_seconds: number;
    prepare_sessions_completed: number;
    mocks_full_completed: number;
    mocks_mini_completed: number;
    last_mock_pct: number | null;
    best_mock_pct: number | null;
    today_answers: number;
    heatmap_84d: Array<{
      day: string;
      answers_count: number;
      correct_count: number;
      study_seconds: number;
      mocks: number;
    }>;
  };
  subjects: JobSubjectProgress[];
  mock_trend: Array<{
    attempt_id: number;
    session_id: string;
    mode: "mock_full" | "mock_mini";
    title: string;
    final_score: number;
    max_score: number;
    percentage: number;
    correct: number;
    wrong: number;
    skipped: number;
    duration_seconds: number;
    created_at: string;
  }>;
  active_prepare_session: ActivePrepareSnapshot | null;
}

export interface JobAnnouncementItem {
  id: number;
  kind: "test_date" | "syllabus" | "admit_card" | "result" | "update";
  title: string;
  body_md: string;
  official_url: string;
  published_at: string;
}
