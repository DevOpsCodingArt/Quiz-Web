-- ============================================================================
-- 0006_rls_and_grants.sql
-- Purpose: Security Helper Functions (`private` schema, `search_path = ''`),
--          Strict Table/Column Privilege Matrix (`REVOKE` / `GRANT`), and
--          Optimized Row-Level Security Policies (`(select auth.uid())`).
-- ============================================================================

begin;

-- ============================================================================
-- 1. Security Helper Functions (`private` schema, never PostgREST-exposed)
-- ============================================================================

-- Live DB role lookup (never trusts stale JWT role claims; suspended users drop to none)
create or replace function private.my_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
    from public.profiles p
   where p.id = (select auth.uid())
     and p.status = 'active';
$$;

create or replace function private.is_active_account()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
     where p.id = (select auth.uid())
       and p.status = 'active'
  );
$$;

-- Superadmin MUST be active `superadmin` in DB AND authenticated with MFA (`aal2`)
create or replace function private.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() = 'superadmin', false)
     and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2';
$$;

-- Support or Superadmin (both require MFA `aal2` to inspect candidate data)
create or replace function private.is_support_or_superadmin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() in ('support', 'superadmin'), false)
     and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2';
$$;

-- Content staff (`moderator` or MFA-verified `superadmin`)
create or replace function private.is_content_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.my_role() = 'superadmin' then coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    when private.my_role() = 'moderator'  then true
    else false
  end;
$$;

-- Candidate job access check: active account + active enrollment + published job
create or replace function private.has_job_access(p_exam_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.user_exam_enrollments e
      join public.exams x on x.id = e.exam_id and x.is_published = true
      join public.profiles p on p.id = e.user_id and p.status = 'active'
     where e.user_id = (select auth.uid())
       and e.exam_id = p_exam_id
       and e.status = 'active'
  );
$$;

-- Paid entitlement check (`job_pass` for `p_exam_id`, `all_access`, or active `manual_grant`)
create or replace function private.has_paid_entitlement(p_user_id uuid, p_exam_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.entitlements ent
     where ent.user_id = p_user_id
       and ent.status = 'active'
       and pg_catalog.now() between ent.valid_from and ent.valid_until
       and (ent.exam_id is null or ent.exam_id = p_exam_id)
  );
$$;

-- ============================================================================
-- 2. Enable Row-Level Security on EVERY Public Table
-- ============================================================================

alter table public.profiles              enable row level security;
alter table public.agencies              enable row level security;
alter table public.exams                 enable row level security;
alter table public.subjects              enable row level security;
alter table public.mcqs                  enable row level security;
alter table public.mcq_revisions         enable row level security;
alter table public.concept_guides        enable row level security;
alter table public.job_announcements     enable row level security;
alter table public.user_exam_enrollments enable row level security;
alter table public.entitlements          enable row level security;
alter table public.user_notifications    enable row level security;
alter table public.quiz_sessions         enable row level security;
alter table public.session_items         enable row level security;
alter table public.quiz_attempts         enable row level security;
alter table public.user_mcq_progress     enable row level security;
alter table public.user_exam_stats       enable row level security;
alter table public.user_subject_stats    enable row level security;
alter table public.user_daily_activity   enable row level security;
alter table public.mcq_reports           enable row level security;

-- ============================================================================
-- 3. Strict Privilege Matrix (`REVOKE ALL` first, then minimal `GRANT`)
-- ============================================================================

-- Lock down `mcqs` and `mcq_revisions`: ZERO direct table access to `anon` or `authenticated`.
-- Answer keys and question banks are served strictly via rate-limited RPCs.
revoke all on public.mcqs          from public, anon, authenticated;
revoke all on public.mcq_revisions from public, anon, authenticated;

-- Public Read-Only Catalog Tables (`anon` + `authenticated` may only `SELECT` published rows)
revoke all on public.agencies          from public, anon, authenticated;
revoke all on public.exams             from public, anon, authenticated;
revoke all on public.subjects          from public, anon, authenticated;
revoke all on public.concept_guides    from public, anon, authenticated;
revoke all on public.job_announcements from public, anon, authenticated;

grant select on public.agencies          to anon, authenticated;
grant select on public.exams             to anon, authenticated;
grant select on public.subjects          to anon, authenticated;
grant select on public.concept_guides    to anon, authenticated;
grant select on public.job_announcements to anon, authenticated;

-- `profiles`: Authenticated users can read own row and update ONLY non-privileged columns.
-- `role`, `status`, `email`, `streak_days`, `longest_streak_days`, `deletion_requested_at` CANNOT be edited by client!
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant update (
  username,
  full_name,
  avatar_url,
  phone,
  city,
  timezone,
  preferred_theme,
  show_urdu_default,
  active_exam_id
) on public.profiles to authenticated;

-- `user_exam_enrollments`: Read own; insert/update safe user-configurable fields (roll_seq is trigger-managed)
revoke all on public.user_exam_enrollments from public, anon, authenticated;
grant select on public.user_exam_enrollments to authenticated;
grant insert (
  user_id,
  exam_id,
  test_date,
  target_score,
  daily_goal_mcqs,
  status,
  prepare_defaults
) on public.user_exam_enrollments to authenticated;
grant update (
  test_date,
  target_score,
  daily_goal_mcqs,
  status,
  prepare_defaults
) on public.user_exam_enrollments to authenticated;

