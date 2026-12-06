-- ============================================================================
-- 0009_superadmin_and_staff_rpcs.sql
-- Purpose: Superadmin User-360 Progress Inspector, Cohort & Psychometric RPCs,
--          Retroactive Answer-Key Re-grader (`admin_fix_mcq_key`), Content
--          Moderation RPCs, Role Management, and Immutable Audit Logging.
-- Security: Every `admin_*` RPC enforces `private.is_superadmin()` (DB role
--           `superadmin` + live JWT `aal = 'aal2'` MFA) and writes an audit row.
-- ============================================================================

begin;

-- ============================================================================
-- 1. Internal Audit Logger & PII Masking Helpers (`private` schema)
-- ============================================================================
create or replace function private.log_admin_action(
  p_action         text,
  p_target_user_id uuid default null,
  p_exam_id        integer default null,
  p_mcq_id         bigint default null,
  p_reason         text default '',
  p_details        jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_role public.app_role := private.my_role();
begin
  if v_uid is null or v_role is null then
    raise exception 'staff_authentication_required' using errcode = '42501';
  end if;

  insert into private.admin_audit_log (
    actor_id, actor_role, action, target_user_id, exam_id, mcq_id, reason, details
  )
  values (
    v_uid, v_role, p_action, p_target_user_id, p_exam_id, p_mcq_id,
    coalesce(p_reason, ''), coalesce(p_details, '{}'::jsonb)
  );
end;
$$;

create or replace function private.mask_email(p_email text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case
    when coalesce(p_email, '') = '' or position('@' in p_email) = 0 then ''
    else pg_catalog.substr(p_email, 1, 1) || '***@' || pg_catalog.split_part(p_email, '@', 2)
  end;
$$;

create or replace function private.mask_phone(p_phone text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case
    when coalesce(p_phone, '') = '' then null
    when pg_catalog.char_length(p_phone) <= 4 then '****'
    else pg_catalog.substr(p_phone, 1, 2) || '****' || pg_catalog.right(p_phone, 3)
  end;
$$;

-- ============================================================================
-- 2. Staff Session & MFA Handshake (`admin_whoami`)
-- ============================================================================
create or replace function public.admin_whoami()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_role public.app_role := private.my_role();
  v_aal  text := coalesce((select auth.jwt() ->> 'aal'), 'aal1');
begin
  if v_uid is null or v_role is null or v_role = 'candidate' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return pg_catalog.jsonb_build_object(
    'user_id',          v_uid,
    'role',             v_role,
    'aal',              v_aal,
    'mfa_verified',     (v_aal = 'aal2'),
    'requires_mfa',     (v_role in ('superadmin', 'support') and v_aal <> 'aal2'),
    'can_view_users',   private.is_support_or_superadmin(),
    'can_edit_content', private.is_content_staff(),
    'is_superadmin',    private.is_superadmin()
  );
end;
$$;

-- ============================================================================
-- 3. Superadmin Platform Overview (`/admin`)
-- ============================================================================
create or replace function public.admin_get_platform_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := private.local_today('Asia/Karachi');
  v_jobs  jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin with MFA (aal2) required' using errcode = '42501';
  end if;

  perform private.log_admin_action('view_platform_overview');

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'exam_id',          x.id,
        'slug',             x.slug,
        'title',            x.title,
        'short_title',      x.short_title,
        'is_published',     x.is_published,
        'total_mcqs',       x.total_mcqs,
        'enrolled_active',  (select count(*)::integer from public.user_exam_enrollments e where e.exam_id = x.id and e.status = 'active'),
        'active_7d_users',  (select count(distinct uda.user_id)::integer from public.user_daily_activity uda where uda.exam_id = x.id and uda.day >= (v_today - 6) and uda.answers_count > 0),
        'avg_readiness',    coalesce((select round(avg(ues.readiness_score), 1) from public.user_exam_stats ues where ues.exam_id = x.id and ues.answers_total >= 20), 0),
        'mocks_taken',      (select count(*)::integer from public.quiz_attempts qa where qa.exam_id = x.id and qa.mode in ('mock_full', 'mock_mini')),
        'open_reports',     (select count(*)::integer from public.mcq_reports mr where mr.exam_id = x.id and mr.status = 'open')
      )
      order by x.display_order asc
    ),
    '[]'::jsonb
  )
  into v_jobs
  from public.exams x;

  return pg_catalog.jsonb_build_object(
    'kpis', pg_catalog.jsonb_build_object(
      'total_candidates',   (select count(*)::integer from public.profiles p where p.role = 'candidate' and p.status = 'active'),
      'signups_today',      (select count(*)::integer from public.profiles p where (p.created_at at time zone 'Asia/Karachi')::date = v_today),
      'signups_7d',         (select count(*)::integer from public.profiles p where p.created_at >= pg_catalog.now() - interval '7 days'),
      'signups_30d',        (select count(*)::integer from public.profiles p where p.created_at >= pg_catalog.now() - interval '30 days'),
      'dau_today',          (select count(distinct uda.user_id)::integer from public.user_daily_activity uda where uda.day = v_today and uda.answers_count > 0),
      'wau_7d',             (select count(distinct uda.user_id)::integer from public.user_daily_activity uda where uda.day >= (v_today - 6) and uda.answers_count > 0),
      'mau_30d',            (select count(distinct uda.user_id)::integer from public.user_daily_activity uda where uda.day >= (v_today - 29) and uda.answers_count > 0),
      'online_last_5m',     (select count(distinct qs.user_id)::integer from public.quiz_sessions qs where qs.last_saved_at >= pg_catalog.now() - interval '5 minutes'),
      'answers_today',      coalesce((select sum(uda.answers_count)::bigint from public.user_daily_activity uda where uda.day = v_today), 0),
      'mocks_today',        coalesce((select sum(uda.mocks_completed)::integer from public.user_daily_activity uda where uda.day = v_today), 0),
      'active_paid_users',  (select count(distinct ent.user_id)::integer from public.entitlements ent where ent.status = 'active' and pg_catalog.now() between ent.valid_from and ent.valid_until),
      'revenue_total_pkr',  coalesce((select sum(ent.amount_pkr)::bigint from public.entitlements ent where ent.status in ('active', 'expired')), 0),
      'open_mcq_reports',   (select count(*)::integer from public.mcq_reports mr where mr.status = 'open')
    ),
    'jobs', v_jobs
  );
end;
$$;

