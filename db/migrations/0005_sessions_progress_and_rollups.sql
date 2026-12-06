-- ============================================================================
-- 0005_sessions_progress_and_rollups.sql
-- Purpose: Active & Completed Sessions (`quiz_sessions`), Normalized Question
--          Items (`session_items` with composite FKs blocking cross-job leaks),
--          Completed Attempt Summaries (`quiz_attempts`), 5-State MCQ Mastery
--          (`user_mcq_progress`), Fast <50ms Rollup Tables (`user_exam_stats`,
--          `user_subject_stats`, `user_daily_activity`), and `mcq_reports`.
-- ============================================================================

begin;

-- 1. Quiz Sessions (`prepare`, `mock_full`, `mock_mini`)
create table if not exists public.quiz_sessions (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null,
  exam_id             integer not null,
  mode                public.session_mode not null,
  status              public.session_status not null default 'active',
  title               text not null,
  -- Stores exact configuration: `{pool, mix_ratio, include_bookmarked, subject_ids, count, time_mode, pause_on_reveal, reveal_at_end}`
  config              jsonb not null default '{}'::jsonb,
  total_questions     integer not null check (total_questions between 1 and 300),
  marks_per_correct   numeric(4,2) not null default 1.00,
  negative_marking    boolean not null default false,
  penalty_per_wrong   numeric(4,2) not null default 0.00 check (penalty_per_wrong >= 0),
  time_limit_seconds  integer check (time_limit_seconds is null or time_limit_seconds > 0),
  active_seconds      integer not null default 0 check (active_seconds >= 0),
  current_seq_no      integer not null default 1 check (current_seq_no >= 1),
  started_at          timestamptz not null default now(),
  last_saved_at       timestamptz not null default now(),
  expires_at          timestamptz,
  submitted_at        timestamptz,
  -- Composite key so `session_items` can enforce same `(session_id, user_id, exam_id)`
  unique (id, user_id, exam_id),
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);

create index if not exists idx_quiz_sessions_user_exam_status
  on public.quiz_sessions(user_id, exam_id, status, started_at desc);

create index if not exists idx_quiz_sessions_active_expiry
  on public.quiz_sessions(status, expires_at)
  where status = 'active' and expires_at is not null;

-- 2. Normalized Session Items (Replaces `BIGINT[]` arrays & separate attempt items)
-- Triple-locked via composite foreign keys:
--   a) `(session_id, user_id, exam_id)` must match `quiz_sessions`
--   b) `(mcq_id, subject_id, exam_id)` must match `mcqs`
-- Therefore a PSCA question can NEVER be inserted into a PPSC session, even by `service_role`!
create table if not exists public.session_items (
  session_id        uuid not null,
  user_id           uuid not null,
  exam_id           integer not null,
  seq_no            integer not null check (seq_no >= 1),
  mcq_id            bigint not null,
  subject_id        integer not null,
  -- Canonical option letters in display order, e.g. `{C,A,D,B}`
  option_layout     char(1)[] not null check (cardinality(option_layout) between 2 and 5),
  selected_option   char(1) check (selected_option is null or selected_option in ('A', 'B', 'C', 'D', 'E')),
  first_selected_option char(1) check (first_selected_option is null or first_selected_option in ('A', 'B', 'C', 'D', 'E')),
  answer_changes    integer not null default 0 check (answer_changes >= 0),
  is_correct        boolean,
  is_marked         boolean not null default false,
  confidence        public.answer_confidence,
  time_spent_ms     integer not null default 0 check (time_spent_ms >= 0),
  answered_at       timestamptz,
  primary key (session_id, seq_no),
  unique (session_id, mcq_id),
  constraint session_items_selected_in_layout_chk check (
    selected_option is null or selected_option = any(option_layout)
  ),
  foreign key (session_id, user_id, exam_id)
    references public.quiz_sessions(id, user_id, exam_id) on delete cascade,
  foreign key (mcq_id, subject_id, exam_id)
    references public.mcqs(id, subject_id, exam_id) on delete restrict
);

create index if not exists idx_session_items_user_exam_answered
  on public.session_items(user_id, exam_id, answered_at desc)
  where selected_option is not null and answered_at is not null;

