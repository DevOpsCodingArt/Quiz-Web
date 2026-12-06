-- ============================================================================
-- 0010_analytics_views_and_cron.sql
-- Purpose: High-Scale Materialized Views (`private.mv_job_daily`,
--          `private.mv_item_psychometrics`) with Unique Indexes for Lock-Free
--          `REFRESH MATERIALIZED VIEW CONCURRENTLY`, Psychometric Wrong-Key
--          Auto-Flagger, Stale Session Auto-Grader (`expire_stale_sessions`),
--          and `pg_cron` Background Schedules.
-- ============================================================================

begin;

-- ============================================================================
-- 1. Materialized View: Daily Cohort Rollup per Job (`private.mv_job_daily`)
-- ============================================================================
create materialized view if not exists private.mv_job_daily as
select
  uda.exam_id,
  uda.day,
  count(distinct uda.user_id)::integer as active_users,
  sum(uda.answers_count)::bigint       as total_answers,
  sum(uda.correct_count)::bigint       as total_correct,
  sum(uda.mocks_completed)::integer    as total_mocks,
  sum(uda.study_seconds)::bigint       as total_study_seconds
from public.user_daily_activity uda
where uda.answers_count > 0 or uda.mocks_completed > 0
group by uda.exam_id, uda.day;

-- Unique index required for `REFRESH MATERIALIZED VIEW CONCURRENTLY`
create unique index if not exists idx_mv_job_daily_pk
  on private.mv_job_daily(exam_id, day);

-- ============================================================================
-- 2. Materialized View: MCQ Item Psychometrics (`private.mv_item_psychometrics`)
--    Computes Difficulty (`p_value`), Distractor Shares (`pct_a`..`pct_e`),
--    Avg Time (`avg_time_ms`), and Auto-Flag (`suspect_wrong_key`) when:
--      attempts >= 20 AND p_value < 0.20 AND max_wrong_distractor_share > 0.50!
-- ============================================================================
create materialized view if not exists private.mv_item_psychometrics as
with agg as (
  select
    si.mcq_id,
    count(*)::integer                                                as attempts,
    count(*) filter (where si.is_correct = true)::integer            as correct_cnt,
    count(*) filter (where si.selected_option = 'A')::integer        as cnt_a,
    count(*) filter (where si.selected_option = 'B')::integer        as cnt_b,
    count(*) filter (where si.selected_option = 'C')::integer        as cnt_c,
    count(*) filter (where si.selected_option = 'D')::integer        as cnt_d,
    count(*) filter (where si.selected_option = 'E')::integer        as cnt_e,
    coalesce(round(avg(si.time_spent_ms)), 0)::integer               as avg_time_ms
  from public.session_items si
  join public.quiz_sessions qs on qs.id = si.session_id
  where si.selected_option is not null
    and (qs.mode = 'prepare' or qs.submitted_at is not null)
  group by si.mcq_id
)
select
  m.id as mcq_id,
  m.exam_id,
  m.subject_id,
  m.correct_option,
  coalesce(a.attempts, 0) as attempts,
  case when coalesce(a.attempts, 0) > 0 then round(a.correct_cnt::numeric / a.attempts, 4) else null end as p_value,
  case when coalesce(a.attempts, 0) > 0 then round(100.0 * a.cnt_a / a.attempts, 1) else 0 end as pct_a,
  case when coalesce(a.attempts, 0) > 0 then round(100.0 * a.cnt_b / a.attempts, 1) else 0 end as pct_b,
  case when coalesce(a.attempts, 0) > 0 then round(100.0 * a.cnt_c / a.attempts, 1) else 0 end as pct_c,
  case when coalesce(a.attempts, 0) > 0 then round(100.0 * a.cnt_d / a.attempts, 1) else 0 end as pct_d,
  case when coalesce(a.attempts, 0) > 0 then round(100.0 * a.cnt_e / a.attempts, 1) else 0 end as pct_e,
  coalesce(a.avg_time_ms, 0) as avg_time_ms,
  (
    coalesce(a.attempts, 0) >= 20
    and (a.correct_cnt::numeric / a.attempts) < 0.20
    and (
      greatest(
        case when m.correct_option <> 'A' then a.cnt_a else 0 end,
        case when m.correct_option <> 'B' then a.cnt_b else 0 end,
        case when m.correct_option <> 'C' then a.cnt_c else 0 end,
        case when m.correct_option <> 'D' then a.cnt_d else 0 end,
        case when m.correct_option <> 'E' then a.cnt_e else 0 end
      )::numeric / a.attempts
    ) > 0.50
  ) as suspect_wrong_key
from public.mcqs m
left join agg a on a.mcq_id = m.id
where m.status = 'verified' and m.is_canary = false;

create unique index if not exists idx_mv_item_psychometrics_pk
  on private.mv_item_psychometrics(mcq_id);

create index if not exists idx_mv_item_psychometrics_exam_suspect
  on private.mv_item_psychometrics(exam_id, suspect_wrong_key, attempts desc);