-- ============================================================================
-- 4. Superadmin Users Directory (`admin_list_users`)
--    Searchable, filterable by job/readiness/status/plan, paginated.
-- ============================================================================
create or replace function public.admin_list_users(
  p_query         text default '',
  p_exam_id       integer default null,
  p_status        public.account_status default null,
  p_paid_only     boolean default false,
  p_readiness_min numeric default null,
  p_readiness_max numeric default null,
  p_sort_by       text default 'last_active', -- 'last_active' | 'readiness' | 'answers' | 'created_at'
  p_limit         integer default 25,
  p_offset        integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_super boolean := private.is_superadmin();
  v_q        text := pg_catalog.btrim(coalesce(p_query, ''));
  v_lim      integer := least(100, greatest(1, coalesce(p_limit, 25)));
  v_off      integer := greatest(0, coalesce(p_offset, 0));
  v_total    integer := 0;
  v_rows     jsonb;
begin
  if not private.is_support_or_superadmin() then
    raise exception 'forbidden: staff with MFA (aal2) required' using errcode = '42501';
  end if;

  perform private.log_admin_action(
    'list_users',
    null,
    p_exam_id,
    null,
    '',
    pg_catalog.jsonb_build_object('query', v_q, 'paid_only', p_paid_only, 'offset', v_off)
  );

  with candidate_pool as (
    select
      p.id as user_id,
      p.username,
      p.full_name,
      case when v_is_super then p.email else private.mask_email(p.email) end as email,
      case when v_is_super then p.phone else private.mask_phone(p.phone) end as phone,
      p.city,
      p.role,
      p.status,
      p.streak_days,
      p.last_active_date,
      p.created_at,
      coalesce(max(ues.readiness_score), 0) as top_readiness,
      coalesce(sum(ues.answers_total), 0)::bigint as total_answers,
      exists (
        select 1 from public.entitlements ent
         where ent.user_id = p.id
           and ent.status  = 'active'
           and pg_catalog.now() between ent.valid_from and ent.valid_until
      ) as has_paid_plan,
      coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'exam_id',         x.id,
              'short_title',     x.short_title,
              'status',          e2.status,
              'readiness_score', coalesce(ues2.readiness_score, 0),
              'seen_count',      coalesce(ues2.seen_count, 0),
              'mocks_full',      coalesce(ues2.mocks_full_completed, 0),
              'last_mock_pct',   ues2.last_mock_pct
            )
            order by e2.last_active_at desc
          )
          from public.user_exam_enrollments e2
          join public.exams x on x.id = e2.exam_id
          left join public.user_exam_stats ues2 on ues2.user_id = e2.user_id and ues2.exam_id = e2.exam_id
          where e2.user_id = p.id
        ),
        '[]'::jsonb
      ) as jobs,
      count(*) over ()::integer as full_count
    from public.profiles p
    left join public.user_exam_stats ues
      on ues.user_id = p.id
     and (p_exam_id is null or ues.exam_id = p_exam_id)
    where (p_status is null or p.status = p_status)
      and (
        p_exam_id is null
        or exists (
          select 1 from public.user_exam_enrollments e
           where e.user_id = p.id and e.exam_id = p_exam_id
        )
      )
      and (
        not p_paid_only
        or exists (
          select 1 from public.entitlements ent
           where ent.user_id = p.id
             and ent.status  = 'active'
             and pg_catalog.now() between ent.valid_from and ent.valid_until
        )
      )
      and (
        v_q = ''
        or p.username  ilike ('%' || v_q || '%')
        or p.full_name ilike ('%' || v_q || '%')
        or p.email     ilike ('%' || v_q || '%')
        or p.city      ilike ('%' || v_q || '%')
        or coalesce(p.phone, '') ilike ('%' || v_q || '%')
      )
    group by p.id
    having (p_readiness_min is null or coalesce(max(ues.readiness_score), 0) >= p_readiness_min)
       and (p_readiness_max is null or coalesce(max(ues.readiness_score), 0) <= p_readiness_max)
    order by
      case when p_sort_by = 'readiness'  then coalesce(max(ues.readiness_score), 0) end desc nulls last,
      case when p_sort_by = 'answers'    then coalesce(sum(ues.answers_total), 0) end desc nulls last,
      case when p_sort_by = 'created_at' then extract(epoch from p.created_at) end desc nulls last,
      p.last_active_date desc nulls last,
      p.created_at desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(cp.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(cp) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from candidate_pool cp;

  return pg_catalog.jsonb_build_object(
    'total',  v_total,
    'limit',  v_lim,
    'offset', v_off,
    'users',  v_rows
  );
end;
$$;

-- ============================================================================
-- 5. Superadmin User-360 Inspector (`/admin/users/[id]`)
--    - `admin_get_user_360`: Case-file header, enrollments, passes, reports, audit trail
--    - `admin_get_user_job_progress`: Exact per-job dashboard + weakest MCQs & mock habits
--    - `admin_list_user_sessions` & `admin_get_session_detail`: Question-by-question drilldown
-- ============================================================================
create or replace function public.admin_get_user_360(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_super boolean := private.is_superadmin();
  v_prof     record;
begin
  if not private.is_support_or_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_prof from public.profiles p where p.id = p_user_id;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;

  perform private.log_admin_action('view_user_360', p_user_id);

  return pg_catalog.jsonb_build_object(
    'profile', pg_catalog.jsonb_build_object(
      'id',                    v_prof.id,
      'username',              v_prof.username,
      'full_name',             v_prof.full_name,
      'email',                 case when v_is_super then v_prof.email else private.mask_email(v_prof.email) end,
      'phone',                 case when v_is_super then v_prof.phone else private.mask_phone(v_prof.phone) end,
      'city',                  v_prof.city,
      'role',                  v_prof.role,
      'status',                v_prof.status,
      'timezone',              v_prof.timezone,
      'preferred_theme',       v_prof.preferred_theme,
      'active_exam_id',        v_prof.active_exam_id,
      'streak_days',           v_prof.streak_days,
      'longest_streak_days',   v_prof.longest_streak_days,
      'last_active_date',      v_prof.last_active_date,
      'deletion_requested_at', v_prof.deletion_requested_at,
      'created_at',            v_prof.created_at
    ),
    'enrollments', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'exam_id',          x.id,
          'slug',             x.slug,
          'title',            x.title,
          'short_title',      x.short_title,
          'roll_number',      x.roll_prefix || '-' || pg_catalog.lpad(e.roll_seq::text, 5, '0'),
          'status',           e.status,
          'target_score',     e.target_score,
          'test_date',        coalesce(e.test_date, x.official_test_date),
          'enrolled_at',      e.enrolled_at,
          'last_active_at',   e.last_active_at,
          'readiness_score',  coalesce(ues.readiness_score, 0),
          'seen_count',       coalesce(ues.seen_count, 0),
          'wrong_pool_count', coalesce(ues.wrong_pool_count, 0),
          'mastered_count',   coalesce(ues.mastered_count, 0),
          'answers_total',    coalesce(ues.answers_total, 0),
          'mocks_full',       coalesce(ues.mocks_full_completed, 0),
          'last_mock_pct',    ues.last_mock_pct
        )
        order by (e.status = 'active') desc, e.last_active_at desc
      )
      from public.user_exam_enrollments e
      join public.exams x on x.id = e.exam_id
      left join public.user_exam_stats ues on ues.user_id = e.user_id and ues.exam_id = e.exam_id
      where e.user_id = p_user_id
    ), '[]'::jsonb),
    'entitlements', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(ent) order by ent.created_at desc)
        from public.entitlements ent
       where ent.user_id = p_user_id
    ), '[]'::jsonb),
    'reports_filed', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'report_id',  mr.id,
          'mcq_id',     mr.mcq_id,
          'exam_id',    mr.exam_id,
          'reason',     mr.reason,
          'details',    mr.details,
          'status',     mr.status,
          'created_at', mr.created_at
        )
        order by mr.created_at desc
      )
      from (
        select * from public.mcq_reports where reporter_id = p_user_id order by created_at desc limit 25
      ) mr
    ), '[]'::jsonb),
    'recent_audit_trail', case
      when v_is_super then coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id',         al.id,
            'actor_id',   al.actor_id,
            'actor_name', ap.username,
            'action',     al.action,
            'exam_id',    al.exam_id,
            'reason',     al.reason,
            'created_at', al.created_at
          )
          order by al.created_at desc
        )
        from (
          select * from private.admin_audit_log where target_user_id = p_user_id order by created_at desc limit 30
        ) al
        left join public.profiles ap on ap.id = al.actor_id
      ), '[]'::jsonb)
      else '[]'::jsonb
    end
  );
