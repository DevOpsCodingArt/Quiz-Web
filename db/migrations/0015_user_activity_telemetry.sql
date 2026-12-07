-- ============================================================================
-- 0015_user_activity_telemetry.sql
-- Purpose: Candidate login & product-engagement telemetry for Superadmin Audit
--          Log (`/admin/audit`) & User-360:
--          - `private.user_activity_log` (indexed append-only event stream)
--          - Auto-triggers on enrollments, sessions, graded attempts & reports
--          - `public.log_user_activity(...)` for login/logout/profile/export
--          - `public.admin_list_user_activity(...)` & `public.admin_get_user_engagement_summary(...)`
-- ============================================================================

begin;

create table if not exists private.user_activity_log (
  id         bigserial primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  exam_id    integer references public.exams(id) on delete set null,
  event_type text not null check (
    event_type in (
      'login', 'logout', 'enroll_job', 'prepare_start', 'prepare_finish',
      'mock_start', 'mock_submit', 'bookmark', 'save_note', 'report_mcq',
      'bank_search', 'data_export', 'job_reset', 'profile_update', 'page_visit'
    )
  ),
  path       text not null default '' check (char_length(path) <= 240),
  metadata   jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_user_activity_created
  on private.user_activity_log(created_at desc);

create index if not exists idx_user_activity_user_created
  on private.user_activity_log(user_id, created_at desc);

create index if not exists idx_user_activity_event_created
  on private.user_activity_log(event_type, created_at desc);

-- Internal helper for triggers
create or replace function private.record_user_event(
  p_user_id    uuid,
  p_event_type text,
  p_exam_id    integer default null,
  p_path       text default '',
  p_metadata   jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return;
  end if;
  insert into private.user_activity_log (user_id, exam_id, event_type, path, metadata)
  values (
    p_user_id,
    p_exam_id,
    p_event_type,
    pg_catalog.substr(coalesce(p_path, ''), 1, 240),
    coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

-- Trigger: Job Enrollment
create or replace function private.tg_log_enrollment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.record_user_event(
    new.user_id, 'enroll_job', new.exam_id, '/my-jobs',
    pg_catalog.jsonb_build_object('target_score', new.target_score, 'status', new.status)
  );
  return new;
end;
$$;

drop trigger if exists trg_log_enrollment on public.user_exam_enrollments;
create trigger trg_log_enrollment
  after insert on public.user_exam_enrollments
  for each row execute function private.tg_log_enrollment();

-- Trigger: Session Start (Prepare / Mock)
create or replace function private.tg_log_session_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.record_user_event(
    new.user_id,
    case when new.mode = 'prepare' then 'prepare_start' else 'mock_start' end,
    new.exam_id,
    case when new.mode = 'prepare' then '/prepare/session/' || new.id::text else '/mock/' || new.id::text end,
    pg_catalog.jsonb_build_object('title', new.title, 'total_questions', new.total_questions, 'mode', new.mode)
  );
  return new;
end;
$$;

drop trigger if exists trg_log_session_start on public.quiz_sessions;
create trigger trg_log_session_start
  after insert on public.quiz_sessions
  for each row execute function private.tg_log_session_start();

-- Trigger: Attempt Completed (Prepare Finish / Mock Submit)
create or replace function private.tg_log_attempt_complete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.record_user_event(
    new.user_id,
    case when new.mode = 'prepare' then 'prepare_finish' else 'mock_submit' end,
    new.exam_id,
    case when new.mode = 'prepare' then '/prepare/session/' || new.session_id::text || '/summary' else '/mock/' || new.session_id::text || '/result' end,
    pg_catalog.jsonb_build_object(
      'title', new.title,
      'percentage', new.percentage,
      'final_score', new.final_score,
      'max_score', new.max_score,
      'duration_seconds', new.duration_seconds
    )
  );
  return new;
end;
$$;

drop trigger if exists trg_log_attempt_complete on public.quiz_attempts;
create trigger trg_log_attempt_complete
  after insert on public.quiz_attempts
  for each row execute function private.tg_log_attempt_complete();

-- Trigger: MCQ Report Filed
create or replace function private.tg_log_mcq_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.is_auto_flagged then
    perform private.record_user_event(
      new.reporter_id, 'report_mcq', new.exam_id, '',
      pg_catalog.jsonb_build_object('mcq_id', new.mcq_id, 'reason', new.reason)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_log_mcq_report on public.mcq_reports;
create trigger trg_log_mcq_report
  after insert on public.mcq_reports
  for each row execute function private.tg_log_mcq_report();

-- Authenticated client/server event logger (login, logout, bank_search, data_export, profile_update)
create or replace function public.log_user_activity(
  p_event_type text,
  p_exam_id    integer default null,
  p_path       text default '',
  p_metadata   jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    return;
  end if;
  if p_event_type not in ('login', 'logout', 'bookmark', 'save_note', 'bank_search', 'data_export', 'job_reset', 'profile_update', 'page_visit') then
    raise exception 'invalid_activity_event' using errcode = '22023';
  end if;

  perform private.record_user_event(v_uid, p_event_type, p_exam_id, p_path, p_metadata);
end;
$$;

-- Superadmin RPC 1: Chronological User Activity & Login Stream
create or replace function public.admin_list_user_activity(
  p_user_id    uuid default null,
  p_event_type text default null,
  p_query      text default '',
  p_limit      integer default 50,
  p_offset     integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lim   integer := least(200, greatest(1, coalesce(p_limit, 50)));
  v_off   integer := greatest(0, coalesce(p_offset, 0));
  v_q     text := pg_catalog.btrim(coalesce(p_query, ''));
  v_total integer := 0;
  v_rows  jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with ev as (
    select
      ual.id,
      ual.user_id,
      p.username,
      p.full_name,
      p.email,
      p.city,
      p.role,
      ual.exam_id,
      x.short_title as job_short_title,
      ual.event_type,
      ual.path,
      ual.metadata,
      ual.created_at,
      count(*) over ()::integer as full_count
    from private.user_activity_log ual
    join public.profiles p on p.id = ual.user_id
    left join public.exams x on x.id = ual.exam_id
    where (p_user_id is null or ual.user_id = p_user_id)
      and (p_event_type is null or p_event_type = '' or ual.event_type = p_event_type)
      and (
        v_q = ''
        or p.username ilike ('%' || v_q || '%')
        or p.full_name ilike ('%' || v_q || '%')
        or p.email ilike ('%' || v_q || '%')
        or ual.event_type ilike ('%' || v_q || '%')
      )
    order by ual.created_at desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(ev.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(ev) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from ev;

  return pg_catalog.jsonb_build_object(
    'total',  v_total,
    'events', v_rows
  );
end;
$$;

-- Superadmin RPC 2: Per-Candidate Product Interest & Login Engagement Summary
create or replace function public.admin_get_user_engagement_summary(
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lim  integer := least(200, greatest(1, coalesce(p_limit, 50)));
  v_rows jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with base as (
    select
      p.id as user_id,
      p.username,
      p.full_name,
      p.email,
      p.city,
      p.status,
      p.streak_days,
      p.last_active_date,
      coalesce((
        select count(*)::integer from private.user_activity_log ual
         where ual.user_id = p.id and ual.event_type = 'login'
           and ual.created_at >= pg_catalog.now() - interval '7 days'
      ), 0) as logins_7d,
      coalesce((
        select count(*)::integer from private.user_activity_log ual
         where ual.user_id = p.id and ual.event_type = 'login'
           and ual.created_at >= pg_catalog.now() - interval '30 days'
      ), 0) as logins_30d,
      (
        select max(ual.created_at) from private.user_activity_log ual
         where ual.user_id = p.id and ual.event_type = 'login'
      ) as last_login_at,
      (
        select max(ual.created_at) from private.user_activity_log ual
         where ual.user_id = p.id
      ) as last_event_at,
      coalesce((
        select count(*)::integer from private.user_activity_log ual
         where ual.user_id = p.id
           and ual.created_at >= pg_catalog.now() - interval '30 days'
      ), 0) as events_30d,
      coalesce((
        select count(distinct uda.day)::integer from public.user_daily_activity uda
         where uda.user_id = p.id
           and uda.day >= (private.local_today('Asia/Karachi') - 29)
           and uda.answers_count > 0
      ), 0) as active_days_30d,
      coalesce((
        select sum(ues.answers_total)::integer from public.user_exam_stats ues
         where ues.user_id = p.id
      ), 0) as answers_total,
      coalesce((
        select sum(ues.mocks_full_completed + ues.mocks_mini_completed)::integer from public.user_exam_stats ues
         where ues.user_id = p.id
      ), 0) as mocks_completed,
      coalesce((
        select round(sum(ues.study_seconds) / 60.0)::integer from public.user_exam_stats ues
         where ues.user_id = p.id
      ), 0) as study_minutes,
      exists (
        select 1 from public.entitlements ent
         where ent.user_id = p.id
           and ent.status = 'active'
           and pg_catalog.now() between ent.valid_from and ent.valid_until
      ) as has_paid_plan
    from public.profiles p
    where p.role = 'candidate'
  ),
  scored as (
    select
      b.*,
      least(
        100,
        (
          least(25, b.logins_7d * 5) +
          least(30, b.active_days_30d * 2) +
          least(25, b.mocks_completed * 8) +
          least(20, (b.answers_total / 5))
        )
      )::integer as interest_score
    from base b
  )
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.to_jsonb(s) || pg_catalog.jsonb_build_object(
        'interest_band',
        case
          when s.interest_score >= 70 then 'Hot Lead'
          when s.interest_score >= 45 then 'Engaged'
          when s.interest_score >= 20 then 'Exploring'
          else 'Cold'
        end
      )
      order by s.interest_score desc, s.last_login_at desc nulls last
    ),
    '[]'::jsonb
  )
  into v_rows
  from (
    select * from scored
    order by interest_score desc, last_login_at desc nulls last
    limit v_lim
  ) s;

  return pg_catalog.jsonb_build_object('candidates', v_rows);
end;
$$;

revoke all on function public.log_user_activity(text, integer, text, jsonb) from public, anon;
revoke all on function public.admin_list_user_activity(uuid, text, text, integer, integer) from public, anon;
revoke all on function public.admin_get_user_engagement_summary(integer) from public, anon;

grant execute on function public.log_user_activity(text, integer, text, jsonb) to authenticated;
grant execute on function public.admin_list_user_activity(uuid, text, text, integer, integer) to authenticated;
grant execute on function public.admin_get_user_engagement_summary(integer) to authenticated;

commit;
