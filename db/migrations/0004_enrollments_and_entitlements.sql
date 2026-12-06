-- ============================================================================
-- 0004_enrollments_and_entitlements.sql
-- Purpose: Per-job candidate enrollments ("My Jobs"), Admit-Card Roll Numbers,
--          `active_exam_id` enrollment enforcement, Paid Entitlements & Payment
--          Webhook Ledger (Safepay/PayFast), User Notifications, and DB-backed
--          Rate Limit Buckets.
-- ============================================================================

begin;

-- 1. User Job Enrollments ("My Jobs")
-- Every per-job progress, session, attempt, and rollup table references
-- `(user_id, exam_id)` here — you CANNOT accumulate progress in an unenrolled job.
create table if not exists public.user_exam_enrollments (
  user_id          uuid not null references public.profiles(id) on delete cascade,
  exam_id          integer not null references public.exams(id) on delete restrict,
  roll_seq         integer not null,              -- Per-job sequence -> renders e.g. `PPSC-IO-00427`
  test_date        date,                          -- User's personal or official exam date
  target_score     integer not null default 80 check (target_score between 33 and 100),
  daily_goal_mcqs  integer not null default 30 check (daily_goal_mcqs between 5 and 500),
  status           text not null default 'active' check (status in ('active', 'archived')),
  -- Stores "Remember these settings" from Prepare Setup (`pool`, `mix_ratio`, `count`, `time_mode`, `pause_on_reveal`)
  prepare_defaults jsonb not null default '{
    "pool": "mix",
    "mix_ratio": 0.70,
    "include_bookmarked": false,
    "count": 20,
    "time_mode": "exam",
    "pause_on_reveal": true
  }'::jsonb,
  enrolled_at      timestamptz not null default now(),
  last_active_at   timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (user_id, exam_id),
  unique (exam_id, roll_seq)
);

create index if not exists idx_enrollments_user_status
  on public.user_exam_enrollments(user_id, status, last_active_at desc);

create index if not exists idx_enrollments_exam_status
  on public.user_exam_enrollments(exam_id, status);

drop trigger if exists enrollments_set_updated_at on public.user_exam_enrollments;
create trigger enrollments_set_updated_at
  before update on public.user_exam_enrollments
  for each row execute function private.tg_set_updated_at();

-- Per-job monotonic roll number assignment (`PPSC-IO-00001`, `PPSC-IO-00002`, ...)
-- Uses an advisory transaction lock keyed by `exam_id` so concurrent signups never collide.
create or replace function private.tg_assign_enrollment_roll_seq()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.roll_seq is null or new.roll_seq <= 0 then
    perform pg_catalog.pg_advisory_xact_lock(70419, new.exam_id);
    select coalesce(max(e.roll_seq), 0) + 1
      into new.roll_seq
      from public.user_exam_enrollments e
     where e.exam_id = new.exam_id;
  end if;
  return new;
end;
$$;

drop trigger if exists enrollments_assign_roll_seq on public.user_exam_enrollments;
create trigger enrollments_assign_roll_seq
  before insert on public.user_exam_enrollments
  for each row execute function private.tg_assign_enrollment_roll_seq();

-- Enforce that `profiles.active_exam_id` MUST be an active enrolled job of that user
create or replace function private.tg_check_active_exam()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.active_exam_id is not null and not exists (
    select 1
      from public.user_exam_enrollments e
     where e.user_id = new.id
       and e.exam_id = new.active_exam_id
       and e.status = 'active'
  ) then
    raise exception 'active job must be one of your active enrolled jobs'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_active_exam_chk on public.profiles;
create trigger profiles_active_exam_chk
  before insert or update of active_exam_id on public.profiles
  for each row execute function private.tg_check_active_exam();

-- 2. Entitlements & Payment Webhook Events (Job Pass & All-Access)
create table if not exists public.entitlements (
  id                bigserial primary key,
  user_id           uuid not null references public.profiles(id) on delete cascade,
  exam_id           integer references public.exams(id) on delete restrict, -- NULL = `all_access` across all jobs
  plan              public.entitlement_plan not null,
  status            text not null default 'active' check (status in ('active', 'expired', 'revoked', 'refunded')),
  valid_from        timestamptz not null default now(),
  valid_until       timestamptz not null,
  amount_pkr        integer not null default 0 check (amount_pkr >= 0),
  provider          text not null default 'manual' check (provider in ('safepay', 'payfast', 'manual')),
  provider_txn_id   text,
  granted_by        uuid references public.profiles(id) on delete set null,
  notes             text not null default '',
  created_at        timestamptz not null default now(),
  constraint entitlements_plan_exam_chk check (
    (plan = 'job_pass' and exam_id is not null) or
    (plan in ('all_access', 'manual_grant'))
  ),
  constraint entitlements_valid_range_chk check (valid_until > valid_from),
  unique (provider, provider_txn_id)
);

create index if not exists idx_entitlements_user_valid
  on public.entitlements(user_id, status, valid_until desc);

-- Idempotent Webhook Inbox (prevents double-granting when Safepay/PayFast retries webhooks)
create table if not exists private.payment_webhook_events (
  id              bigserial primary key,
  provider        text not null,
  event_id        text not null,
  event_type      text not null,
  payload         jsonb not null,
  processed_at    timestamptz not null default now(),
  unique (provider, event_id)
);

-- 3. User Notifications Center (Re-grade alerts, report resolutions, due reviews)
create table if not exists public.user_notifications (
  id          bigserial primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  exam_id     integer references public.exams(id) on delete cascade,
  kind        text not null check (kind in ('key_regraded', 'report_resolved', 'due_review', 'announcement', 'entitlement', 'system')),
  title       text not null,
  body        text not null default '',
  action_url  text not null default '',
  is_read     boolean not null default false,
  created_at  timestamptz not null default now()
);

create index if not exists idx_notifications_user_unread
  on public.user_notifications(user_id, is_read, created_at desc);

-- 4. Lightweight DB Rate-Limit Buckets (Defense-in-depth alongside Edge/Upstash Redis)
-- Protects `create_prepare_session`, `check_prepare_answer`, `search_job_bank_paginated`, and `submit_mcq_report`
-- even if someone calls Supabase PostgREST RPCs directly with a valid user JWT!
create table if not exists private.rate_limit_buckets (
  actor_key    text not null,
  action_name  text not null,
  window_start timestamptz not null,
  hit_count    integer not null default 1,
  primary key (actor_key, action_name, window_start)
);

commit;