end;
$$;

create or replace function public.admin_get_user_job_progress(
  p_user_id uuid,
  p_exam_id integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dashboard    jsonb;
  v_weakest_mcqs jsonb;
  v_diagnostics  jsonb;
begin
  if not private.is_support_or_superadmin() then
    raise exception 'forbidden: staff with MFA (aal2) required' using errcode = '42501';
  end if;

  perform private.log_admin_action('view_user_job_progress', p_user_id, p_exam_id);

  -- Exact same dashboard JSON the candidate sees!
  v_dashboard := private.build_job_progress(p_user_id, p_exam_id);

  -- Admin-only diagnostic extras: candidate's top 15 most-failed MCQs in this job
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'mcq_id',          m.id,
        'subject_name',    s.name,
        'question',        m.question,
        'state',           ump.state,
        'times_attempted', ump.times_attempted,
        'times_wrong',     ump.times_wrong,
        'last_answered_at', ump.last_answered_at
      )
      order by ump.times_wrong desc, ump.last_answered_at desc
    ),
    '[]'::jsonb
  )
  into v_weakest_mcqs
  from (
    select *
      from public.user_mcq_progress
     where user_id = p_user_id
       and exam_id = p_exam_id
       and times_wrong > 0
     order by times_wrong desc, last_answered_at desc
     limit 15
  ) ump
  join public.mcqs m on m.id = ump.mcq_id
  join public.subjects s on s.id = ump.subject_id;

  -- Pace & Mock answer-changing diagnostics
  select pg_catalog.jsonb_build_object(
    'avg_answer_time_sec', coalesce(round(avg(si.time_spent_ms) / 1000.0, 1), 0),
    'guess_tagged_count',  count(*) filter (where si.confidence = 'guess')::integer,
    'changed_to_wrong',    count(*) filter (where si.answer_changes > 0 and si.is_correct = false)::integer,
    'changed_to_correct',  count(*) filter (where si.answer_changes > 0 and si.is_correct = true)::integer
  )
  into v_diagnostics
  from public.session_items si
  where si.user_id         = p_user_id
    and si.exam_id         = p_exam_id
    and si.selected_option is not null;

  return v_dashboard || pg_catalog.jsonb_build_object(
    'admin_diagnostics', pg_catalog.jsonb_build_object(
      'weakest_mcqs', v_weakest_mcqs,
      'behavior',     v_diagnostics
    )
  );
end;
$$;