-- Superadmin RPC to inspect Item Psychometrics & Suspect Keys (`/admin/mcqs/psychometrics`)
create or replace function public.admin_list_item_psychometrics(
  p_exam_id      integer,
  p_suspect_only boolean default false,
  p_limit        integer default 50,
  p_offset       integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lim   integer := least(100, greatest(1, coalesce(p_limit, 50)));
  v_off   integer := greatest(0, coalesce(p_offset, 0));
  v_total integer := 0;
  v_rows  jsonb;
begin
  if not private.is_content_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with items as (
    select
      mv.mcq_id,
      s.name as subject_name,
      m.question,
      mv.correct_option,
      mv.attempts,
      mv.p_value,
      mv.pct_a, mv.pct_b, mv.pct_c, mv.pct_d, mv.pct_e,
      mv.avg_time_ms,
      mv.suspect_wrong_key,
      count(*) over ()::integer as full_count
    from private.mv_item_psychometrics mv
    join public.mcqs m on m.id = mv.mcq_id
    join public.subjects s on s.id = mv.subject_id
    where mv.exam_id = p_exam_id
      and (not p_suspect_only or mv.suspect_wrong_key = true)
    order by mv.suspect_wrong_key desc, mv.p_value asc nulls last, mv.attempts desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(i.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from items i;

  return pg_catalog.jsonb_build_object(
    'total', v_total,
    'items', v_rows
  );
end;
$$;

revoke all on function public.admin_list_item_psychometrics(integer, boolean, integer, integer) from public, anon;
grant execute on function public.admin_list_item_psychometrics(integer, boolean, integer, integer) to authenticated;

-- ============================================================================
-- 3. Background Maintenance Jobs (`private` schema, invoked by `pg_cron`)
-- ============================================================================

-- A) Auto-submit expired Mocks (after 30s grace window) & abandon stale Prepare sessions (>48h idle)
create or replace function private.expire_stale_sessions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r       record;
  v_count integer := 0;
begin
  -- 1. Auto-grade expired Mocks so closed-tab mocks still get scored fairly
  for r in
    select qs.id
      from public.quiz_sessions qs
     where qs.mode in ('mock_full', 'mock_mini')
       and qs.status = 'active'
       and qs.submitted_at is null
       and qs.expires_at is not null
       and qs.expires_at < (pg_catalog.now() - interval '30 seconds')
     order by qs.expires_at asc
     limit 100
  loop
    perform private.grade_mock_session(r.id, null, true);
    v_count := v_count + 1;
  end loop;

  -- 2. Mark idle Prepare sessions (>48h without activity) as `abandoned`
  update public.quiz_sessions
     set status = 'abandoned'
   where mode   = 'prepare'
     and status = 'active'
     and last_saved_at < (pg_catalog.now() - interval '48 hours');

  -- 3. Expire lapsed paid entitlements
  update public.entitlements
     set status = 'expired'
   where status = 'active'
     and valid_until < pg_catalog.now();

  -- 4. Prune rate-limit buckets older than 2 hours
  delete from private.rate_limit_buckets
   where window_start < (pg_catalog.now() - interval '2 hours');

  return v_count;
end;
$$;

-- B) Refresh Materialized Views & Auto-Flag Suspect Answer Keys into `mcq_reports`
create or replace function private.refresh_analytics_and_flag_items()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff_id uuid;
begin
  refresh materialized view concurrently private.mv_job_daily;
  refresh materialized view concurrently private.mv_item_psychometrics;

  select p.id into v_staff_id
    from public.profiles p
   where p.role in ('superadmin', 'moderator') and p.status = 'active'
   order by (p.role = 'superadmin') desc, p.created_at asc
   limit 1;

  -- Auto-open a moderation ticket if an item is statistically flagged (`p < 0.20` & 1 distractor `> 50%`)
  if v_staff_id is not null then
    insert into public.mcq_reports (mcq_id, exam_id, reporter_id, reason, details, is_auto_flagged)
    select
      mv.mcq_id,
      mv.exam_id,
      v_staff_id,
      'wrong_answer'::public.report_reason,
      pg_catalog.format(
        'Auto-flagged by psychometrics: %s attempts, p-value=%s (A=%s%%, B=%s%%, C=%s%%, D=%s%%; keyed=%s)',
        mv.attempts, mv.p_value, mv.pct_a, mv.pct_b, mv.pct_c, mv.pct_d, mv.correct_option
      ),
      true
    from private.mv_item_psychometrics mv
    where mv.suspect_wrong_key = true
      and not exists (
        select 1 from public.mcq_reports mr
         where mr.mcq_id = mv.mcq_id
           and mr.is_auto_flagged = true
      );
  end if;
end;
$$;

-- ============================================================================
-- 4. Register `pg_cron` Schedules (Safe Conditional Block — runs when `pg_cron` is enabled)
-- ============================================================================
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- Every minute: auto-submit expired Mocks & prune rate-limit buckets
    perform cron.schedule(
      'quiz_expire_stale_sessions',
      '* * * * *',
      'select private.expire_stale_sessions();'
    );

    -- Every 15 minutes: refresh analytics MVs concurrently & auto-flag suspect answer keys
    perform cron.schedule(
      'quiz_refresh_analytics_mvs',
      '*/15 * * * *',
      'select private.refresh_analytics_and_flag_items();'
    );
  end if;
end
$$;

commit;