-- Progress, Sessions, Attempts, Rollups & Entitlements:
-- Read-only (`SELECT`) to owner; ALL mutations happen strictly inside `SECURITY DEFINER` RPCs!
revoke all on public.entitlements        from public, anon, authenticated;
revoke all on public.quiz_sessions       from public, anon, authenticated;
revoke all on public.session_items       from public, anon, authenticated;
revoke all on public.quiz_attempts       from public, anon, authenticated;
revoke all on public.user_mcq_progress   from public, anon, authenticated;
revoke all on public.user_exam_stats     from public, anon, authenticated;
revoke all on public.user_subject_stats  from public, anon, authenticated;
revoke all on public.user_daily_activity from public, anon, authenticated;

grant select on public.entitlements        to authenticated;
grant select on public.quiz_sessions       to authenticated;
grant select on public.quiz_attempts       to authenticated;
grant select on public.user_mcq_progress   to authenticated;
grant select on public.user_exam_stats     to authenticated;
grant select on public.user_subject_stats  to authenticated;
grant select on public.user_daily_activity to authenticated;

-- CRITICAL ANTI-CHEAT: Column-level `SELECT` on `session_items` EXCLUDES `is_correct`!
-- Even the session owner querying `session_items` directly cannot inspect `is_correct`
-- before `check_prepare_answer` or `submit_mock_session` explicitly reveals it.
grant select (
  session_id,
  user_id,
  exam_id,
  seq_no,
  mcq_id,
  subject_id,
  option_layout,
  selected_option,
  first_selected_option,
  answer_changes,
  is_marked,
  confidence,
  time_spent_ms,
  answered_at
) on public.session_items to authenticated;

-- `user_notifications`: Owner can `SELECT` and mark `is_read`
revoke all on public.user_notifications from public, anon, authenticated;
grant select on public.user_notifications to authenticated;
grant update (is_read) on public.user_notifications to authenticated;

-- `mcq_reports`: Owner can `SELECT` own reports and `INSERT` new reports (preferably via RPC for rate limit)
revoke all on public.mcq_reports from public, anon, authenticated;
grant select on public.mcq_reports to authenticated;
grant insert (mcq_id, exam_id, session_id, reporter_id, reason, details) on public.mcq_reports to authenticated;
grant usage, select on sequence public.mcq_reports_id_seq to authenticated;

-- ============================================================================
-- 4. Row-Level Security Policies (All wrap `(select auth.uid())` for 1x eval)
-- ============================================================================

-- Catalog Policies
drop policy if exists agencies_public_read on public.agencies;
create policy agencies_public_read on public.agencies
  for select to anon, authenticated
  using (true);

drop policy if exists exams_published_read on public.exams;
create policy exams_published_read on public.exams
  for select to anon, authenticated
  using (is_published = true);

drop policy if exists subjects_published_read on public.subjects;
create policy subjects_published_read on public.subjects
  for select to anon, authenticated
  using (
    is_active = true
    and exists (
      select 1 from public.exams x
       where x.id = subjects.exam_id
         and x.is_published = true
    )
  );

drop policy if exists guides_published_read on public.concept_guides;
create policy guides_published_read on public.concept_guides
  for select to anon, authenticated
  using (
    is_published = true
    and (
      exam_id is null
      or exists (
        select 1 from public.exams x
         where x.id = concept_guides.exam_id
           and x.is_published = true
      )
    )
  );

drop policy if exists announcements_published_read on public.job_announcements;
create policy announcements_published_read on public.job_announcements
  for select to anon, authenticated
  using (
    is_published = true
    and exists (
      select 1 from public.exams x
       where x.id = job_announcements.exam_id
         and x.is_published = true
    )
  );

-- Profiles Policies
drop policy if exists own_profile_read on public.profiles;
create policy own_profile_read on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists own_profile_update on public.profiles;
create policy own_profile_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and status = 'active')
  with check (id = (select auth.uid()) and status = 'active');

-- Enrollments Policies
drop policy if exists own_enroll_read on public.user_exam_enrollments;
create policy own_enroll_read on public.user_exam_enrollments
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_enroll_insert on public.user_exam_enrollments;
create policy own_enroll_insert on public.user_exam_enrollments
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.is_active_account()
    and exists (
      select 1 from public.exams x
       where x.id = exam_id
         and x.is_published = true
    )
  );

drop policy if exists own_enroll_update on public.user_exam_enrollments;
create policy own_enroll_update on public.user_exam_enrollments
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Owner-Scoped Read Policies (Entitlements, Sessions, Items, Attempts, Progress, Rollups)
drop policy if exists own_entitlements_read on public.entitlements;
create policy own_entitlements_read on public.entitlements
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_sessions_read on public.quiz_sessions;
create policy own_sessions_read on public.quiz_sessions
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_session_items_read on public.session_items;
create policy own_session_items_read on public.session_items
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_attempts_read on public.quiz_attempts;
create policy own_attempts_read on public.quiz_attempts
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_mcq_progress_read on public.user_mcq_progress;
create policy own_mcq_progress_read on public.user_mcq_progress
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_exam_stats_read on public.user_exam_stats;
create policy own_exam_stats_read on public.user_exam_stats
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_subject_stats_read on public.user_subject_stats;
create policy own_subject_stats_read on public.user_subject_stats
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_daily_activity_read on public.user_daily_activity;
create policy own_daily_activity_read on public.user_daily_activity
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Notifications Policies
drop policy if exists own_notifications_read on public.user_notifications;
create policy own_notifications_read on public.user_notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_notifications_update on public.user_notifications;
create policy own_notifications_update on public.user_notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Reports Policies
drop policy if exists own_reports_read on public.mcq_reports;
create policy own_reports_read on public.mcq_reports
  for select to authenticated
  using (reporter_id = (select auth.uid()));

drop policy if exists own_reports_insert on public.mcq_reports;
create policy own_reports_insert on public.mcq_reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and private.has_job_access(exam_id)
  );

commit;