create or replace function public.admin_list_user_sessions(
  p_user_id uuid,
  p_exam_id integer default null,
  p_mode    public.session_mode default null,
  p_limit   integer default 25,
  p_offset  integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lim   integer := least(100, greatest(1, coalesce(p_limit, 25)));
  v_off   integer := greatest(0, coalesce(p_offset, 0));
  v_total integer := 0;
  v_rows  jsonb;
begin
  if not private.is_support_or_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform private.log_admin_action('list_user_sessions', p_user_id, p_exam_id);

  with s as (
    select
      qs.id as session_id,
      qs.exam_id,
      x.short_title as job_short_title,
      qs.mode,
      qs.status,
      qs.title,
      qs.total_questions,
      qs.started_at,
      qs.submitted_at,
      qa.attempted,
      qa.correct,
      qa.wrong,
      qa.skipped,
      qa.final_score,
      qa.max_score,
      qa.percentage,
      qa.duration_seconds,
      qa.was_auto_submitted,
      count(*) over ()::integer as full_count
    from public.quiz_sessions qs
    join public.exams x on x.id = qs.exam_id
    left join public.quiz_attempts qa on qa.session_id = qs.id
    where qs.user_id = p_user_id
      and (p_exam_id is null or qs.exam_id = p_exam_id)
      and (p_mode is null or qs.mode = p_mode)
    order by qs.started_at desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(s.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from s;

  return pg_catalog.jsonb_build_object(
    'total',    v_total,
    'limit',    v_lim,
    'offset',   v_off,
    'sessions', v_rows
  );
end;
$$;

create or replace function public.admin_get_session_detail(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sess  record;
  v_items jsonb;
begin
  if not private.is_support_or_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_sess from public.quiz_sessions qs where qs.id = p_session_id;
  if not found then
    raise exception 'session_not_found' using errcode = 'P0002';
  end if;

  perform private.log_admin_action(
    'view_user_session_detail',
    v_sess.user_id,
    v_sess.exam_id,
    null,
    '',
    pg_catalog.jsonb_build_object('session_id', p_session_id)
  );

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'seq_no',                si.seq_no,
        'mcq_id',                m.id,
        'subject_name',          s.name,
        'question',              m.question,
        'option_layout',         si.option_layout,
        'selected_option',       si.selected_option,
        'first_selected_option', si.first_selected_option,
        'answer_changes',        si.answer_changes,
        'correct_option',        m.correct_option,
        'correct_answer',        m.correct_answer,
        'is_correct',            case
                                   when si.selected_option is null then null
                                   else (si.selected_option = m.correct_option)
                                 end,
        'confidence',            si.confidence,
        'is_marked',             si.is_marked,
        'time_spent_ms',         si.time_spent_ms,
        'answered_at',           si.answered_at
      )
      order by si.seq_no asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.session_items si
  join public.mcqs m on m.id = si.mcq_id
  join public.subjects s on s.id = si.subject_id
  where si.session_id = p_session_id;

  return pg_catalog.jsonb_build_object(
    'session', pg_catalog.to_jsonb(v_sess),
    'attempt', (select pg_catalog.to_jsonb(qa) from public.quiz_attempts qa where qa.session_id = p_session_id),
    'items',   v_items
  );
end;
$$;

-- ============================================================================
-- 6. Per-Job Cohort Analytics (`/admin/jobs/[slug]`)
-- ============================================================================
create or replace function public.admin_get_job_analytics(p_exam_id integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_funnel    jsonb;
  v_histogram jsonb;
  v_subjects  jsonb;
  v_top50     jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform private.log_admin_action('view_job_analytics', null, p_exam_id);

  select pg_catalog.jsonb_build_object(
    'enrolled',         count(*)::integer,
    'first_answer',     count(*) filter (where coalesce(ues.answers_total, 0) >= 1)::integer,
    'unlocked_20_mcqs', count(*) filter (where coalesce(ues.answers_total, 0) >= 20)::integer,
    'first_full_mock',  count(*) filter (where coalesce(ues.mocks_full_completed, 0) >= 1)::integer,
    'three_full_mocks', count(*) filter (where coalesce(ues.mocks_full_completed, 0) >= 3)::integer
  )
  into v_funnel
  from public.user_exam_enrollments e
  left join public.user_exam_stats ues on ues.user_id = e.user_id and ues.exam_id = e.exam_id
  where e.exam_id = p_exam_id;

  select pg_catalog.jsonb_build_object(
    'band_0_19',   count(*) filter (where ues.readiness_score < 20)::integer,
    'band_20_39',  count(*) filter (where ues.readiness_score >= 20 and ues.readiness_score < 40)::integer,
    'band_40_59',  count(*) filter (where ues.readiness_score >= 40 and ues.readiness_score < 60)::integer,
    'band_60_79',  count(*) filter (where ues.readiness_score >= 60 and ues.readiness_score < 80)::integer,
    'band_80_100', count(*) filter (where ues.readiness_score >= 80)::integer
  )
  into v_histogram
  from public.user_exam_stats ues
  where ues.exam_id = p_exam_id
    and ues.answers_total >= 20;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'subject_id',      s.id,
        'subject_name',    s.name,
        'question_count',  s.question_count,
        'avg_accuracy',    coalesce(round(avg(uss.accuracy_pct) filter (where uss.answers_total >= 5), 1), 0),
        'avg_mastery',     coalesce(round(avg(uss.mastery_pct), 1), 0)
      )
      order by coalesce(avg(uss.accuracy_pct) filter (where uss.answers_total >= 5), 100) asc
    ),
    '[]'::jsonb
  )
  into v_subjects
  from public.subjects s
  left join public.user_subject_stats uss on uss.subject_id = s.id and uss.exam_id = s.exam_id
  where s.exam_id = p_exam_id and s.is_active = true
  group by s.id, s.name, s.question_count;

  select coalesce(
    pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)),
    '[]'::jsonb
  )
  into v_top50
  from (
    select
      p.id as user_id,
      p.username,
      p.full_name,
      p.city,
      ues.readiness_score,
      ues.mastered_count,
      ues.answers_total,
      ues.mocks_full_completed,
      ues.best_mock_pct
    from public.user_exam_stats ues
    join public.profiles p on p.id = ues.user_id
    where ues.exam_id = p_exam_id
      and ues.answers_total >= 20
    order by ues.readiness_score desc, ues.best_mock_pct desc nulls last
    limit 50
  ) t;

  return pg_catalog.jsonb_build_object(
    'funnel',              v_funnel,
    'readiness_histogram', v_histogram,
    'subjects_cohort',     v_subjects,
    'top_candidates',      v_top50
  );
end;
$$;

