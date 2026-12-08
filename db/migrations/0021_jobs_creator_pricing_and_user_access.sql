-- ============================================================================
-- 0021_jobs_creator_pricing_and_user_access.sql
-- Purpose: 1. Add Job employment details & access pricing on `public.exams`:
--             `employment_type` (permanent/contract), `contract_duration`,
--             `apply_url`, and `access_price_pkr` (0 = Open Free Access).
--          2. Support Free-Text Agency lookup & auto-creation inside
--             `admin_upsert_exam`.
--          3. Track `access_kind` (`paid` | `free_grant` | `scholarship`) on
--             `public.entitlements`, unlock zero-price jobs automatically, add
--             `admin_provision_user_access`, `admin_grant_access_bundle`, and
--             `admin_revoke_entitlement`.
--          4. Add `staff_bulk_import_mcqs` and `staff_upsert_job_announcement`
--             for the unified `/admin/jobs/[slug]` Job Studio.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Extend `public.exams` & Backfill Existing Seeded Exams Cleanly
-- ----------------------------------------------------------------------------
do $$
declare
  v_had_price boolean;
begin
  select exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name   = 'exams'
       and column_name  = 'access_price_pkr'
  ) into v_had_price;

  alter table public.exams
    add column if not exists employment_type text not null default 'permanent'
      check (employment_type in ('permanent', 'contract')),
    add column if not exists contract_duration text not null default ''
      check (pg_catalog.char_length(contract_duration) <= 80),
    add column if not exists apply_url text not null default ''
      check (apply_url = '' or apply_url ~* '^https?://'),
    add column if not exists access_price_pkr integer not null default 0
      check (access_price_pkr >= 0);

  if not v_had_price then
    -- Keep existing seeded tracks (`free_daily_mcq_limit > 0` / `free_mock_limit > 0`) at 1000 PKR
    -- so free-tier limits remain testable until changed in Job Studio Config.
    update public.exams
       set access_price_pkr = 1000
     where access_price_pkr = 0
       and (free_daily_mcq_limit > 0 or free_mock_limit > 0);
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Extend `public.entitlements` with `access_kind` & Update Access Check
-- ----------------------------------------------------------------------------
alter table public.entitlements
  add column if not exists access_kind text not null default 'paid'
    check (access_kind in ('paid', 'free_grant', 'scholarship'));

-- Treat zero-price jobs (`access_price_pkr = 0`) as automatically unlocked,
-- or active `entitlements` rows (paid OR complimentary free_grant).
create or replace function private.has_paid_entitlement(p_user_id uuid, p_exam_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1
        from public.exams x
       where x.id = p_exam_id
         and x.access_price_pkr = 0
    )
    or exists (
      select 1
        from public.entitlements ent
       where ent.user_id = p_user_id
         and ent.status  = 'active'
         and pg_catalog.now() between ent.valid_from and ent.valid_until
         and (ent.exam_id is null or ent.exam_id = p_exam_id)
    );
$$;

-- ----------------------------------------------------------------------------
-- 3. Update Platform Overview, Catalog & Job Context Read RPCs
-- ----------------------------------------------------------------------------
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
        'employment_type',  x.employment_type,
        'access_price_pkr', x.access_price_pkr,
        'total_mcqs',       x.total_mcqs,
        'enrolled_active',  (select count(*)::integer from public.user_exam_enrollments e where e.exam_id = x.id and e.status = 'active'),
        'active_7d_users',  (select count(distinct uda.user_id)::integer from public.user_daily_activity uda where uda.exam_id = x.id and uda.day >= (v_today - 6) and uda.answers_count > 0),
        'avg_readiness',    coalesce((select round(avg(ues.readiness_score), 1) from public.user_exam_stats ues where ues.exam_id = x.id and ues.answers_total >= 20), 0),
        'mocks_taken',      (select count(*)::integer from public.quiz_attempts qa where qa.exam_id = x.id and qa.mode in ('mock_full', 'mock_mini')),
        'open_reports',     (select count(*)::integer from public.mcq_reports mr where mr.exam_id = x.id and mr.status = 'open')
      )
      order by x.display_order asc, x.id desc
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
      'active_paid_users',  (select count(distinct ent.user_id)::integer from public.entitlements ent where ent.status = 'active' and ent.access_kind = 'paid' and pg_catalog.now() between ent.valid_from and ent.valid_until),
      'active_free_grants', (select count(distinct ent.user_id)::integer from public.entitlements ent where ent.status = 'active' and ent.access_kind in ('free_grant', 'scholarship') and pg_catalog.now() between ent.valid_from and ent.valid_until),
      'revenue_total_pkr',  coalesce((select sum(ent.amount_pkr)::bigint from public.entitlements ent where ent.status in ('active', 'expired') and ent.access_kind = 'paid'), 0),
      'open_mcq_reports',   (select count(*)::integer from public.mcq_reports mr where mr.status = 'open')
    ),
    'jobs', v_jobs
  );
end;
$$;