create index if not exists idx_session_items_mcq_psychometrics
  on public.session_items(mcq_id, selected_option, is_correct)
  where selected_option is not null;

-- 3. Completed Quiz & Mock Attempt Summaries
create table if not exists public.quiz_attempts (
  id                  bigserial primary key,
  session_id          uuid unique not null,
  user_id             uuid not null,
  exam_id             integer not null,
  mode                public.session_mode not null,
  title               text not null,
  total_questions     integer not null check (total_questions >= 1),
  attempted           integer not null check (attempted >= 0),
  correct             integer not null check (correct >= 0),
  wrong               integer not null check (wrong >= 0),
  skipped             integer not null check (skipped >= 0),
  marks_per_correct   numeric(4,2) not null default 1.00,
  negative_marking    boolean not null,
  penalty_per_wrong   numeric(4,2) not null default 0.00,
  raw_score           numeric(6,2) not null,
  negative_deduction  numeric(6,2) not null default 0.00,
  final_score         numeric(6,2) not null,
  max_score           numeric(6,2) not null,
  percentage          numeric(5,2) not null,
  duration_seconds    integer not null default 0 check (duration_seconds >= 0),
  was_auto_submitted  boolean not null default false,
  newly_mastered      integer not null default 0,
  added_to_wrong      integer not null default 0,
  created_at          timestamptz not null default now(),
  foreign key (session_id, user_id, exam_id)
    references public.quiz_sessions(id, user_id, exam_id) on delete cascade,
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);

create index if not exists idx_attempts_user_exam_created
  on public.quiz_attempts(user_id, exam_id, created_at desc);

create index if not exists idx_attempts_exam_mode_pct
  on public.quiz_attempts(exam_id, mode, percentage desc);

-- 4. Per-User × Per-Job MCQ Mastery & Spaced Repetition (`user_mcq_progress`)
-- Implements the 5-state machine (`unseen` -> `correct1` / `wrong` -> `recovering` -> `mastered`)
-- and spaced repetition intervals (`1d -> 3d -> 7d -> 14d`).
create table if not exists public.user_mcq_progress (
  user_id             uuid not null,
  mcq_id              bigint not null,
  exam_id             integer not null,
  subject_id          integer not null,
  bookmarked          boolean not null default false,
  times_attempted     integer not null default 0 check (times_attempted >= 0),
  times_correct       integer not null default 0 check (times_correct >= 0),
  times_wrong         integer not null default 0 check (times_wrong >= 0),
  consecutive_correct integer not null default 0 check (consecutive_correct >= 0),
  state               public.mcq_mastery_state not null default 'unseen',
  seen_in_mock        boolean not null default false,
  first_seen_at       timestamptz,
  last_answered_at    timestamptz,
  next_review_at      timestamptz,
  user_note           text not null default '' check (char_length(user_note) <= 2000),
  updated_at          timestamptz not null default now(),
  primary key (user_id, mcq_id),
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade,
  foreign key (mcq_id, subject_id, exam_id)
    references public.mcqs(id, subject_id, exam_id) on delete restrict
);

create index if not exists idx_ump_user_exam_state
  on public.user_mcq_progress(user_id, exam_id, state);

create index if not exists idx_ump_user_exam_subject_state
  on public.user_mcq_progress(user_id, exam_id, subject_id, state);

create index if not exists idx_ump_user_exam_bookmarked
  on public.user_mcq_progress(user_id, exam_id)
  where bookmarked = true;

create index if not exists idx_ump_user_exam_review_due
  on public.user_mcq_progress(user_id, exam_id, next_review_at)
  where next_review_at is not null;

drop trigger if exists ump_set_updated_at on public.user_mcq_progress;
create trigger ump_set_updated_at
  before update on public.user_mcq_progress
  for each row execute function private.tg_set_updated_at();