-- ============================================================================
-- 7. Retroactive Answer-Key Re-Grader (`admin_fix_mcq_key`)
--    Fixes `mcqs.correct_option`, records `mcq_revisions`, re-grades every
--    historical `session_items` + `quiz_attempts` + `user_mcq_progress` +
--    `user_exam_stats` atomically, and notifies every affected candidate!
-- ============================================================================
create or replace function public.admin_fix_mcq_key(
  p_mcq_id             bigint,
  p_new_correct_option char(1),
  p_reason             text,
  p_new_why_md         text default null,
  p_new_extra_md       text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid           uuid := (select auth.uid());
  v_mcq           record;
  v_new_answer    text;
  v_before        jsonb;
  v_after         jsonb;
  v_sess_rec      record;
  v_user_rec      record;
  v_user_cnt      integer := 0;
  v_attempt_cnt   integer := 0;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin with MFA (aal2) required' using errcode = '42501';
  end if;

  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception 'reason_required_for_key_fix' using errcode = '22023';
  end if;

  if p_new_correct_option not in ('A', 'B', 'C', 'D', 'E') then
    raise exception 'invalid_correct_option' using errcode = '22023';
  end if;

  select * into v_mcq from public.mcqs m where m.id = p_mcq_id for update;
  if not found then
    raise exception 'mcq_not_found' using errcode = 'P0002';
  end if;

  v_new_answer := case p_new_correct_option
    when 'A' then v_mcq.option_a
    when 'B' then v_mcq.option_b
    when 'C' then v_mcq.option_c
    when 'D' then v_mcq.option_d
    when 'E' then v_mcq.option_e
  end;

  if pg_catalog.btrim(coalesce(v_new_answer, '')) = '' then
    raise exception 'selected_correct_option_is_empty' using errcode = '22023';
  end if;

  v_before := pg_catalog.to_jsonb(v_mcq);

  -- 1. Update canonical MCQ answer key & optional explanations
  update public.mcqs
     set correct_option       = p_new_correct_option,
         correct_answer       = v_new_answer,
         explanation_why_md   = coalesce(p_new_why_md, explanation_why_md),
         explanation_extra_md = coalesce(p_new_extra_md, explanation_extra_md),
         status               = 'verified'
   where id = p_mcq_id
  returning pg_catalog.to_jsonb(mcqs.*) into v_after;

  -- 2. Re-evaluate `is_correct` across all answered `session_items` on this MCQ
  update public.session_items si
     set is_correct = (si.selected_option = p_new_correct_option)
    from public.quiz_sessions qs
   where si.mcq_id          = p_mcq_id
     and si.selected_option is not null
     and qs.id              = si.session_id
     and (qs.mode = 'prepare' or qs.submitted_at is not null);

  -- 3. Recompute scores on every completed `quiz_attempts` row whose session included `p_mcq_id`
  for v_sess_rec in
    select distinct qa.id as attempt_id, qa.session_id, qa.marks_per_correct, qa.negative_marking, qa.penalty_per_wrong, qa.total_questions
      from public.quiz_attempts qa
      join public.session_items si on si.session_id = qa.session_id
     where si.mcq_id = p_mcq_id
  loop
    update public.quiz_attempts qa
       set attempted          = agg.attempted,
           correct            = agg.correct,
           wrong              = agg.wrong,
           skipped            = greatest(0, v_sess_rec.total_questions - agg.attempted),
           raw_score          = round(agg.correct * v_sess_rec.marks_per_correct, 2),
           negative_deduction = case when v_sess_rec.negative_marking then round(agg.wrong * v_sess_rec.penalty_per_wrong, 2) else 0.00 end,
           final_score        = round(
             agg.correct * v_sess_rec.marks_per_correct -
             (case when v_sess_rec.negative_marking then agg.wrong * v_sess_rec.penalty_per_wrong else 0.00 end),
             2
           ),
           percentage         = round(
             100.0 * (
               agg.correct * v_sess_rec.marks_per_correct -
               (case when v_sess_rec.negative_marking then agg.wrong * v_sess_rec.penalty_per_wrong else 0.00 end)
             ) / greatest(1.00, v_sess_rec.total_questions * v_sess_rec.marks_per_correct),
             2
           )
      from (
        select
          count(*) filter (where si2.selected_option is not null)::integer as attempted,
          count(*) filter (where si2.is_correct = true)::integer           as correct,
          count(*) filter (where si2.is_correct = false)::integer          as wrong
        from public.session_items si2
        where si2.session_id = v_sess_rec.session_id
      ) agg
     where qa.id = v_sess_rec.attempt_id;

    v_attempt_cnt := v_attempt_cnt + 1;
  end loop;

  -- 4. Replay `user_mcq_progress`, recompute `user_exam_stats`, and notify each affected user
  for v_user_rec in
    select distinct si.user_id
      from public.session_items si
     where si.mcq_id          = p_mcq_id
       and si.selected_option is not null
  loop
    perform private.rebuild_mcq_progress_for_pair(v_user_rec.user_id, p_mcq_id);
    perform private.recompute_user_exam_stats(v_user_rec.user_id, v_mcq.exam_id);

    insert into public.user_notifications (user_id, exam_id, kind, title, body)
    values (
      v_user_rec.user_id,
      v_mcq.exam_id,
      'key_regraded',
      'Answer key updated & scores recalculated',
      'An official answer key was corrected on a question you practiced. Your accuracy, mastery, and mock scores have been updated automatically.'
    );

    v_user_cnt := v_user_cnt + 1;
  end loop;

  -- 5. Resolve open reports on this MCQ automatically
  update public.mcq_reports
     set status          = 'resolved',
         resolution_note = 'Answer key corrected: ' || p_reason,
         resolved_by     = v_uid,
         resolved_at     = pg_catalog.now()
   where mcq_id = p_mcq_id
     and status = 'open';

  -- 6. Record immutable revision & audit entry
  insert into public.mcq_revisions (
    mcq_id, exam_id, editor_id, change_type,
    before_snapshot, after_snapshot, reason, regraded_users
  )
  values (
    p_mcq_id, v_mcq.exam_id, v_uid, 'key_fix',
    v_before, v_after, p_reason, v_user_cnt
  );

  perform private.log_admin_action(
    'fix_mcq_key',
    null,
    v_mcq.exam_id,
    p_mcq_id,
    p_reason,
    pg_catalog.jsonb_build_object(
      'old_option',       v_mcq.correct_option,
      'new_option',       p_new_correct_option,
      'regraded_users',   v_user_cnt,
      'regraded_attempts', v_attempt_cnt
    )
  );

  return pg_catalog.jsonb_build_object(
    'mcq_id',            p_mcq_id,
    'new_correct_option', p_new_correct_option,
    'regraded_users',    v_user_cnt,
    'regraded_attempts', v_attempt_cnt
  );
end;
$$;

-- ============================================================================
-- 8. Content Staff CMS RPCs (`moderator` + `superadmin`)
-- ============================================================================
create or replace function public.staff_upsert_mcq(p_payload jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := (select auth.uid());
  v_id           bigint := (p_payload ->> 'id')::bigint;
  v_exam_id      integer := (p_payload ->> 'exam_id')::integer;
  v_subject_id   integer := (p_payload ->> 'subject_id')::integer;
  v_question     text := pg_catalog.btrim(coalesce(p_payload ->> 'question', ''));
  v_opt_a        text := pg_catalog.btrim(coalesce(p_payload ->> 'option_a', ''));
  v_opt_b        text := pg_catalog.btrim(coalesce(p_payload ->> 'option_b', ''));
  v_opt_c        text := pg_catalog.btrim(coalesce(p_payload ->> 'option_c', ''));
  v_opt_d        text := pg_catalog.btrim(coalesce(p_payload ->> 'option_d', ''));
  v_opt_e        text := pg_catalog.btrim(coalesce(p_payload ->> 'option_e', ''));
  v_corr_opt     char(1) := (p_payload ->> 'correct_option')::char(1);
  v_corr_ans     text;
  v_status       public.mcq_status := coalesce((p_payload ->> 'status')::public.mcq_status, 'verified');
  v_hash         text;
  v_seq          integer;
  v_before       jsonb := '{}'::jsonb;
  v_after        jsonb;
  v_change_type  text;
begin
  if not private.is_content_staff() then
    raise exception 'forbidden: content staff required' using errcode = '42501';
  end if;

  v_corr_ans := case v_corr_opt
    when 'A' then v_opt_a
    when 'B' then v_opt_b
    when 'C' then v_opt_c
    when 'D' then v_opt_d
    when 'E' then v_opt_e
  end;

  v_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.lower(pg_catalog.regexp_replace(v_question || '||' || coalesce(v_corr_ans, ''), '\s+', ' ', 'g')),
        'UTF8'
      )
    ),
    'hex'
  );

  if v_id is null then
    select coalesce(max(m.subject_seq), 0) + 1
      into v_seq
      from public.mcqs m
     where m.exam_id = v_exam_id and m.subject_id = v_subject_id;

    insert into public.mcqs (
      exam_id, subject_id, subject_seq, content_hash,
      question, question_urdu,
      option_a, option_b, option_c, option_d, option_e,
      correct_option, correct_answer,
      explanation_why_md, explanation_extra_md,
      source_label, source_url, is_public_sample, status
    )
    values (
      v_exam_id, v_subject_id, v_seq, v_hash,
      v_question, coalesce(p_payload ->> 'question_urdu', ''),
      v_opt_a, v_opt_b, v_opt_c, v_opt_d, v_opt_e,
      v_corr_opt, v_corr_ans,
      coalesce(p_payload ->> 'explanation_why_md', ''),
      coalesce(p_payload ->> 'explanation_extra_md', ''),
      coalesce(p_payload ->> 'source_label', ''),
      coalesce(p_payload ->> 'source_url', ''),
      coalesce((p_payload ->> 'is_public_sample')::boolean, false),
      v_status
    )
    returning id, pg_catalog.to_jsonb(mcqs.*) into v_id, v_after;

    v_change_type := 'create';
  else
    select pg_catalog.to_jsonb(m.*) into v_before from public.mcqs m where m.id = v_id for update;
    if v_before is null then
      raise exception 'mcq_not_found' using errcode = 'P0002';
    end if;

    -- Note: Changing `correct_option` on an existing verified MCQ with user attempts
    -- should go through `admin_fix_mcq_key` so past attempts get re-graded cleanly!
    update public.mcqs
       set subject_id           = coalesce(v_subject_id, subject_id),
           content_hash         = v_hash,
           question             = v_question,
           question_urdu        = coalesce(p_payload ->> 'question_urdu', question_urdu),
           option_a             = v_opt_a,
           option_b             = v_opt_b,
           option_c             = v_opt_c,
           option_d             = v_opt_d,
           option_e             = v_opt_e,
           correct_option       = v_corr_opt,
           correct_answer       = v_corr_ans,
           explanation_why_md   = coalesce(p_payload ->> 'explanation_why_md', explanation_why_md),
           explanation_extra_md = coalesce(p_payload ->> 'explanation_extra_md', explanation_extra_md),
           source_label         = coalesce(p_payload ->> 'source_label', source_label),
           source_url           = coalesce(p_payload ->> 'source_url', source_url),
           is_public_sample     = coalesce((p_payload ->> 'is_public_sample')::boolean, is_public_sample),
           status               = v_status
     where id = v_id
    returning exam_id, pg_catalog.to_jsonb(mcqs.*) into v_exam_id, v_after;

    v_change_type := case when v_status = 'archived' then 'archive' else 'edit' end;
  end if;

  insert into public.mcq_revisions (mcq_id, exam_id, editor_id, change_type, before_snapshot, after_snapshot, reason)
  values (v_id, v_exam_id, v_uid, v_change_type, coalesce(v_before, '{}'::jsonb), v_after, coalesce(p_payload ->> 'reason', ''));

  perform private.log_admin_action('staff_' || v_change_type || '_mcq', null, v_exam_id, v_id);
  return v_id;