create or replace function public.staff_list_exams_and_subjects()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_content_staff() then
    raise exception 'forbidden: content staff required' using errcode = '42501';
  end if;

  return pg_catalog.jsonb_build_object(
    'agencies', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(a) order by a.display_order asc, a.id asc)
        from public.agencies a
    ), '[]'::jsonb),
    'exams', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(x) || pg_catalog.jsonb_build_object(
          'agency_short', ag.short_name,
          'agency_name',  ag.name,
          'theme_accent', ag.theme_accent,
          'subjects', coalesce((
            select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) order by s.display_order asc, s.id asc)
              from public.subjects s
             where s.exam_id = x.id
          ), '[]'::jsonb),
          'announcements', coalesce((
            select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(ja) order by ja.published_at desc, ja.id desc)
              from public.job_announcements ja
             where ja.exam_id = x.id
          ), '[]'::jsonb)
        )
        order by x.display_order asc, x.id asc
      )
      from public.exams x
      join public.agencies ag on ag.id = x.agency_id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.get_my_jobs()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_tz    text;
  v_today date;
  v_res   jsonb;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select p.timezone into v_tz from public.profiles p where p.id = v_uid;
  v_today := private.local_today(v_tz);

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'exam_id',           x.id,
        'slug',              x.slug,
        'title',             x.title,
        'short_title',       x.short_title,
        'bps_scale',         x.bps_scale,
        'employment_type',   x.employment_type,
        'contract_duration', x.contract_duration,
        'apply_url',         x.apply_url,
        'access_price_pkr',  x.access_price_pkr,
        'agency_short',      ag.short_name,
        'theme_accent',      ag.theme_accent,
        'roll_number',       x.roll_prefix || '-' || pg_catalog.lpad(e.roll_seq::text, 5, '0'),
        'status',            e.status,
        'target_score',      e.target_score,
        'test_date',         coalesce(e.test_date, x.official_test_date),
        'days_left',         case
                               when coalesce(e.test_date, x.official_test_date) is not null
                               then (coalesce(e.test_date, x.official_test_date) - v_today)
                               else null
                             end,
        'total_mcqs',        x.total_mcqs,
        'seen_count',        coalesce(ues.seen_count, 0),
        'wrong_pool_count',  coalesce(ues.wrong_pool_count, 0),
        'due_review_count',  coalesce(ues.due_review_count, 0),
        'readiness_score',   coalesce(ues.readiness_score, 0),
        'last_mock_pct',     ues.last_mock_pct,
        'job_streak_days',   coalesce(ues.job_streak_days, 0),
        'last_active_at',    e.last_active_at,
        'has_paid_pass',     private.has_paid_entitlement(v_uid, x.id)
      )
      order by (e.status = 'active') desc, e.last_active_at desc
    ),
    '[]'::jsonb
  )
  into v_res
  from public.user_exam_enrollments e
  join public.exams x on x.id = e.exam_id
  join public.agencies ag on ag.id = x.agency_id
  left join public.user_exam_stats ues
    on ues.user_id = e.user_id and ues.exam_id = e.exam_id
  where e.user_id = v_uid;

  return v_res;
end;
$$;