-- 5. Fast Per-Job Rollup Tables (Read in <50ms by `get_job_progress` & Superadmin User-360)
create table if not exists public.user_exam_stats (
  user_id              uuid not null,
  exam_id              integer not null,
  seen_count           integer not null default 0,
  correct1_count       integer not null default 0,
  wrong_pool_count     integer not null default 0,     -- `state in ('wrong', 'recovering')`
  mastered_count       integer not null default 0,
  bookmarked_count     integer not null default 0,
  due_review_count     integer not null default 0,
  answers_total        integer not null default 0,
  answers_correct      integer not null default 0,
  study_seconds        bigint not null default 0,
  prepare_sessions_completed integer not null default 0,
  mocks_full_completed integer not null default 0,
  mocks_mini_completed integer not null default 0,
  last_mock_pct        numeric(5,2),
  best_mock_pct        numeric(5,2),
  mastery_weighted_pct numeric(5,2) not null default 0, -- $M_w$ component
  mock_avg_last3_pct   numeric(5,2),                    -- $S_{mock}$ component
  recent_accuracy_pct  numeric(5,2) not null default 0, -- $A_{recent}$ (last 200 answers)
  readiness_score      numeric(5,2) not null default 0, -- Final 0..100 Readiness score
  job_streak_days      integer not null default 0,
  last_studied_day     date,
  updated_at           timestamptz not null default now(),
  primary key (user_id, exam_id),
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);

create index if not exists idx_ues_exam_readiness
  on public.user_exam_stats(exam_id, readiness_score desc);

create table if not exists public.user_subject_stats (
  user_id           uuid not null,
  exam_id           integer not null,
  subject_id        integer not null,
  seen_count        integer not null default 0,
  correct1_count    integer not null default 0,
  wrong_pool_count  integer not null default 0,
  mastered_count    integer not null default 0,
  answers_total     integer not null default 0,
  answers_correct   integer not null default 0,
  mastery_pct       numeric(5,2) not null default 0,
  accuracy_pct      numeric(5,2) not null default 0,
  updated_at        timestamptz not null default now(),
  primary key (user_id, exam_id, subject_id),
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade,
  foreign key (subject_id, exam_id)
    references public.subjects(id, exam_id) on delete restrict
);

create table if not exists public.user_daily_activity (
  user_id             uuid not null,
  exam_id             integer not null,
  day                 date not null,                    -- Calendar day in user's timezone (`Asia/Karachi`)
  answers_count       integer not null default 0,
  correct_count       integer not null default 0,
  prepare_answers     integer not null default 0,      -- Tracks free daily Prepare quota cleanly
  study_seconds       integer not null default 0,
  mocks_completed     integer not null default 0,
  updated_at          timestamptz not null default now(),
  primary key (user_id, exam_id, day),
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);

create index if not exists idx_uda_user_exam_day
  on public.user_daily_activity(user_id, exam_id, day desc);

-- 6. Crowdsourced MCQ Moderation Queue (`mcq_reports`)
create table if not exists public.mcq_reports (
  id              bigserial primary key,
  mcq_id          bigint not null,
  exam_id         integer not null,
  session_id      uuid references public.quiz_sessions(id) on delete set null,
  reporter_id     uuid not null references public.profiles(id) on delete cascade,
  reason          public.report_reason not null,
  details         text not null default '' check (char_length(details) <= 1000),
  is_auto_flagged boolean not null default false,       -- True when psychometric cron flags probable wrong key
  status          public.report_status not null default 'open',
  resolution_note text not null default '',
  resolved_by     uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  resolved_at     timestamptz,
  foreign key (mcq_id, exam_id)
    references public.mcqs(id, exam_id) on delete restrict
);

create index if not exists idx_mcq_reports_status_exam
  on public.mcq_reports(status, exam_id, created_at desc);

create index if not exists idx_mcq_reports_mcq
  on public.mcq_reports(mcq_id, status);

-- 7. Superadmin Immutable Audit Log (`private` schema — never readable via PostgREST)
create table if not exists private.admin_audit_log (
  id              bigserial primary key,
  actor_id        uuid not null references public.profiles(id) on delete restrict,
  actor_role      public.app_role not null,
  action          text not null,
  target_user_id  uuid references public.profiles(id) on delete set null,
  exam_id         integer references public.exams(id) on delete set null,
  mcq_id          bigint references public.mcqs(id) on delete set null,
  reason          text not null default '',
  details         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);

create index if not exists idx_audit_target_user on private.admin_audit_log(target_user_id, created_at desc);
create index if not exists idx_audit_actor       on private.admin_audit_log(actor_id, created_at desc);
create index if not exists idx_audit_action      on private.admin_audit_log(action, created_at desc);

commit;