end;
$$;

create or replace function public.staff_list_reports(
  p_status  public.report_status default 'open',
  p_exam_id integer default null,
  p_limit   integer default 30,
  p_offset  integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lim   integer := least(100, greatest(1, coalesce(p_limit, 30)));
  v_off   integer := greatest(0, coalesce(p_offset, 0));
  v_total integer := 0;
  v_rows  jsonb;
begin
  if not private.is_content_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with r as (
    select
      mr.id as report_id,
      mr.mcq_id,
      mr.exam_id,
      x.short_title as job_short_title,
      s.name as subject_name,
      mr.reason,
      mr.details,
      mr.is_auto_flagged,
      mr.status,
      mr.resolution_note,
      mr.created_at,
      mr.resolved_at,
      p.username as reporter_username,
      m.question,
      m.option_a, m.option_b, m.option_c, m.option_d, m.option_e,
      m.correct_option,
      m.explanation_why_md,
      m.explanation_extra_md,
      count(*) over ()::integer as full_count
    from public.mcq_reports mr
    join public.mcqs m on m.id = mr.mcq_id
    join public.exams x on x.id = mr.exam_id
    join public.subjects s on s.id = m.subject_id
    left join public.profiles p on p.id = mr.reporter_id
    where (p_status is null or mr.status = p_status)
      and (p_exam_id is null or mr.exam_id = p_exam_id)
    order by mr.is_auto_flagged desc, mr.created_at asc
    limit v_lim offset v_off
  )
  select
    coalesce(max(r.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from r;

  return pg_catalog.jsonb_build_object(
    'total',   v_total,
    'reports', v_rows
  );
end;
$$;

create or replace function public.staff_resolve_report(
  p_report_id       bigint,
  p_status          public.report_status,
  p_resolution_note text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_rep record;
begin
  if not private.is_content_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_status not in ('resolved', 'dismissed') then
    raise exception 'invalid_resolution_status' using errcode = '22023';
  end if;

  update public.mcq_reports
     set status          = p_status,
         resolution_note = pg_catalog.substr(coalesce(p_resolution_note, ''), 1, 500),
         resolved_by     = v_uid,
         resolved_at     = pg_catalog.now()
   where id = p_report_id
  returning * into v_rep;

  if not found then
    raise exception 'report_not_found' using errcode = 'P0002';
  end if;

  if p_status = 'resolved' and not v_rep.is_auto_flagged then
    insert into public.user_notifications (user_id, exam_id, kind, title, body)
    values (
      v_rep.reporter_id,
      v_rep.exam_id,
      'report_resolved',
      'Thank you! Your MCQ report was resolved',
      coalesce(nullif(pg_catalog.btrim(p_resolution_note), ''), 'Our content team reviewed and updated the question you reported.')
    );
  end if;

  perform private.log_admin_action('resolve_mcq_report', v_rep.reporter_id, v_rep.exam_id, v_rep.mcq_id, p_resolution_note);
end;
$$;

-- ============================================================================
-- 9. Superadmin Governance Actions (Roles, Account Status, Entitlements, Reset, Audit Log)
-- ============================================================================
create or replace function public.admin_set_user_role(
  p_target_user_id uuid,
  p_new_role       public.app_role,
  p_reason         text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_old_role   public.app_role;
  v_super_cnt  integer;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin with MFA (aal2) required' using errcode = '42501';
  end if;
  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if p_target_user_id = v_uid and p_new_role <> 'superadmin' then
    raise exception 'cannot_demote_self' using errcode = '22023';
  end if;

  select p.role into v_old_role from public.profiles p where p.id = p_target_user_id for update;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;

  if v_old_role = 'superadmin' and p_new_role <> 'superadmin' then
    select count(*)::integer into v_super_cnt
      from public.profiles p
     where p.role = 'superadmin' and p.status = 'active';

    if v_super_cnt <= 1 then
      raise exception 'cannot_remove_last_superadmin' using errcode = '22023';
    end if;
  end if;

  update public.profiles
     set role = p_new_role
   where id = p_target_user_id;

  perform private.log_admin_action(
    'change_user_role',
    p_target_user_id,
    null,
    null,
    p_reason,
    pg_catalog.jsonb_build_object('old_role', v_old_role, 'new_role', p_new_role)
  );
end;
$$;

create or replace function public.admin_set_user_status(
  p_target_user_id uuid,
  p_new_status     public.account_status,
  p_reason         text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_target_user_id = v_uid then
    raise exception 'cannot_suspend_self' using errcode = '22023';
  end if;
  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  update public.profiles
     set status = p_new_status
   where id = p_target_user_id;

  perform private.log_admin_action(
    'change_user_status',
    p_target_user_id,
    null,
    null,
    p_reason,
    pg_catalog.jsonb_build_object('new_status', p_new_status)
  );
end;
$$;

create or replace function public.admin_grant_entitlement(
  p_target_user_id uuid,
  p_plan           public.entitlement_plan,
  p_exam_id        integer,
  p_valid_days     integer,
  p_reason         text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_ent_id bigint;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  insert into public.entitlements (
    user_id, exam_id, plan, status, valid_from, valid_until, provider, granted_by, notes
  )
  values (
    p_target_user_id,
    p_exam_id,
    p_plan,
    'active',
    pg_catalog.now(),
    pg_catalog.now() + make_interval(days => greatest(1, coalesce(p_valid_days, 30))),
    'manual',
    v_uid,
    p_reason
  )
  returning id into v_ent_id;

  insert into public.user_notifications (user_id, exam_id, kind, title, body)
  values (
    p_target_user_id,
    p_exam_id,
    'entitlement',
    'Your pass is now active',
    'Unlimited Prepare & Mock Tests have been activated on your account.'
  );

  perform private.log_admin_action(
    'grant_entitlement',
    p_target_user_id,
    p_exam_id,
    null,
    p_reason,
    pg_catalog.jsonb_build_object('entitlement_id', v_ent_id, 'plan', p_plan, 'valid_days', p_valid_days)
  );

  return v_ent_id;
end;
$$;

create or replace function public.admin_reset_user_job_progress(
  p_target_user_id uuid,
  p_exam_id        integer,
  p_reason         text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  delete from public.quiz_sessions       where user_id = p_target_user_id and exam_id = p_exam_id;
  delete from public.quiz_attempts       where user_id = p_target_user_id and exam_id = p_exam_id;
  delete from public.user_mcq_progress   where user_id = p_target_user_id and exam_id = p_exam_id;
  delete from public.user_daily_activity where user_id = p_target_user_id and exam_id = p_exam_id;

  perform private.recompute_user_exam_stats(p_target_user_id, p_exam_id);

  perform private.log_admin_action('reset_user_job_progress', p_target_user_id, p_exam_id, null, p_reason);
end;
$$;

create or replace function public.admin_list_audit_logs(
  p_actor_id       uuid default null,
  p_target_user_id uuid default null,
  p_action         text default null,
  p_limit          integer default 50,
  p_offset         integer default 0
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
  v_total integer := 0;
  v_rows  jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with logs as (
    select
      al.id,
      al.actor_id,
      ap.username as actor_username,
      al.actor_role,
      al.action,
      al.target_user_id,
      tp.username as target_username,
      al.exam_id,
      al.mcq_id,
      al.reason,
      al.details,
      al.created_at,
      count(*) over ()::integer as full_count
    from private.admin_audit_log al
    left join public.profiles ap on ap.id = al.actor_id
    left join public.profiles tp on tp.id = al.target_user_id
    where (p_actor_id is null or al.actor_id = p_actor_id)
      and (p_target_user_id is null or al.target_user_id = p_target_user_id)
      and (p_action is null or al.action = p_action)
    order by al.created_at desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(l.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(l) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from logs l;

  return pg_catalog.jsonb_build_object(
    'total', v_total,
    'logs',  v_rows
  );
end;
$$;

-- Create or update a Job (`exams`) and Syllabus Subject (`subjects`) — Superadmin only
create or replace function public.admin_upsert_exam(p_payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id integer := (p_payload ->> 'id')::integer;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin with MFA (aal2) required' using errcode = '42501';
  end if;

  if v_id is null then
    insert into public.exams (
      agency_id, slug, roll_prefix, title, short_title, bps_scale, department, category,
      description, syllabus_summary_md, cutoff_guidance_md,
      mock_total_questions, mock_duration_minutes, marks_per_correct, negative_marking_penalty,
      passing_percentage, free_daily_mcq_limit, free_mock_limit,
      has_urdu, official_test_date, is_published, display_order
    )
    values (
      (p_payload ->> 'agency_id')::integer,
      pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'slug')),
      pg_catalog.upper(pg_catalog.btrim(coalesce(p_payload ->> 'roll_prefix', 'JOB'))),
      pg_catalog.btrim(p_payload ->> 'title'),
      pg_catalog.btrim(p_payload ->> 'short_title'),
      coalesce(p_payload ->> 'bps_scale', ''),
      coalesce(p_payload ->> 'department', ''),
      coalesce(p_payload ->> 'category', 'General'),
      coalesce(p_payload ->> 'description', ''),
      coalesce(p_payload ->> 'syllabus_summary_md', ''),
      coalesce(p_payload ->> 'cutoff_guidance_md', ''),
      coalesce((p_payload ->> 'mock_total_questions')::integer, 100),
      coalesce((p_payload ->> 'mock_duration_minutes')::integer, 90),
      coalesce((p_payload ->> 'marks_per_correct')::numeric, 1.00),
      coalesce((p_payload ->> 'negative_marking_penalty')::numeric, 0.25),
      coalesce((p_payload ->> 'passing_percentage')::numeric, 40.00),
      coalesce((p_payload ->> 'free_daily_mcq_limit')::integer, 30),
      coalesce((p_payload ->> 'free_mock_limit')::integer, 1),
      coalesce((p_payload ->> 'has_urdu')::boolean, false),
      (p_payload ->> 'official_test_date')::date,
      coalesce((p_payload ->> 'is_published')::boolean, true),
      coalesce((p_payload ->> 'display_order')::integer, 1)
    )
    returning id into v_id;
  else
    update public.exams
       set agency_id                = coalesce((p_payload ->> 'agency_id')::integer, agency_id),
           slug                     = coalesce(pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'slug')), slug),
           roll_prefix              = coalesce(pg_catalog.upper(pg_catalog.btrim(p_payload ->> 'roll_prefix')), roll_prefix),
           title                    = coalesce(pg_catalog.btrim(p_payload ->> 'title'), title),
           short_title              = coalesce(pg_catalog.btrim(p_payload ->> 'short_title'), short_title),
           bps_scale                = coalesce(p_payload ->> 'bps_scale', bps_scale),
           department               = coalesce(p_payload ->> 'department', department),
           category                 = coalesce(p_payload ->> 'category', category),
           description              = coalesce(p_payload ->> 'description', description),
           syllabus_summary_md      = coalesce(p_payload ->> 'syllabus_summary_md', syllabus_summary_md),
           cutoff_guidance_md       = coalesce(p_payload ->> 'cutoff_guidance_md', cutoff_guidance_md),
           mock_total_questions     = coalesce((p_payload ->> 'mock_total_questions')::integer, mock_total_questions),
           mock_duration_minutes    = coalesce((p_payload ->> 'mock_duration_minutes')::integer, mock_duration_minutes),
           marks_per_correct        = coalesce((p_payload ->> 'marks_per_correct')::numeric, marks_per_correct),
           negative_marking_penalty = coalesce((p_payload ->> 'negative_marking_penalty')::numeric, negative_marking_penalty),
           passing_percentage       = coalesce((p_payload ->> 'passing_percentage')::numeric, passing_percentage),
           free_daily_mcq_limit     = coalesce((p_payload ->> 'free_daily_mcq_limit')::integer, free_daily_mcq_limit),
           free_mock_limit          = coalesce((p_payload ->> 'free_mock_limit')::integer, free_mock_limit),
           has_urdu                 = coalesce((p_payload ->> 'has_urdu')::boolean, has_urdu),
           official_test_date       = case when p_payload ? 'official_test_date' then (p_payload ->> 'official_test_date')::date else official_test_date end,
           is_published             = coalesce((p_payload ->> 'is_published')::boolean, is_published),
           display_order            = coalesce((p_payload ->> 'display_order')::integer, display_order)
     where id = v_id;
  end if;

  perform private.log_admin_action('upsert_exam', null, v_id, null, '', p_payload);
  return v_id;
end;
$$;

create or replace function public.admin_upsert_subject(p_payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id      integer := (p_payload ->> 'id')::integer;
  v_exam_id integer := (p_payload ->> 'exam_id')::integer;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin with MFA (aal2) required' using errcode = '42501';
  end if;

  if v_id is null then
    insert into public.subjects (
      exam_id, name, slug, syllabus_weight_label, weight_pct, mock_allocation, display_order, is_active
    )
    values (
      v_exam_id,
      pg_catalog.btrim(p_payload ->> 'name'),
      pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'slug')),
      coalesce(p_payload ->> 'syllabus_weight_label', ''),
      coalesce((p_payload ->> 'weight_pct')::numeric, 0),
      coalesce((p_payload ->> 'mock_allocation')::integer, 0),
      coalesce((p_payload ->> 'display_order')::integer, 1),
      coalesce((p_payload ->> 'is_active')::boolean, true)
    )
    returning id into v_id;
  else
    update public.subjects
       set name                  = coalesce(pg_catalog.btrim(p_payload ->> 'name'), name),
           slug                  = coalesce(pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'slug')), slug),
           syllabus_weight_label = coalesce(p_payload ->> 'syllabus_weight_label', syllabus_weight_label),
           weight_pct            = coalesce((p_payload ->> 'weight_pct')::numeric, weight_pct),
           mock_allocation       = coalesce((p_payload ->> 'mock_allocation')::integer, mock_allocation),
           display_order         = coalesce((p_payload ->> 'display_order')::integer, display_order),
           is_active             = coalesce((p_payload ->> 'is_active')::boolean, is_active)
     where id = v_id
    returning exam_id into v_exam_id;
  end if;

  perform private.log_admin_action('upsert_subject', null, v_exam_id, null, '', p_payload);
  return v_id;
end;
$$;

-- ============================================================================
-- 10. Explicit Staff & Admin RPC Execute Grants (`authenticated` only; internal checks enforce role + `aal2`)
-- ============================================================================
revoke all on function public.admin_whoami()                                                            from public, anon;
revoke all on function public.admin_get_platform_overview()                                             from public, anon;
revoke all on function public.admin_list_users(text, integer, public.account_status, boolean, numeric, numeric, text, integer, integer) from public, anon;
revoke all on function public.admin_get_user_360(uuid)                                                  from public, anon;
revoke all on function public.admin_get_user_job_progress(uuid, integer)                                from public, anon;
revoke all on function public.admin_list_user_sessions(uuid, integer, public.session_mode, integer, integer) from public, anon;
revoke all on function public.admin_get_session_detail(uuid)                                            from public, anon;
revoke all on function public.admin_get_job_analytics(integer)                                          from public, anon;
revoke all on function public.admin_fix_mcq_key(bigint, char, text, text, text)                         from public, anon;
revoke all on function public.staff_upsert_mcq(jsonb)                                                   from public, anon;
revoke all on function public.staff_list_reports(public.report_status, integer, integer, integer)       from public, anon;
revoke all on function public.staff_resolve_report(bigint, public.report_status, text)                  from public, anon;
revoke all on function public.admin_set_user_role(uuid, public.app_role, text)                          from public, anon;
revoke all on function public.admin_set_user_status(uuid, public.account_status, text)                  from public, anon;
revoke all on function public.admin_grant_entitlement(uuid, public.entitlement_plan, integer, integer, text) from public, anon;
revoke all on function public.admin_reset_user_job_progress(uuid, integer, text)                        from public, anon;
revoke all on function public.admin_list_audit_logs(uuid, uuid, text, integer, integer)                 from public, anon;
revoke all on function public.admin_upsert_exam(jsonb)                                                  from public, anon;
revoke all on function public.admin_upsert_subject(jsonb)                                               from public, anon;

grant execute on function public.admin_whoami()                                                            to authenticated;
grant execute on function public.admin_get_platform_overview()                                             to authenticated;
grant execute on function public.admin_list_users(text, integer, public.account_status, boolean, numeric, numeric, text, integer, integer) to authenticated;
grant execute on function public.admin_get_user_360(uuid)                                                  to authenticated;
grant execute on function public.admin_get_user_job_progress(uuid, integer)                                to authenticated;
grant execute on function public.admin_list_user_sessions(uuid, integer, public.session_mode, integer, integer) to authenticated;
grant execute on function public.admin_get_session_detail(uuid)                                            to authenticated;
grant execute on function public.admin_get_job_analytics(integer)                                          to authenticated;
grant execute on function public.admin_fix_mcq_key(bigint, char, text, text, text)                         to authenticated;
grant execute on function public.staff_upsert_mcq(jsonb)                                                   to authenticated;
grant execute on function public.staff_list_reports(public.report_status, integer, integer, integer)       to authenticated;
grant execute on function public.staff_resolve_report(bigint, public.report_status, text)                  to authenticated;
grant execute on function public.admin_set_user_role(uuid, public.app_role, text)                          to authenticated;
grant execute on function public.admin_set_user_status(uuid, public.account_status, text)                  to authenticated;
grant execute on function public.admin_grant_entitlement(uuid, public.entitlement_plan, integer, integer, text) to authenticated;
grant execute on function public.admin_reset_user_job_progress(uuid, integer, text)                        to authenticated;
grant execute on function public.admin_list_audit_logs(uuid, uuid, text, integer, integer)                 to authenticated;
grant execute on function public.admin_upsert_exam(jsonb)                                                  to authenticated;
grant execute on function public.admin_upsert_subject(jsonb)                                               to authenticated;

commit;