create or replace function private.build_job_progress(
  p_user_id uuid,
  p_exam_id integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_exam        record;
  v_enroll      record;
  v_stats       record;
  v_tz          text;
  v_today       date;
  v_eff_date    date;
  v_days_left   integer;
  v_unseen      integer;
  v_acc_7d      numeric(5,2);
  v_subjects    jsonb;
  v_mocks       jsonb;
  v_heatmap     jsonb;
  v_active_prep jsonb;
  v_band        text;
begin
  select
    x.id, x.slug, x.title, x.short_title, x.bps_scale, x.roll_prefix,
    x.employment_type, x.contract_duration, x.apply_url, x.access_price_pkr,
    x.total_mcqs, x.mock_total_questions, x.mock_duration_minutes,
    x.negative_marking_penalty, x.passing_percentage, x.official_test_date,
    ag.short_name as agency_short, ag.theme_accent
  into v_exam
  from public.exams x
  join public.agencies ag on ag.id = x.agency_id
  where x.id = p_exam_id;

  if not found then
    raise exception 'job_not_found' using errcode = 'P0002';
  end if;

  select *
    into v_enroll
    from public.user_exam_enrollments e
   where e.user_id = p_user_id
     and e.exam_id = p_exam_id;

  if not found then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  select *
    into v_stats
    from public.user_exam_stats ues
   where ues.user_id = p_user_id
     and ues.exam_id = p_exam_id;

  select p.timezone into v_tz from public.profiles p where p.id = p_user_id;
  v_today    := private.local_today(v_tz);
  v_eff_date := coalesce(v_enroll.test_date, v_exam.official_test_date);
  v_days_left := case when v_eff_date is not null then (v_eff_date - v_today) else null end;
  v_unseen   := greatest(0, coalesce(v_exam.total_mcqs, 0) - coalesce(v_stats.seen_count, 0));

  v_band := case
    when coalesce(v_stats.answers_total, 0) < 20 then 'Locked'
    when coalesce(v_stats.readiness_score, 0) >= 80 then 'Exam Ready'
    when coalesce(v_stats.readiness_score, 0) >= 60 then 'Building'
    when coalesce(v_stats.readiness_score, 0) >= 40 then 'Developing'
    else 'Early Stage'
  end;

  select coalesce(round(sum(uda.answers_correct) * 100.0 / nullif(sum(uda.answers_count), 0), 2), 0)
    into v_acc_7d
    from public.user_daily_activity uda
   where uda.user_id = p_user_id
     and uda.exam_id = p_exam_id
     and uda.day >= (v_today - 6);

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'subject_id',       s.id,
        'subject_name',     s.name,
        'slug',             s.slug,
        'weight_pct',       s.weight_pct,
        'question_count',   s.question_count,
        'seen_count',       coalesce(uss.seen_count, 0),
        'correct1_count',   coalesce(uss.correct1_count, 0),
        'wrong_pool_count', coalesce(uss.wrong_pool_count, 0),
        'mastered_count',   coalesce(uss.mastered_count, 0),
        'answers_total',    coalesce(uss.answers_total, 0),
        'answers_correct',  coalesce(uss.answers_correct, 0),
        'mastery_pct',      coalesce(uss.mastery_pct, 0),
        'accuracy_pct',     coalesce(uss.accuracy_pct, 0)
      )
      order by coalesce(uss.mastery_pct, 0) asc, s.display_order asc
    ),
    '[]'::jsonb
  )
  into v_subjects
  from public.subjects s
  left join public.user_subject_stats uss
    on uss.user_id = p_user_id
   and uss.exam_id = p_exam_id
   and uss.subject_id = s.id
  where s.exam_id = p_exam_id
    and s.is_active = true;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'session_id',  qa.session_id,
        'title',       qa.title,
        'mode',        qa.mode,
        'percentage',  qa.percentage,
        'final_score', qa.final_score,
        'max_score',   qa.max_score,
        'correct',     qa.correct,
        'wrong',       qa.wrong,
        'skipped',     qa.skipped,
        'created_at',  qa.created_at
      )
      order by qa.created_at asc
    ),
    '[]'::jsonb
  )
  into v_mocks
  from (
    select *
      from public.quiz_attempts qa
     where qa.user_id = p_user_id
       and qa.exam_id = p_exam_id
     order by qa.created_at desc
     limit 15
  ) qa;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'day',             uda.day,
        'answers_count',   uda.answers_count,
        'answers_correct', uda.answers_correct,
        'study_seconds',   uda.study_seconds
      )
      order by uda.day asc
    ),
    '[]'::jsonb
  )
  into v_heatmap
  from public.user_daily_activity uda
  where uda.user_id = p_user_id
    and uda.exam_id = p_exam_id
    and uda.day >= (v_today - 83);

  select pg_catalog.jsonb_build_object(
    'session_id',      qs.id,
    'title',           qs.title,
    'total_questions', qs.total_questions,
    'answered_count',  (select count(*) from public.session_items si
                         where si.session_id = qs.id and si.selected_option is not null),
    'current_seq_no',  qs.current_seq_no,
    'started_at',      qs.started_at
  )
  into v_active_prep
  from public.quiz_sessions qs
  where qs.user_id = p_user_id
    and qs.exam_id = p_exam_id
    and qs.mode    = 'prepare'
    and qs.status  = 'active'
  order by qs.started_at desc
  limit 1;

  return pg_catalog.jsonb_build_object(
    'job', pg_catalog.jsonb_build_object(
      'exam_id',                  v_exam.id,
      'slug',                     v_exam.slug,
      'title',                    v_exam.title,
      'short_title',              v_exam.short_title,
      'bps_scale',                v_exam.bps_scale,
      'employment_type',          v_exam.employment_type,
      'contract_duration',        v_exam.contract_duration,
      'apply_url',                v_exam.apply_url,
      'access_price_pkr',         v_exam.access_price_pkr,
      'agency_short',             v_exam.agency_short,
      'theme_accent',             v_exam.theme_accent,
      'roll_number',              v_exam.roll_prefix || '-' || pg_catalog.lpad(v_enroll.roll_seq::text, 5, '0'),
      'total_mcqs',               v_exam.total_mcqs,
      'mock_total_questions',     v_exam.mock_total_questions,
      'mock_duration_minutes',    v_exam.mock_duration_minutes,
      'negative_marking_penalty', v_exam.negative_marking_penalty,
      'passing_percentage',       v_exam.passing_percentage
    ),
    'enrollment', pg_catalog.jsonb_build_object(
      'status',           v_enroll.status,
      'target_score',     v_enroll.target_score,
      'daily_goal_mcqs',  v_enroll.daily_goal_mcqs,
      'test_date',        v_eff_date,
      'days_left',        v_days_left,
      'daily_pace_needed', case
        when v_days_left is not null and v_days_left > 0 then ceil(v_unseen::numeric / v_days_left)::integer
        else null
      end,
      'prepare_defaults', v_enroll.prepare_defaults,
      'has_paid_pass',    private.has_paid_entitlement(p_user_id, p_exam_id)
    ),
    'readiness', pg_catalog.jsonb_build_object(
      'score',                coalesce(v_stats.readiness_score, 0),
      'band',                 v_band,
      'is_unlocked',          coalesce(v_stats.answers_total, 0) >= 20,
      'has_full_mock',        coalesce(v_stats.mocks_full_completed, 0) > 0,
      'formula_breakdown', pg_catalog.jsonb_build_object(
        'mastery_weighted_pct', coalesce(v_stats.mastery_weighted_pct, 0),
        'mock_avg_last3_pct',   v_stats.mock_avg_last3_pct,
        'recent_accuracy_pct',  coalesce(v_stats.recent_accuracy_pct, 0)
      )
    ),
    'coverage', pg_catalog.jsonb_build_object(
      'total_mcqs',       v_exam.total_mcqs,
      'seen_count',       coalesce(v_stats.seen_count, 0),
      'unseen_count',     v_unseen,
      'correct1_count',   coalesce(v_stats.correct1_count, 0),
      'wrong_pool_count', coalesce(v_stats.wrong_pool_count, 0),
      'mastered_count',   coalesce(v_stats.mastered_count, 0),
      'bookmarked_count', coalesce(v_stats.bookmarked_count, 0),
      'due_review_count', coalesce(v_stats.due_review_count, 0),
      'coverage_pct',     round(100.0 * coalesce(v_stats.seen_count, 0) / greatest(1, v_exam.total_mcqs), 1)
    ),
    'accuracy', pg_catalog.jsonb_build_object(
      'overall_pct', case
        when coalesce(v_stats.answers_total, 0) > 0 then
          round(100.0 * v_stats.answers_correct / v_stats.answers_total, 2)
        else 0
      end,
      'last_7d_pct',     v_acc_7d,
      'recent_200_pct',  coalesce(v_stats.recent_accuracy_pct, 0),
      'answers_total',   coalesce(v_stats.answers_total, 0),
      'answers_correct', coalesce(v_stats.answers_correct, 0)
    ),
    'activity', pg_catalog.jsonb_build_object(
      'job_streak_days',            coalesce(v_stats.job_streak_days, 0),
      'study_seconds',              coalesce(v_stats.study_seconds, 0),
      'answers_total',              coalesce(v_stats.answers_total, 0),
      'answers_today',              coalesce((select uda.answers_count from public.user_daily_activity uda where uda.user_id = p_user_id and uda.exam_id = p_exam_id and uda.day = v_today), 0),
      'mocks_full_completed',       coalesce(v_stats.mocks_full_completed, 0),
      'mocks_mini_completed',       coalesce(v_stats.mocks_mini_completed, 0),
      'best_mock_pct',              v_stats.best_mock_pct,
      'last_mock_pct',              v_stats.last_mock_pct,
      'worst_mock_pct',             v_stats.worst_mock_pct,
      'avg_time_per_answer_sec',    coalesce(v_stats.avg_time_per_answer_sec, 0)
    ),
    'subjects',               v_subjects,
    'mock_history',           v_mocks,
    'heatmap_84d',            v_heatmap,
    'active_prepare_session', v_active_prep
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Superadmin RPC: `admin_upsert_exam` with Free-Text Agency & New Columns
-- ----------------------------------------------------------------------------
create or replace function private.resolve_or_create_agency(p_agency_text text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_raw      text := pg_catalog.btrim(coalesce(p_agency_text, ''));
  v_slug     text;
  v_short    text;
  v_agency   integer;
  v_cnt      integer := 0;
  v_accent   text;
begin
  if v_raw = '' then
    raise exception 'agency_name_required' using errcode = '22023';
  end if;

  v_slug := pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.lower(v_raw), '[^a-z0-9]+', '-', 'g'), '-');
  if v_slug = '' then
    v_slug := 'agency';
  end if;

  select a.id
    into v_agency
    from public.agencies a
   where pg_catalog.lower(a.short_name) = pg_catalog.lower(v_raw)
      or pg_catalog.lower(a.name) = pg_catalog.lower(v_raw)
      or a.slug = v_slug
   limit 1;

  if v_agency is not null then
    return v_agency;
  end if;

  -- Short code: if <= 14 chars, uppercase input; else uppercase first 14 alnum/word initials
  if pg_catalog.char_length(v_raw) <= 14 then
    v_short := pg_catalog.upper(v_raw);
  else
    v_short := pg_catalog.upper(pg_catalog.substr(pg_catalog.regexp_replace(v_raw, '[^A-Za-z0-9 ]', '', 'g'), 1, 14));
  end if;

  select count(*)::integer into v_cnt from public.agencies;
  v_accent := case (v_cnt % 4)
    when 0 then 'lapis'
    when 1 then 'firoza'
    when 2 then 'sabz'
    else 'turmeric'
  end;

  insert into public.agencies (slug, name, short_name, theme_accent, display_order)
  values (v_slug, v_raw, v_short, v_accent, v_cnt + 1)
  on conflict (slug) do update set name = public.agencies.name
  returning id into v_agency;

  return v_agency;
