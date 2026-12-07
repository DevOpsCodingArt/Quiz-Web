import type { ThemeAccent } from "@/lib/types/candidate";

export type PoolMode = "mix" | "unseen" | "wrong" | "revision";
export type TimeMode = "none" | "relaxed" | "exam" | "speed" | "custom";
export type AnswerConfidence = "sure" | "guess";
export type ReviewFilter = "all" | "wrong" | "skipped" | "correct" | "marked";
export type ReportReason =
  | "wrong_answer"
  | "typo"
  | "unclear"
  | "no_explanation"
  | "duplicate"
  | "other";

export interface PreparePoolCounts {
  total: number;
  unseen: number;
  wrong: number;
  due_today: number;
  correct1: number;
  mastered: number;
  bookmarked: number;
  mix_available: number;
}

export interface SessionOption {
  label: string; // 'A' | 'B' | 'C' | 'D' | 'E' (display order)
  key: string; // original canonical option key ('A'..'E')
  text: string;
}

export interface PrepareReveal {
  is_correct: boolean;
  correct_option: string;
  correct_answer: string;
  explanation_why_md: string;
  explanation_extra_md: string;
  source_label: string;
  prev_state?: string;
  new_state?: string;
  newly_mastered?: boolean;
}

export interface SessionItemState {
  seq_no: number;
  mcq_id: number;
  subject_id: number;
  subject_name: string;
  question: string;
  question_urdu: string;
  options: SessionOption[];
  selected_option: string | null;
  is_marked: boolean;
  time_spent_ms: number;
  bookmarked: boolean;
  user_note?: string;
  reveal: PrepareReveal | null;
}

export interface SessionJobMeta {
  exam_id: number;
  slug: string;
  title: string;
  short_title: string;
  agency_short: string;
  theme_accent: ThemeAccent;
  mock_total_questions: number;
  mock_duration_minutes: number;
  negative_marking_penalty: number;
}

export interface SessionStatePayload {
  session_id: string;
  exam_id: number;
  mode: "prepare" | "mock_full" | "mock_mini";
  status: "active" | "completed" | "expired" | "abandoned";
  title: string;
  config: {
    pool?: PoolMode;
    mix_ratio?: number;
    include_bookmarked?: boolean;
    fill_fallback?: boolean;
    subject_ids?: number[];
    requested_count?: number;
    actual_count?: number;
    time_mode?: TimeMode;
    pause_on_reveal?: boolean;
    reveal_at_end?: boolean;
  };
  total_questions: number;
  current_seq_no: number;
  active_seconds: number;
  time_limit_seconds: number | null;
  expires_at: string | null;
  remaining_seconds: number | null;
  submitted_at: string | null;
  items: SessionItemState[];
}

export interface SubjectBreakdownRow {
  subject_id: number;
  subject_name: string;
  total: number;
  correct: number;
  wrong: number;
  skipped: number;
  marks_earned?: number;
}

export interface PrepareSummaryPayload {
  attempt_id: number;
  session_id: string;
  total_questions: number;
  attempted: number;
  correct: number;
  wrong: number;
  skipped: number;
  percentage: number;
  duration_seconds: number;
  avg_sec_per_answered: number;
  exam_pace_sec: number;
  newly_mastered: number;
  added_to_wrong: number;
  by_subject: SubjectBreakdownRow[];
}

export interface SessionReviewItem {
  seq_no: number;
  mcq_id: number;
  subject_id: number;
  subject_name: string;
  question: string;
  question_urdu: string;
  options: SessionOption[];
  selected_option: string | null;
  first_selected_option: string | null;
  answer_changes: number;
  correct_option: string;
  correct_answer: string;
  is_correct: boolean | null;
  is_marked: boolean;
  marks_delta: number;
  time_spent_ms: number;
  explanation_why_md: string;
  explanation_extra_md: string;
  source_label: string;
  bookmarked: boolean;
  user_note: string;
}

export interface SessionReviewPayload {
  session_id: string;
  exam_id: number;
  mode: "prepare" | "mock_full" | "mock_mini";
  title: string;
  submitted_at: string | null;
  attempt: Record<string, unknown> | null;
  filter_counts: {
    all: number;
    wrong: number;
    skipped: number;
    correct: number;
    marked: number;
  };
  insights: {
    wrong_after_changing_answer: number;
  };
  by_subject: SubjectBreakdownRow[];
  items: SessionReviewItem[];
}