end;
$$;

create or replace function public.admin_upsert_exam(p_payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id            integer := (p_payload ->> 'id')::integer;
  v_agency_id     integer := (p_payload ->> 'agency_id')::integer;
  v_agency_text   text    := pg_catalog.btrim(coalesce(p_payload ->> 'agency_name', p_payload ->> 'agency_text', ''));
  v_emp_type      text    := coalesce(nullif(pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'employment_type')), ''), 'permanent');
  v_contract_dur  text    := pg_catalog.btrim(coalesce(p_payload ->> 'contract_duration', ''));
  v_apply_url     text    := pg_catalog.btrim(coalesce(p_payload ->> 'apply_url', ''));
  v_price_pkr     integer := coalesce((p_payload ->> 'access_price_pkr')::integer, 0);
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin required' using errcode = '42501';
  end if;

  if v_emp_type not in ('permanent', 'contract') then
    raise exception 'invalid_employment_type' using errcode = '22023';
  end if;
  if v_emp_type = 'permanent' then
    v_contract_dur := '';
  end if;
  if v_apply_url <> '' and v_apply_url !~* '^https?://' then
    raise exception 'apply_url_must_start_with_http_or_https' using errcode = '22023';
  end if;
  if v_price_pkr < 0 then
    raise exception 'access_price_must_be_non_negative' using errcode = '22023';
  end if;

  if v_agency_text <> '' then
    v_agency_id := private.resolve_or_create_agency(v_agency_text);
  end if;

  if v_id is null then
    if v_agency_id is null then
      raise exception 'agency_required' using errcode = '22023';
    end if;

    insert into public.exams (
      agency_id, slug, roll_prefix, title, short_title, bps_scale,
      employment_type, contract_duration, apply_url, access_price_pkr,
      department, category, description, syllabus_summary_md, cutoff_guidance_md,
      mock_total_questions, mock_duration_minutes, marks_per_correct, negative_marking_penalty,
      passing_percentage, free_daily_mcq_limit, free_mock_limit,
      has_urdu, official_test_date, is_published, display_order
    )
    values (
      v_agency_id,
      pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'slug')),
      pg_catalog.upper(pg_catalog.btrim(coalesce(p_payload ->> 'roll_prefix', 'JOB'))),
      pg_catalog.btrim(p_payload ->> 'title'),
      pg_catalog.btrim(coalesce(nullif(p_payload ->> 'short_title', ''), p_payload ->> 'title')),
      coalesce(p_payload ->> 'bps_scale', ''),
      v_emp_type,
      v_contract_dur,
      v_apply_url,
      v_price_pkr,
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
      nullif(pg_catalog.btrim(coalesce(p_payload ->> 'official_test_date', '')), '')::date,
      coalesce((p_payload ->> 'is_published')::boolean, false),
      coalesce((p_payload ->> 'display_order')::integer, 1)
    )
    returning id into v_id;
  else
    update public.exams
       set agency_id                = coalesce(v_agency_id, agency_id),
           slug                     = coalesce(nullif(pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'slug')), ''), slug),
           roll_prefix              = coalesce(nullif(pg_catalog.upper(pg_catalog.btrim(p_payload ->> 'roll_prefix')), ''), roll_prefix),
           title                    = coalesce(nullif(pg_catalog.btrim(p_payload ->> 'title'), ''), title),
           short_title              = coalesce(nullif(pg_catalog.btrim(p_payload ->> 'short_title'), ''), short_title),
           bps_scale                = case when p_payload ? 'bps_scale' then coalesce(p_payload ->> 'bps_scale', '') else bps_scale end,
           employment_type          = case when p_payload ? 'employment_type' then v_emp_type else employment_type end,
           contract_duration        = case when p_payload ? 'contract_duration' or (p_payload ? 'employment_type' and v_emp_type = 'permanent') then v_contract_dur else contract_duration end,
           apply_url                = case when p_payload ? 'apply_url' then v_apply_url else apply_url end,
           access_price_pkr         = case when p_payload ? 'access_price_pkr' then v_price_pkr else access_price_pkr end,
           department               = case when p_payload ? 'department' then coalesce(p_payload ->> 'department', '') else department end,
           category                 = coalesce(p_payload ->> 'category', category),
           description              = case when p_payload ? 'description' then coalesce(p_payload ->> 'description', '') else description end,
           syllabus_summary_md      = case when p_payload ? 'syllabus_summary_md' then coalesce(p_payload ->> 'syllabus_summary_md', '') else syllabus_summary_md end,
           cutoff_guidance_md       = case when p_payload ? 'cutoff_guidance_md' then coalesce(p_payload ->> 'cutoff_guidance_md', '') else cutoff_guidance_md end,
           mock_total_questions     = coalesce((p_payload ->> 'mock_total_questions')::integer, mock_total_questions),
           mock_duration_minutes    = coalesce((p_payload ->> 'mock_duration_minutes')::integer, mock_duration_minutes),
           marks_per_correct        = coalesce((p_payload ->> 'marks_per_correct')::numeric, marks_per_correct),
           negative_marking_penalty = coalesce((p_payload ->> 'negative_marking_penalty')::numeric, negative_marking_penalty),
           passing_percentage       = coalesce((p_payload ->> 'passing_percentage')::numeric, passing_percentage),
           free_daily_mcq_limit     = coalesce((p_payload ->> 'free_daily_mcq_limit')::integer, free_daily_mcq_limit),
           free_mock_limit          = coalesce((p_payload ->> 'free_mock_limit')::integer, free_mock_limit),
           has_urdu                 = coalesce((p_payload ->> 'has_urdu')::boolean, has_urdu),
           official_test_date       = case when p_payload ? 'official_test_date' then nullif(pg_catalog.btrim(coalesce(p_payload ->> 'official_test_date', '')), '')::date else official_test_date end,
           is_published             = coalesce((p_payload ->> 'is_published')::boolean, is_published),
           display_order            = coalesce((p_payload ->> 'display_order')::integer, display_order)
     where id = v_id;
  end if;

  perform private.log_admin_action('upsert_exam', null, v_id, null, '', p_payload);
  return v_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Superadmin User Provisioning & Flexible Free / Paid Access Control
-- ----------------------------------------------------------------------------
create or replace function public.admin_grant_access_bundle(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid         uuid := (select auth.uid());
  v_target      uuid := (p_payload ->> 'target_user_id')::uuid;
  v_access_kind text := coalesce(nullif(p_payload ->> 'access_kind', ''), 'paid');
  v_scope       text := coalesce(nullif(p_payload ->> 'scope', ''), 'all_access'); -- 'all_access' | 'jobs'
  v_valid_days  integer := greatest(1, least(36500, coalesce((p_payload ->> 'valid_days')::integer, 90)));
  v_amount      integer := greatest(0, coalesce((p_payload ->> 'amount_pkr')::integer, 0));
  v_reason      text := pg_catalog.btrim(coalesce(p_payload ->> 'reason', ''));
  v_txn_id      text := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'payment_ref', '')), '');
  v_exam_ids    integer[];
  v_eid         integer;
  v_ent_ids     bigint[] := '{}';
  v_new_id      bigint;
  v_notif_title text;
  v_notif_body  text;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin required' using errcode = '42501';
  end if;
  if v_target is null then
    raise exception 'target_user_id_required' using errcode = '22023';
  end if;
  if v_access_kind not in ('paid', 'free_grant', 'scholarship') then
    raise exception 'invalid_access_kind' using errcode = '22023';
  end if;
  if v_reason = '' then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  if v_access_kind in ('free_grant', 'scholarship') then
    v_amount := 0;
  end if;

  if v_scope = 'all_access' then
    insert into public.entitlements (
      user_id, exam_id, plan, access_kind, amount_pkr, status,
      valid_from, valid_until, provider, provider_txn_id, granted_by, notes
    )
    values (
      v_target, null, 'all_access', v_access_kind, v_amount, 'active',
      pg_catalog.now(), pg_catalog.now() + make_interval(days => v_valid_days),
      'manual', v_txn_id, v_uid, v_reason
    )
    returning id into v_new_id;
    v_ent_ids := array_append(v_ent_ids, v_new_id);
  else
    select array_agg(val::integer)
      into v_exam_ids
      from jsonb_array_elements_text(coalesce(p_payload -> 'exam_ids', '[]'::jsonb)) as val;

    if coalesce(array_length(v_exam_ids, 1), 0) = 0 then
      raise exception 'at_least_one_exam_required' using errcode = '22023';
    end if;

    foreach v_eid in array v_exam_ids loop
      insert into public.entitlements (
        user_id, exam_id, plan, access_kind, amount_pkr, status,
        valid_from, valid_until, provider, provider_txn_id, granted_by, notes
      )
      values (
        v_target, v_eid, 'job_pass', v_access_kind, v_amount, 'active',
        pg_catalog.now(), pg_catalog.now() + make_interval(days => v_valid_days),
        'manual',
        case when v_txn_id is not null then v_txn_id || '-' || v_eid::text else null end,
        v_uid, v_reason
      )
      returning id into v_new_id;
      v_ent_ids := array_append(v_ent_ids, v_new_id);

      -- Ensure user is enrolled in granted jobs so access is ready immediately
      insert into public.user_exam_enrollments (user_id, exam_id, status)
      values (v_target, v_eid, 'active')
      on conflict (user_id, exam_id) do update
        set status = 'active', last_active_at = pg_catalog.now();
    end loop;
  end if;

  v_notif_title := case
    when v_access_kind in ('free_grant', 'scholarship') then 'Free Full Access Activated'
    else 'Your Pass is Now Active'
  end;
  v_notif_body := case
    when v_access_kind in ('free_grant', 'scholarship') then
      'An administrator granted complimentary full access on your account (' ||
      case when v_valid_days >= 3650 then 'Lifetime' else v_valid_days::text || ' days' end || ').'
    else
      'Your pass has been activated (' ||
      case when v_valid_days >= 3650 then 'Lifetime' else v_valid_days::text || ' days' end || ').'
  end;

  insert into public.user_notifications (user_id, exam_id, kind, priority, title, body, action_url, action_label)
  values (
    v_target,
    case when v_scope = 'jobs' and array_length(v_exam_ids, 1) = 1 then v_exam_ids[1] else null end,
    'entitlement',
    'important',
    v_notif_title,
    v_notif_body,
    '/my-jobs',
    'Open My Jobs →'
  );

  perform private.emit_notification_ping(
    'notif:user:' || v_target::text,
    'new_notification',
    pg_catalog.jsonb_build_object('title', v_notif_title)
  );

  perform private.log_admin_action(
    case when v_access_kind in ('free_grant', 'scholarship') then 'grant_free_access' else 'grant_paid_access' end,
    v_target,
    case when v_scope = 'jobs' and array_length(v_exam_ids, 1) = 1 then v_exam_ids[1] else null end,
    null,
    v_reason,
    pg_catalog.jsonb_build_object(
      'entitlement_ids', v_ent_ids,
      'scope', v_scope,
      'access_kind', v_access_kind,
      'amount_pkr', v_amount,
      'valid_days', v_valid_days
    )
  );

  return pg_catalog.jsonb_build_object(
    'entitlement_ids', v_ent_ids,
    'access_kind',     v_access_kind,
    'scope',           v_scope
  );
end;
$$;

create or replace function public.admin_revoke_entitlement(
  p_entitlement_id bigint,
  p_reason         text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ent record;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin required' using errcode = '42501';
  end if;
  if v_reason = '' then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  update public.entitlements
     set status = 'revoked',
         notes  = case when notes = '' then 'Revoked: ' || v_reason else notes || ' | Revoked: ' || v_reason end
   where id = p_entitlement_id
     and status = 'active'
  returning * into v_ent;

  if not found then
    raise exception 'active_entitlement_not_found' using errcode = 'P0002';
  end if;

  insert into public.user_notifications (user_id, exam_id, kind, priority, title, body, action_url, action_label)
  values (
    v_ent.user_id,
    v_ent.exam_id,
    'entitlement',
    'normal',
    'Access Pass Updated',
    'An administrator updated an access pass on your account: ' || v_reason,
    '/profile',
    'View Profile →'
  );

  perform private.emit_notification_ping(
    'notif:user:' || v_ent.user_id::text,
    'new_notification',
    pg_catalog.jsonb_build_object('title', 'Access Pass Updated')
  );

  perform private.log_admin_action(
    'revoke_entitlement',
    v_ent.user_id,
    v_ent.exam_id,
    null,
    v_reason,
    pg_catalog.jsonb_build_object('entitlement_id', p_entitlement_id, 'plan', v_ent.plan, 'access_kind', v_ent.access_kind)
  );
end;
$$;

create or replace function public.admin_provision_user_access(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target      uuid := (p_payload ->> 'user_id')::uuid;
  v_username    text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_payload ->> 'username', '')));
  v_full_name   text := pg_catalog.btrim(coalesce(p_payload ->> 'full_name', ''));
  v_phone       text := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'phone', '')), '');
  v_city        text := coalesce(nullif(pg_catalog.btrim(p_payload ->> 'city'), ''), 'Lahore');
  v_role        public.app_role := coalesce(nullif(pg_catalog.btrim(p_payload ->> 'role'), '')::public.app_role, 'candidate');
  v_enroll_ids  integer[];
  v_eid         integer;
  v_access_mode text := coalesce(nullif(p_payload ->> 'access_mode', ''), 'free_standard'); -- 'free_standard' | 'free_full_access' | 'paid_pass'
  v_access_res  jsonb := null;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin required' using errcode = '42501';
  end if;
  if v_target is null then
    raise exception 'user_id_required' using errcode = '22023';
  end if;
  if v_username !~ '^[a-z0-9_]{3,32}$' then
    raise exception 'invalid_username_format' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p where p.username = v_username and p.id <> v_target) then
    raise exception 'username_already_taken' using errcode = '23505';
  end if;

  update public.profiles
     set username  = v_username,
         full_name = v_full_name,
         phone     = v_phone,
         city      = v_city,
         role      = v_role
   where id = v_target;

  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;

  select array_agg(val::integer)
    into v_enroll_ids
    from jsonb_array_elements_text(coalesce(p_payload -> 'enroll_exam_ids', '[]'::jsonb)) as val;

  if coalesce(array_length(v_enroll_ids, 1), 0) > 0 then
    foreach v_eid in array v_enroll_ids loop
      insert into public.user_exam_enrollments (user_id, exam_id, status)
      values (v_target, v_eid, 'active')
      on conflict (user_id, exam_id) do update
        set status = 'active', last_active_at = pg_catalog.now();
    end loop;
  end if;

  if v_access_mode in ('free_full_access', 'paid_pass') then
    select public.admin_grant_access_bundle(
      pg_catalog.jsonb_build_object(
        'target_user_id', v_target,
        'access_kind',    case when v_access_mode = 'free_full_access' then 'free_grant' else 'paid' end,
        'scope',          coalesce(nullif(p_payload ->> 'access_scope', ''), 'all_access'),
        'exam_ids',       coalesce(p_payload -> 'access_exam_ids', p_payload -> 'enroll_exam_ids', '[]'::jsonb),
        'valid_days',     coalesce((p_payload ->> 'valid_days')::integer, 90),
        'amount_pkr',     coalesce((p_payload ->> 'amount_pkr')::integer, 0),
        'payment_ref',    coalesce(p_payload ->> 'payment_ref', ''),
        'reason',         coalesce(nullif(pg_catalog.btrim(p_payload ->> 'reason'), ''), 'Account created by administrator')
      )
    ) into v_access_res;
  else
    insert into public.user_notifications (user_id, kind, priority, title, body, action_url, action_label)
    values (
      v_target,
      'system',
      'normal',
      'Welcome to your study account',
      'Your account has been created by the administrator. Open My Jobs to start practicing.',
      '/my-jobs',
      'Open My Jobs →'
    );
  end if;

  perform private.log_admin_action(
    'provision_user',
    v_target,
    null,
    null,
    coalesce(p_payload ->> 'reason', 'Admin provisioned user'),
    pg_catalog.jsonb_build_object('role', v_role, 'access_mode', v_access_mode, 'enrolled_count', coalesce(array_length(v_enroll_ids, 1), 0))
  );

  return pg_catalog.jsonb_build_object(
    'user_id',     v_target,
    'username',    v_username,
    'role',        v_role,
    'access_mode', v_access_mode,
    'access',      v_access_res
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. Job Studio Content Helpers: Bulk MCQ Import & Job Announcements Manager
-- ----------------------------------------------------------------------------
create or replace function public.staff_bulk_import_mcqs(
  p_exam_id    integer,
  p_subject_id integer,
  p_items      jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_cnt      integer;
  v_item     jsonb;
  v_q        text;
  v_a        text;
  v_b        text;
  v_c        text;
  v_d        text;
  v_e        text;
  v_corr_opt char(1);
  v_corr_ans text;
  v_hash     text;
  v_seq      integer;
  v_inserted integer := 0;
  v_skipped  integer := 0;
  v_mcq_ids  bigint[] := '{}';
  v_new_id   bigint;
begin
  if not private.is_content_staff() then
    raise exception 'forbidden: content staff required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.subjects s where s.id = p_subject_id and s.exam_id = p_exam_id
  ) then
    raise exception 'subject_does_not_belong_to_exam' using errcode = '22023';
  end if;

  v_cnt := coalesce(jsonb_array_length(p_items), 0);
  if v_cnt < 1 or v_cnt > 200 then
    raise exception 'bulk_import_count_must_be_1_to_200' using errcode = '22023';
  end if;

  select coalesce(max(m.subject_seq), 0)
    into v_seq
    from public.mcqs m
   where m.exam_id = p_exam_id and m.subject_id = p_subject_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_q        := pg_catalog.btrim(coalesce(v_item ->> 'question', ''));
    v_a        := pg_catalog.btrim(coalesce(v_item ->> 'option_a', ''));
    v_b        := pg_catalog.btrim(coalesce(v_item ->> 'option_b', ''));
    v_c        := pg_catalog.btrim(coalesce(v_item ->> 'option_c', ''));
    v_d        := pg_catalog.btrim(coalesce(v_item ->> 'option_d', ''));
    v_e        := pg_catalog.btrim(coalesce(v_item ->> 'option_e', ''));
    v_corr_opt := pg_catalog.upper(pg_catalog.btrim(coalesce(v_item ->> 'correct_option', 'A')))::char(1);

    if v_q = '' or v_a = '' or v_b = '' or v_corr_opt not in ('A', 'B', 'C', 'D', 'E') then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_corr_ans := case v_corr_opt
      when 'A' then v_a
      when 'B' then v_b
      when 'C' then v_c
      when 'D' then v_d
      when 'E' then v_e
    end;
    if pg_catalog.btrim(coalesce(v_corr_ans, '')) = '' then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_hash := pg_catalog.encode(
      pg_catalog.sha256(
        pg_catalog.convert_to(
          pg_catalog.lower(pg_catalog.regexp_replace(v_q || '||' || v_corr_ans, '\s+', ' ', 'g')),
          'UTF8'
        )
      ),
      'hex'
    );

    if exists (select 1 from public.mcqs m where m.exam_id = p_exam_id and m.content_hash = v_hash) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_seq := v_seq + 1;
    insert into public.mcqs (
      exam_id, subject_id, subject_seq, content_hash,
      question, question_urdu,
      option_a, option_b, option_c, option_d, option_e,
      correct_option, correct_answer,
      explanation_why_md, explanation_extra_md,
      source_label, status
    )
    values (
      p_exam_id, p_subject_id, v_seq, v_hash,
      v_q, coalesce(v_item ->> 'question_urdu', ''),
      v_a, v_b, v_c, v_d, v_e,
      v_corr_opt, v_corr_ans,
      coalesce(v_item ->> 'explanation_why_md', ''),
      coalesce(v_item ->> 'explanation_extra_md', ''),
      coalesce(v_item ->> 'source_label', ''),
      'verified'
    )
    returning id into v_new_id;

    v_inserted := v_inserted + 1;
    v_mcq_ids := array_append(v_mcq_ids, v_new_id);
  end loop;

  perform private.log_admin_action(
    'bulk_import_mcqs',
    null,
    p_exam_id,
    null,
    'Subject #' || p_subject_id::text,
    pg_catalog.jsonb_build_object('subject_id', p_subject_id, 'inserted', v_inserted, 'skipped', v_skipped)
  );

  return pg_catalog.jsonb_build_object(
    'inserted_count', v_inserted,
    'skipped_count',  v_skipped,
    'mcq_ids',        v_mcq_ids
  );
end;
$$;

create or replace function public.staff_upsert_job_announcement(p_payload jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_id       bigint := (p_payload ->> 'id')::bigint;
  v_exam_id  integer := (p_payload ->> 'exam_id')::integer;
  v_kind     text := coalesce(nullif(p_payload ->> 'kind', ''), 'update');
  v_title    text := pg_catalog.btrim(coalesce(p_payload ->> 'title', ''));
  v_body     text := pg_catalog.btrim(coalesce(p_payload ->> 'body_md', ''));
  v_url      text := pg_catalog.btrim(coalesce(p_payload ->> 'official_url', ''));
  v_pub      boolean := coalesce((p_payload ->> 'is_published')::boolean, true);
begin
  if not private.is_content_staff() then
    raise exception 'forbidden: content staff required' using errcode = '42501';
  end if;
  if v_kind not in ('test_date', 'syllabus', 'admit_card', 'result', 'update') then
    raise exception 'invalid_announcement_kind' using errcode = '22023';
  end if;
  if v_title = '' then
    raise exception 'announcement_title_required' using errcode = '22023';
  end if;
  if v_url <> '' and v_url !~* '^https?://' then
    raise exception 'official_url_must_start_with_http_or_https' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.job_announcements (exam_id, kind, title, body_md, official_url, is_published, created_by)
    values (v_exam_id, v_kind, v_title, v_body, v_url, v_pub, v_uid)
    returning id into v_id;
  else
    update public.job_announcements
       set kind         = v_kind,
           title        = v_title,
           body_md      = v_body,
           official_url = v_url,
           is_published = v_pub
     where id = v_id
       and exam_id = v_exam_id;
    if not found then
      raise exception 'announcement_not_found' using errcode = 'P0002';
    end if;
  end if;

  perform private.log_admin_action('upsert_job_announcement', null, v_exam_id, null, v_title);
  return v_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Grants
-- ----------------------------------------------------------------------------
revoke all on function public.admin_grant_access_bundle(jsonb) from public, anon;
revoke all on function public.admin_revoke_entitlement(bigint, text) from public, anon;
revoke all on function public.admin_provision_user_access(jsonb) from public, anon;
revoke all on function public.staff_bulk_import_mcqs(integer, integer, jsonb) from public, anon;
revoke all on function public.staff_upsert_job_announcement(jsonb) from public, anon;

grant execute on function public.admin_grant_access_bundle(jsonb) to authenticated;
grant execute on function public.admin_revoke_entitlement(bigint, text) to authenticated;
grant execute on function public.admin_provision_user_access(jsonb) to authenticated;
grant execute on function public.staff_bulk_import_mcqs(integer, integer, jsonb) to authenticated;
grant execute on function public.staff_upsert_job_announcement(jsonb) to authenticated;

commit;
