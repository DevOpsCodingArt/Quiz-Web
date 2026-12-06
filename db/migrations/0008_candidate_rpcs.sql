-- ============================================================================
-- 0008_candidate_rpcs.sql
-- Purpose: Candidate-facing `SECURITY DEFINER` RPCs (`search_path = ''`):
--          - Public SEO Sample Preview (`get_public_job_samples`, capped at 10)
--          - Job Enrollment & "My Jobs" Deck (`enroll_in_job`, `get_my_jobs`)
--          - Per-Job Progress Dashboard (`get_job_progress`)
--          - Prepare Mode (`get_prepare_pool_counts`, `create_prepare_session`,
--            `check_prepare_answer`, `finish_prepare_session`)
--          - Mock Test Mode (`create_mock_session`, `save_mock_draft`,
--            `submit_mock_session` via shared `private.grade_mock_session`)
--          - Session Resume & Post-Submit Review (`get_session_state`, `get_session_review`)
--          - Secondary Bank Search, Bookmarks, Notes, Reports, Job Reset & Data Export
-- ============================================================================

begin;

-- ============================================================================
-- 1. Public SEO Sample Preview (`anon` + `authenticated`, strictly capped to 10)
-- ============================================================================
create or replace function public.get_public_job_samples(p_exam_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exam_id integer;
  v_actor   text := coalesce((select auth.uid())::text, 'anon');
  v_items   jsonb;
begin
  perform private.check_rate_limit(v_actor, 'public_samples', 60, 30);

  select x.id into v_exam_id
    from public.exams x
   where x.slug = pg_catalog.btrim(coalesce(p_exam_slug, ''))
     and x.is_published = true;

  if not found then
    return '[]'::jsonb;
  end if;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(q)), '[]'::jsonb)
    into v_items
    from (
      select
        m.id as mcq_id,
        s.name as subject_name,
        m.question,
        m.question_urdu,
        private.render_mcq_options(
          array['A','B','C','D']::char(1)[],
          m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
        ) as options,
        m.correct_option,
        m.correct_answer,
        m.explanation_why_md,
        m.explanation_extra_md
      from public.mcqs m
      join public.subjects s on s.id = m.subject_id and s.exam_id = m.exam_id
      where m.exam_id   = v_exam_id
        and m.status    = 'verified'
        and m.is_canary = false
        and pg_catalog.btrim(m.option_c) <> ''
        and pg_catalog.btrim(m.option_d) <> ''
      order by m.is_public_sample desc, s.display_order asc, m.subject_seq asc
      limit 10
    ) q;

  return v_items;
end;
$$;

-- ============================================================================
-- 2. Job Enrollment & "My Jobs" Admit-Card Deck
-- ============================================================================
create or replace function public.enroll_in_job(
  p_exam_id      integer,
  p_test_date    date default null,
  p_target_score integer default 80
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_exam       record;
  v_enroll     record;
  v_active_cnt integer;
begin
  if v_uid is null or not private.is_active_account() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select x.id, x.slug, x.title, x.short_title, x.roll_prefix, x.is_published
    into v_exam
    from public.exams x
   where x.id = p_exam_id
     and x.is_published = true;

  if not found then
    raise exception 'job_not_found_or_unpublished' using errcode = 'P0002';
  end if;

  -- Free plan check: allow 1 active job unless user holds an active paid pass on any job / all_access
  select count(*)::integer
    into v_active_cnt
    from public.user_exam_enrollments e
   where e.user_id = v_uid
     and e.status  = 'active'
     and e.exam_id <> p_exam_id;

  if v_active_cnt >= 1 and not exists (
    select 1 from public.entitlements ent
     where ent.user_id = v_uid
       and ent.status  = 'active'
       and pg_catalog.now() between ent.valid_from and ent.valid_until
  ) then
    raise exception 'free_plan_job_limit: archive your current job or upgrade to enroll in multiple active jobs'
      using errcode = 'P0001';
  end if;

  insert into public.user_exam_enrollments (user_id, exam_id, test_date, target_score, status, last_active_at)
  values (
    v_uid,
    p_exam_id,
    p_test_date,
    least(100, greatest(33, coalesce(p_target_score, 80))),
    'active',
    pg_catalog.now()
  )
  on conflict (user_id, exam_id) do update
    set status         = 'active',
        test_date      = coalesce(excluded.test_date, public.user_exam_enrollments.test_date),
        target_score   = coalesce(excluded.target_score, public.user_exam_enrollments.target_score),
        last_active_at = pg_catalog.now(),
        updated_at     = pg_catalog.now()
  returning * into v_enroll;

  update public.profiles
     set active_exam_id = p_exam_id
   where id = v_uid;

  return pg_catalog.jsonb_build_object(
    'exam_id',      v_exam.id,
    'slug',         v_exam.slug,
    'title',        v_exam.title,
    'roll_number',  v_exam.roll_prefix || '-' || pg_catalog.lpad(v_enroll.roll_seq::text, 5, '0'),
    'status',       v_enroll.status,
    'target_score', v_enroll.target_score,
    'test_date',    v_enroll.test_date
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
        'exam_id',          x.id,
        'slug',             x.slug,
        'title',            x.title,
        'short_title',      x.short_title,
        'bps_scale',        x.bps_scale,
        'agency_short',     ag.short_name,
        'theme_accent',     ag.theme_accent,
        'roll_number',      x.roll_prefix || '-' || pg_catalog.lpad(e.roll_seq::text, 5, '0'),
        'status',           e.status,
        'target_score',     e.target_score,
        'test_date',        coalesce(e.test_date, x.official_test_date),
        'days_left',        case
                              when coalesce(e.test_date, x.official_test_date) is not null
                              then (coalesce(e.test_date, x.official_test_date) - v_today)
                              else null
                            end,
        'total_mcqs',       x.total_mcqs,
        'seen_count',       coalesce(ues.seen_count, 0),
        'wrong_pool_count', coalesce(ues.wrong_pool_count, 0),
        'due_review_count', coalesce(ues.due_review_count, 0),
        'readiness_score',  coalesce(ues.readiness_score, 0),
        'last_mock_pct',    ues.last_mock_pct,
        'job_streak_days',  coalesce(ues.job_streak_days, 0),
        'last_active_at',   e.last_active_at,
        'has_paid_pass',    private.has_paid_entitlement(v_uid, x.id)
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

-- ============================================================================
-- 3. Per-Job Progress Dashboard (`get_job_progress`)
-- ============================================================================
create or replace function public.get_job_progress(p_exam_id integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  return private.build_job_progress(v_uid, p_exam_id);
end;
$$;

-- ============================================================================
-- 4. Prepare Mode — Live Pool Counts & Session Generator
-- ============================================================================
create or replace function public.get_prepare_pool_counts(
  p_exam_id     integer,
  p_subject_ids integer[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_filter boolean := (p_subject_ids is not null and cardinality(p_subject_ids) > 0);
  v_res    jsonb;
begin
  if v_uid is null or not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  -- Validate that every supplied subject belongs strictly to `p_exam_id`
  if v_filter and exists (
    select 1
      from unnest(p_subject_ids) as sid
     where not exists (
       select 1 from public.subjects s where s.id = sid and s.exam_id = p_exam_id and s.is_active = true
     )
  ) then
    raise exception 'invalid_subject_for_job' using errcode = '22023';
  end if;

  select pg_catalog.jsonb_build_object(
    'total',      count(*)::integer,
    'unseen',     count(*) filter (where coalesce(ump.state, 'unseen') = 'unseen')::integer,
    'wrong',      count(*) filter (where ump.state in ('wrong', 'recovering'))::integer,
    'due_today',  count(*) filter (
                    where ump.state in ('wrong', 'recovering')
                      and (ump.next_review_at is null or ump.next_review_at <= pg_catalog.now())
                  )::integer,
    'correct1',   count(*) filter (where ump.state = 'correct1')::integer,
    'mastered',   count(*) filter (where ump.state = 'mastered')::integer,
    'bookmarked', count(*) filter (where ump.bookmarked = true)::integer,
    'mix_available', count(*) filter (
                    where coalesce(ump.state, 'unseen') = 'unseen'
                       or ump.state in ('wrong', 'recovering')
                  )::integer
  )
  into v_res
  from public.mcqs m
  left join public.user_mcq_progress ump
    on ump.user_id = v_uid
   and ump.mcq_id  = m.id
  where m.exam_id   = p_exam_id
    and m.status    = 'verified'
    and m.is_canary = false
    and (not v_filter or m.subject_id = any(p_subject_ids));

  return v_res;
end;
$$;

create or replace function public.create_prepare_session(
  p_exam_id           integer,
  p_config            jsonb default '{}'::jsonb,
  p_remember_defaults boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid              uuid := (select auth.uid());
  v_exam             record;
  v_tz               text;
  v_today            date;
  v_today_prep       integer := 0;
  v_is_paid          boolean;
  v_pool             text := pg_catalog.lower(coalesce(p_config ->> 'pool', 'mix'));
  v_mix_ratio        numeric(4,2) := coalesce((p_config ->> 'mix_ratio')::numeric, 0.70);
  v_inc_bookmarked   boolean := coalesce((p_config ->> 'include_bookmarked')::boolean, false);
  v_fill_fallback    boolean := coalesce((p_config ->> 'fill_fallback')::boolean, true);
  v_req_count        integer := coalesce((p_config ->> 'count')::integer, 20);
  v_time_mode        text := pg_catalog.lower(coalesce(p_config ->> 'time_mode', 'exam'));
  v_custom_min       integer := coalesce((p_config ->> 'custom_minutes')::integer, 20);
  v_pause_on_reveal  boolean := coalesce((p_config ->> 'pause_on_reveal')::boolean, true);
  v_reveal_at_end    boolean := coalesce((p_config ->> 'reveal_at_end')::boolean, false);
  v_subject_ids      integer[];
  v_has_subj_filter  boolean := false;
  v_target_wrong     integer := 0;
  v_target_unseen    integer := 0;
  v_pace_sec         numeric(8,2);
  v_time_limit_sec   integer := null;
  v_expires_at       timestamptz := null;
  v_actual_count     integer := 0;
  v_session_id       uuid;
  v_title            text;
  v_clean_cfg        jsonb;
  v_questions        jsonb;
begin
  if v_uid is null or not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  perform private.check_rate_limit(v_uid::text, 'create_session', 3600, 30);

  if v_pool not in ('mix', 'unseen', 'wrong', 'revision') then
    raise exception 'invalid_pool_mode' using errcode = '22023';
  end if;
  if v_time_mode not in ('none', 'relaxed', 'exam', 'speed', 'custom') then
    raise exception 'invalid_time_mode' using errcode = '22023';
  end if;

  v_mix_ratio := least(0.95, greatest(0.05, v_mix_ratio));
  v_req_count := least(200, greatest(1, v_req_count));

  select * into v_exam from public.exams x where x.id = p_exam_id;

  -- Check free daily Prepare quota if candidate does not have a paid pass
  v_is_paid := private.has_paid_entitlement(v_uid, p_exam_id);
  if not v_is_paid and v_exam.free_daily_mcq_limit > 0 then
    select p.timezone into v_tz from public.profiles p where p.id = v_uid;
    v_today := private.local_today(v_tz);
    select coalesce(uda.prepare_answers, 0)
      into v_today_prep
      from public.user_daily_activity uda
     where uda.user_id = v_uid and uda.exam_id = p_exam_id and uda.day = v_today;

    if v_today_prep >= v_exam.free_daily_mcq_limit then
      raise exception 'free_daily_limit_reached: you have completed your % free Prepare MCQs today', v_exam.free_daily_mcq_limit
        using errcode = 'P0001';
    end if;
    v_req_count := least(v_req_count, v_exam.free_daily_mcq_limit - v_today_prep);
  end if;

  -- Parse optional `subject_ids` JSON array and validate job ownership
  if jsonb_typeof(p_config -> 'subject_ids') = 'array' then
    select array_agg((elem)::integer)
      into v_subject_ids
      from jsonb_array_elements_text(p_config -> 'subject_ids') as elem;
    v_has_subj_filter := (v_subject_ids is not null and cardinality(v_subject_ids) > 0);
  end if;

  if v_has_subj_filter and exists (
    select 1
      from unnest(v_subject_ids) as sid
     where not exists (
       select 1 from public.subjects s where s.id = sid and s.exam_id = p_exam_id and s.is_active = true
     )
  ) then
    raise exception 'invalid_subject_for_job' using errcode = '22023';
  end if;

  -- Compute target split between Wrong (`W`) and Unseen (`U`) per §7.2
  if v_pool = 'unseen' then
    v_target_wrong  := 0;
    v_target_unseen := v_req_count;
  elsif v_pool = 'wrong' then
    v_target_wrong  := v_req_count;
    v_target_unseen := 0;
  elsif v_pool = 'mix' then
    v_target_wrong  := ceil(v_req_count * (1.0 - v_mix_ratio))::integer;
    v_target_unseen := greatest(0, v_req_count - v_target_wrong);
  end if;

  v_session_id := gen_random_uuid();
  v_title := case v_pool
    when 'mix'      then 'Prepare · Mix'
    when 'unseen'   then 'Prepare · Unseen'
    when 'wrong'    then 'Prepare · Mistake Recovery'
    when 'revision' then 'Prepare · Full Revision'
  end;

  -- Create a temporary selection table scoped to this transaction
  create temp table if not exists _picked_prepare_mcqs (
    mcq_id     bigint primary key,
    subject_id integer not null,
    opt_a      text not null,
    opt_b      text not null,
    opt_c      text not null,
    opt_d      text not null,
    opt_e      text not null
  ) on commit drop;
  truncate table _picked_prepare_mcqs;

  if v_pool = 'revision' then
    insert into _picked_prepare_mcqs (mcq_id, subject_id, opt_a, opt_b, opt_c, opt_d, opt_e)
    select m.id, m.subject_id, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
      from public.mcqs m
      left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
     where m.exam_id   = p_exam_id
       and m.status    = 'verified'
       and m.is_canary = false
       and (not v_has_subj_filter or m.subject_id = any(v_subject_ids))
     order by
       (case when v_inc_bookmarked and coalesce(ump.bookmarked, false) then 0 else 1 end),
       pg_catalog.random()
     limit v_req_count;
  else
    -- Step A: Pick from Wrong Pool (`due` first -> oldest wrong -> highest `times_wrong`)
    if v_target_wrong > 0 then
      insert into _picked_prepare_mcqs (mcq_id, subject_id, opt_a, opt_b, opt_c, opt_d, opt_e)
      select m.id, m.subject_id, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
        from public.mcqs m
        join public.user_mcq_progress ump
          on ump.user_id = v_uid and ump.mcq_id = m.id
       where m.exam_id   = p_exam_id
         and m.status    = 'verified'
         and m.is_canary = false
         and (not v_has_subj_filter or m.subject_id = any(v_subject_ids))
         and (
           ump.state in ('wrong', 'recovering')
           or (v_inc_bookmarked and ump.bookmarked = true)
         )
       order by
         (case when ump.next_review_at is null or ump.next_review_at <= pg_catalog.now() then 0 else 1 end),
         ump.last_answered_at asc nulls first,
         ump.times_wrong desc,
         pg_catalog.random()
       limit v_target_wrong;
    end if;

    -- Step B: Pick from Unseen Pool proportionally to syllabus subject weight!
    -- Each unseen item gets `row_number() / subject_weight` so higher-weight subjects contribute proportionally.
    insert into _picked_prepare_mcqs (mcq_id, subject_id, opt_a, opt_b, opt_c, opt_d, opt_e)
    with unseen_ranked as (
      select
        m.id,
        m.subject_id,
        m.option_a, m.option_b, m.option_c, m.option_d, m.option_e,
        (row_number() over (partition by m.subject_id order by
          (case when v_inc_bookmarked and coalesce(ump.bookmarked, false) then 0 else 1 end),
          pg_catalog.random()
        ))::numeric / greatest(1.0, coalesce(nullif(s.weight_pct, 0), nullif(s.mock_allocation::numeric, 0), 10.0)) as weighted_slot
      from public.mcqs m
      join public.subjects s on s.id = m.subject_id and s.exam_id = m.exam_id
      left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
      where m.exam_id   = p_exam_id
        and m.status    = 'verified'
        and m.is_canary = false
        and (not v_has_subj_filter or m.subject_id = any(v_subject_ids))
        and coalesce(ump.state, 'unseen') = 'unseen'
        and not exists (select 1 from _picked_prepare_mcqs p where p.mcq_id = m.id)
    )
    select ur.id, ur.subject_id, ur.option_a, ur.option_b, ur.option_c, ur.option_d, ur.option_e
      from unseen_ranked ur
     order by ur.weighted_slot asc, pg_catalog.random()
     limit greatest(
       0,
       case
         when v_fill_fallback then v_req_count - (select count(*)::integer from _picked_prepare_mcqs)
         else v_target_unseen
       end
     );

    -- Step C: If `v_fill_fallback` is true and we are still short (e.g. Unseen exhausted), top up from remaining Wrong/Recovering/Correct1
    if v_fill_fallback and (select count(*) from _picked_prepare_mcqs) < v_req_count then
      insert into _picked_prepare_mcqs (mcq_id, subject_id, opt_a, opt_b, opt_c, opt_d, opt_e)
      select m.id, m.subject_id, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
        from public.mcqs m
        left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
       where m.exam_id   = p_exam_id
         and m.status    = 'verified'
         and m.is_canary = false
         and (not v_has_subj_filter or m.subject_id = any(v_subject_ids))
         and not exists (select 1 from _picked_prepare_mcqs p where p.mcq_id = m.id)
       order by
         (case coalesce(ump.state, 'unseen')
           when 'wrong'      then 1
           when 'recovering' then 2
           when 'unseen'     then 3
           when 'correct1'   then 4
           else 5
         end),
         pg_catalog.random()
       limit (v_req_count - (select count(*)::integer from _picked_prepare_mcqs));
    end if;
  end if;

  select count(*)::integer into v_actual_count from _picked_prepare_mcqs;
  if v_actual_count = 0 then
    raise exception 'no_questions_available_for_selected_filters' using errcode = 'P0002';
  end if;

  -- Compute exact timer budget from official exam pace (`PRODUCT_RESEARCH_UX_SPEC.md` §6.3.1)
  v_pace_sec := (v_exam.mock_duration_minutes * 60.0) / greatest(1, v_exam.mock_total_questions);
  v_time_limit_sec := case v_time_mode
    when 'none'    then null
    when 'relaxed' then greatest(60, round(v_actual_count * v_pace_sec * 1.50)::integer)
    when 'exam'    then greatest(60, round(v_actual_count * v_pace_sec * 1.00)::integer)
    when 'speed'   then greatest(30, round(v_actual_count * v_pace_sec * 0.75)::integer)
    when 'custom'  then (least(300, greatest(1, v_custom_min)) * 60)
  end;

  if v_time_limit_sec is not null then
    if v_pause_on_reveal then
      -- Thinking-time timer pauses on explanations; keep session resumable for 24 hours
      v_expires_at := pg_catalog.now() + interval '24 hours';
    else
      v_expires_at := pg_catalog.now() + make_interval(secs => v_time_limit_sec);
    end if;
  end if;

  v_clean_cfg := pg_catalog.jsonb_build_object(
    'pool',               v_pool,
    'mix_ratio',          v_mix_ratio,
    'include_bookmarked', v_inc_bookmarked,
    'fill_fallback',      v_fill_fallback,
    'subject_ids',        coalesce(to_jsonb(v_subject_ids), '[]'::jsonb),
    'requested_count',    v_req_count,
    'actual_count',       v_actual_count,
    'time_mode',          v_time_mode,
    'pause_on_reveal',    v_pause_on_reveal,
    'reveal_at_end',      v_reveal_at_end
  );

  insert into public.quiz_sessions (
    id, user_id, exam_id, mode, status, title, config,
    total_questions, marks_per_correct, negative_marking, penalty_per_wrong,
    time_limit_seconds, started_at, last_saved_at, expires_at
  )
  values (
    v_session_id, v_uid, p_exam_id, 'prepare', 'active', v_title, v_clean_cfg,
    v_actual_count, v_exam.marks_per_correct, false, 0.00,
    v_time_limit_sec, pg_catalog.now(), pg_catalog.now(), v_expires_at
  );

  -- Interleave subjects (`row_number() over (partition by subject_id order by random())`)
  -- so candidate never gets monotonous subject blocks!
  insert into public.session_items (
    session_id, user_id, exam_id, seq_no, mcq_id, subject_id, option_layout
  )
  select
    v_session_id,
    v_uid,
    p_exam_id,
    row_number() over (order by interleaved.subj_slot asc, interleaved.tie_rand asc)::integer as seq_no,
    interleaved.mcq_id,
    interleaved.subject_id,
    private.build_option_layout(interleaved.opt_a, interleaved.opt_b, interleaved.opt_c, interleaved.opt_d, interleaved.opt_e)
  from (
    select
      p.*,
      row_number() over (partition by p.subject_id order by pg_catalog.random()) as subj_slot,
      pg_catalog.random() as tie_rand
    from _picked_prepare_mcqs p
  ) interleaved;

  if p_remember_defaults then
    update public.user_exam_enrollments
       set prepare_defaults = pg_catalog.jsonb_build_object(
             'pool',               v_pool,
             'mix_ratio',          v_mix_ratio,
             'include_bookmarked', v_inc_bookmarked,
             'count',              v_req_count,
             'time_mode',          v_time_mode,
             'custom_minutes',     v_custom_min,
             'pause_on_reveal',    v_pause_on_reveal,
             'reveal_at_end',      v_reveal_at_end
           )
     where user_id = v_uid and exam_id = p_exam_id;
  end if;

  -- Return sanitized question deck (ZERO answer keys or explanations!)
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'seq_no',        si.seq_no,
        'mcq_id',        m.id,
        'subject_id',    s.id,
        'subject_name',  s.name,
        'question',      m.question,
        'question_urdu', m.question_urdu,
        'options',       private.render_mcq_options(si.option_layout, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e),
        'bookmarked',    coalesce(ump.bookmarked, false),
        'user_note',     coalesce(ump.user_note, '')
      )
      order by si.seq_no asc
    ),
    '[]'::jsonb
  )
  into v_questions
  from public.session_items si
  join public.mcqs m on m.id = si.mcq_id
  join public.subjects s on s.id = si.subject_id
  left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
  where si.session_id = v_session_id;

  return pg_catalog.jsonb_build_object(
    'session_id',         v_session_id,
    'exam_id',            p_exam_id,
    'mode',               'prepare',
    'title',              v_title,
    'config',             v_clean_cfg,
    'total_questions',    v_actual_count,
    'time_limit_seconds', v_time_limit_sec,
    'expires_at',         v_expires_at,
    'questions',          v_questions
  );
end;
$$;

-- ============================================================================
-- 5. Prepare Mode — Instant Answer Check (`check_prepare_answer`) & Finish
-- ============================================================================
create or replace function public.check_prepare_answer(
  p_session_id      uuid,
  p_seq_no          integer,
  p_selected_option char(1),
  p_time_spent_ms   integer default 0,
  p_confidence      public.answer_confidence default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid           uuid := (select auth.uid());
  v_sess          record;
  v_item          record;
  v_mcq           record;
  v_is_correct    boolean;
  v_prev_state    public.mcq_mastery_state;
  v_curr_state    public.mcq_mastery_state;
  v_reveal_at_end boolean;
  v_pause_reveal  boolean;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  perform private.check_rate_limit(v_uid::text, 'check_answer', 60, 120);

  select * into v_sess
    from public.quiz_sessions qs
   where qs.id      = p_session_id
     and qs.user_id = v_uid
     for update;

  if not found then
    raise exception 'session_not_found' using errcode = '42501';
  end if;
  if v_sess.mode <> 'prepare' then
    raise exception 'wrong_session_mode: check_prepare_answer is only allowed in prepare mode' using errcode = '22023';
  end if;
  if v_sess.status <> 'active' then
    raise exception 'session_not_active' using errcode = '22023';
  end if;

  v_pause_reveal  := coalesce((v_sess.config ->> 'pause_on_reveal')::boolean, true);
  v_reveal_at_end := coalesce((v_sess.config ->> 'reveal_at_end')::boolean, false);

  if not v_pause_reveal and v_sess.expires_at is not null and pg_catalog.now() > (v_sess.expires_at + interval '15 seconds') then
    raise exception 'prepare_session_time_expired' using errcode = '22023';
  end if;

  select * into v_item
    from public.session_items si
   where si.session_id = p_session_id
     and si.seq_no     = p_seq_no
     for update;

  if not found then
    raise exception 'question_seq_not_found' using errcode = 'P0002';
  end if;

  select * into v_mcq from public.mcqs m where m.id = v_item.mcq_id;

  -- Idempotent return if this question in this session was already answered
  if v_item.selected_option is not null then
    if v_reveal_at_end then
      return pg_catalog.jsonb_build_object(
        'already_answered', true,
        'seq_no',           p_seq_no,
        'selected_option',  v_item.selected_option,
        'revealed',         false
      );
    end if;

    return pg_catalog.jsonb_build_object(
      'already_answered',     true,
      'seq_no',               p_seq_no,
      'selected_option',      v_item.selected_option,
      'is_correct',           v_item.is_correct,
      'correct_option',       v_mcq.correct_option,
      'correct_answer',       v_mcq.correct_answer,
      'explanation_why_md',   v_mcq.explanation_why_md,
      'explanation_extra_md', v_mcq.explanation_extra_md,
      'source_label',         v_mcq.source_label,
      'revealed',             true
    );
  end if;

  if p_selected_option is null or not (p_selected_option = any(v_item.option_layout)) then
    raise exception 'invalid_option_selection' using errcode = '22023';
  end if;

  v_is_correct := (p_selected_option = v_mcq.correct_option);

  update public.session_items
     set selected_option       = p_selected_option,
         first_selected_option = p_selected_option,
         is_correct            = v_is_correct,
         confidence            = p_confidence,
         time_spent_ms         = least(300000, greatest(0, coalesce(p_time_spent_ms, 0))),
         answered_at           = pg_catalog.now()
   where session_id = p_session_id
     and seq_no     = p_seq_no;

  update public.quiz_sessions
     set active_seconds = active_seconds + least(300, greatest(0, coalesce(p_time_spent_ms, 0) / 1000)),
         current_seq_no = least(total_questions, p_seq_no + 1),
         last_saved_at  = pg_catalog.now()
   where id = p_session_id;

  select p.prev_state, p.curr_state
    into v_prev_state, v_curr_state
    from private.apply_answer_to_progress(
      v_uid, v_sess.exam_id, v_item.subject_id, v_item.mcq_id,
      v_is_correct, p_confidence, false, p_time_spent_ms, pg_catalog.now()
    ) p;

  perform private.recompute_user_exam_stats(v_uid, v_sess.exam_id);

  if v_reveal_at_end then
    return pg_catalog.jsonb_build_object(
      'seq_no',          p_seq_no,
      'selected_option', p_selected_option,
      'revealed',        false
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'seq_no',               p_seq_no,
    'selected_option',      p_selected_option,
    'is_correct',           v_is_correct,
    'correct_option',       v_mcq.correct_option,
    'correct_answer',       v_mcq.correct_answer,
    'explanation_why_md',   v_mcq.explanation_why_md,
    'explanation_extra_md', v_mcq.explanation_extra_md,
    'source_label',         v_mcq.source_label,
    'prev_state',           v_prev_state,
    'new_state',            v_curr_state,
    'newly_mastered',       (v_prev_state <> 'mastered' and v_curr_state = 'mastered'),
    'revealed',             true
  );
end;
$$;

create or replace function public.finish_prepare_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_sess       record;
  v_exam       record;
  v_attempted  integer;
  v_correct    integer;
  v_wrong      integer;
  v_skipped    integer;
  v_mastered   integer;
  v_duration   integer;
  v_pct        numeric(5,2);
  v_attempt_id bigint;
  v_by_subj    jsonb;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_sess
    from public.quiz_sessions qs
   where qs.id = p_session_id and qs.user_id = v_uid
     for update;

  if not found or v_sess.mode <> 'prepare' then
    raise exception 'prepare_session_not_found' using errcode = '42501';
  end if;

  select * into v_exam from public.exams x where x.id = v_sess.exam_id;

  select
    count(*) filter (where si.selected_option is not null)::integer,
    count(*) filter (where si.is_correct = true)::integer,
    count(*) filter (where si.is_correct = false)::integer,
    count(*) filter (where si.selected_option is null)::integer,
    coalesce(sum(si.time_spent_ms) / 1000, 0)::integer
  into v_attempted, v_correct, v_wrong, v_skipped, v_duration
  from public.session_items si
  where si.session_id = p_session_id;

  if v_duration = 0 then
    v_duration := greatest(1, v_sess.active_seconds);
  end if;

  select count(*)::integer
    into v_mastered
    from public.session_items si
    join public.user_mcq_progress ump
      on ump.user_id = v_uid and ump.mcq_id = si.mcq_id
   where si.session_id = p_session_id
     and si.is_correct = true
     and ump.state     = 'mastered';

  v_pct := round(100.0 * v_correct / greatest(1, v_sess.total_questions), 2);

  if v_sess.status = 'active' then
    update public.quiz_sessions
       set status       = 'completed',
           submitted_at = pg_catalog.now(),
           last_saved_at = pg_catalog.now()
     where id = p_session_id;

    insert into public.quiz_attempts (
      session_id, user_id, exam_id, mode, title,
      total_questions, attempted, correct, wrong, skipped,
      marks_per_correct, negative_marking, penalty_per_wrong,
      raw_score, negative_deduction, final_score, max_score, percentage,
      duration_seconds, was_auto_submitted, newly_mastered, added_to_wrong
    )
    values (
      p_session_id, v_uid, v_sess.exam_id, 'prepare', v_sess.title,
      v_sess.total_questions, v_attempted, v_correct, v_wrong, v_skipped,
      v_sess.marks_per_correct, false, 0.00,
      v_correct * v_sess.marks_per_correct, 0.00,
      v_correct * v_sess.marks_per_correct,
      v_sess.total_questions * v_sess.marks_per_correct,
      v_pct, v_duration, false, v_mastered, v_wrong
    )
    on conflict (session_id) do update
      set attempted = excluded.attempted
    returning id into v_attempt_id;

    perform private.recompute_user_exam_stats(v_uid, v_sess.exam_id);
  else
    select qa.id into v_attempt_id from public.quiz_attempts qa where qa.session_id = p_session_id;
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'subject_id',   s.id,
        'subject_name', s.name,
        'total',        count(*)::integer,
        'correct',      count(*) filter (where si.is_correct = true)::integer,
        'wrong',        count(*) filter (where si.is_correct = false)::integer,
        'skipped',      count(*) filter (where si.selected_option is null)::integer
      )
      order by s.display_order asc
    ),
    '[]'::jsonb
  )
  into v_by_subj
  from public.session_items si
  join public.subjects s on s.id = si.subject_id
  where si.session_id = p_session_id
  group by s.id, s.name, s.display_order;

  return pg_catalog.jsonb_build_object(
    'attempt_id',          v_attempt_id,
    'session_id',          p_session_id,
    'total_questions',     v_sess.total_questions,
    'attempted',           v_attempted,
    'correct',             v_correct,
    'wrong',               v_wrong,
    'skipped',             v_skipped,
    'percentage',          v_pct,
    'duration_seconds',    v_duration,
    'avg_sec_per_answered', case when v_attempted > 0 then round(v_duration::numeric / v_attempted, 1) else 0 end,
    'exam_pace_sec',       round((v_exam.mock_duration_minutes * 60.0) / greatest(1, v_exam.mock_total_questions), 1),
    'newly_mastered',      v_mastered,
    'added_to_wrong',      v_wrong,
    'by_subject',          v_by_subj
  );
end;
$$;

-- ============================================================================
-- 6. Mock Test Mode — Session Creation, Draft Autosave & Atomic Server Grading
-- ============================================================================
create or replace function public.create_mock_session(
  p_exam_id integer,
  p_kind    text default 'full' -- 'full' | 'mini_50' | 'mini_25'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid            uuid := (select auth.uid());
  v_exam           record;
  v_mode           public.session_mode;
  v_target_total   integer;
  v_scale          numeric(6,4);
  v_duration_sec   integer;
  v_expires_at     timestamptz;
  v_actual_count   integer;
  v_session_id     uuid;
  v_mock_num       integer;
  v_title          text;
  v_questions      jsonb;
begin
  if v_uid is null or not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  perform private.check_rate_limit(v_uid::text, 'create_mock', 3600, 10);

  select * into v_exam from public.exams x where x.id = p_exam_id;

  if p_kind = 'full' then
    v_mode         := 'mock_full';
    v_target_total := v_exam.mock_total_questions;
  elsif p_kind = 'mini_50' then
    v_mode         := 'mock_mini';
    v_target_total := least(50, v_exam.mock_total_questions);
  elsif p_kind = 'mini_25' then
    v_mode         := 'mock_mini';
    v_target_total := least(25, v_exam.mock_total_questions);
  else
    raise exception 'invalid_mock_kind: expected full, mini_50, or mini_25' using errcode = '22023';
  end if;

  -- Enforce free Full Mock limit if user lacks paid entitlement
  if v_mode = 'mock_full' and not private.has_paid_entitlement(v_uid, p_exam_id) and v_exam.free_mock_limit > 0 then
    if (
      select count(*)::integer from public.quiz_attempts qa
       where qa.user_id = v_uid and qa.exam_id = p_exam_id and qa.mode = 'mock_full'
    ) >= v_exam.free_mock_limit then
      raise exception 'free_mock_limit_reached: upgrade to Job Pass for unlimited Full Mock simulations'
        using errcode = 'P0001';
    end if;
  end if;

  v_scale := v_target_total::numeric / greatest(1, v_exam.mock_total_questions);

  create temp table if not exists _picked_mock_mcqs (
    mcq_id        bigint primary key,
    subject_id    integer not null,
    subject_order integer not null,
    opt_a         text not null,
    opt_b         text not null,
    opt_c         text not null,
    opt_d         text not null,
    opt_e         text not null
  ) on commit drop;
  truncate table _picked_mock_mcqs;

  -- Step A: Allocate per-subject quotas proportionally & pick fresh unseen-in-mock questions first!
  insert into _picked_mock_mcqs (mcq_id, subject_id, subject_order, opt_a, opt_b, opt_c, opt_d, opt_e)
  with subj_quotas as (
    select
      s.id as subject_id,
      s.display_order,
      greatest(
        1,
        round(
          v_target_total * (
            case
              when sum(s.mock_allocation) over () > 0 then s.mock_allocation::numeric / sum(s.mock_allocation) over ()
              when sum(s.weight_pct) over () > 0      then s.weight_pct::numeric / sum(s.weight_pct) over ()
              else s.question_count::numeric / greatest(1, sum(s.question_count) over ())
            end
          )
        )::integer
      ) as quota
    from public.subjects s
    where s.exam_id = p_exam_id and s.is_active = true and s.question_count > 0
  ),
  ranked as (
    select
      m.id as mcq_id,
      m.subject_id,
      sq.display_order,
      sq.quota,
      m.option_a, m.option_b, m.option_c, m.option_d, m.option_e,
      row_number() over (
        partition by m.subject_id
        order by
          coalesce(ump.seen_in_mock, false) asc,               -- 1st: Never seen in any mock!
          (coalesce(ump.state, 'unseen') = 'unseen') desc,     -- 2nd: Never seen anywhere!
          ump.last_answered_at asc nulls first,                -- 3rd: Least recently seen
          pg_catalog.random()
      ) as rn
    from public.mcqs m
    join subj_quotas sq on sq.subject_id = m.subject_id
    left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
    where m.exam_id   = p_exam_id
      and m.status    = 'verified'
      and m.is_canary = false
  )
  select r.mcq_id, r.subject_id, r.display_order, r.option_a, r.option_b, r.option_c, r.option_d, r.option_e
    from ranked r
   where r.rn <= r.quota
   limit v_target_total;

  -- Step B: If rounding left us slightly under `v_target_total`, top up with remaining fresh items
  if (select count(*) from _picked_mock_mcqs) < v_target_total then
    insert into _picked_mock_mcqs (mcq_id, subject_id, subject_order, opt_a, opt_b, opt_c, opt_d, opt_e)
    select m.id, m.subject_id, s.display_order, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
      from public.mcqs m
      join public.subjects s on s.id = m.subject_id
      left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
     where m.exam_id   = p_exam_id
       and m.status    = 'verified'
       and m.is_canary = false
       and not exists (select 1 from _picked_mock_mcqs p where p.mcq_id = m.id)
     order by
       coalesce(ump.seen_in_mock, false) asc,
       (coalesce(ump.state, 'unseen') = 'unseen') desc,
       pg_catalog.random()
     limit (v_target_total - (select count(*)::integer from _picked_mock_mcqs));
  end if;

  select count(*)::integer into v_actual_count from _picked_mock_mcqs;
  if v_actual_count = 0 then
    raise exception 'no_mock_questions_available' using errcode = 'P0002';
  end if;

  v_duration_sec := greatest(
    300,
    round((v_exam.mock_duration_minutes * 60.0) * (v_actual_count::numeric / greatest(1, v_exam.mock_total_questions)))::integer
  );
  v_expires_at := pg_catalog.now() + make_interval(secs => v_duration_sec);

  select count(*)::integer + 1
    into v_mock_num
    from public.quiz_sessions qs
   where qs.user_id = v_uid and qs.exam_id = p_exam_id and qs.mode = v_mode;

  v_title := case
    when v_mode = 'mock_full' then 'Full Mock Nº ' || v_mock_num
    else 'Mini Mock (' || v_actual_count || ') Nº ' || v_mock_num
  end;

  v_session_id := gen_random_uuid();

  insert into public.quiz_sessions (
    id, user_id, exam_id, mode, status, title,
    config, total_questions, marks_per_correct, negative_marking, penalty_per_wrong,
    time_limit_seconds, started_at, last_saved_at, expires_at
  )
  values (
    v_session_id, v_uid, p_exam_id, v_mode, 'active', v_title,
    pg_catalog.jsonb_build_object('kind', p_kind, 'mock_number', v_mock_num),
    v_actual_count,
    v_exam.marks_per_correct,
    (v_exam.negative_marking_penalty > 0),
    v_exam.negative_marking_penalty,
    v_duration_sec,
    pg_catalog.now(),
    pg_catalog.now(),
    v_expires_at
  );

  insert into public.session_items (
    session_id, user_id, exam_id, seq_no, mcq_id, subject_id, option_layout
  )
  select
    v_session_id,
    v_uid,
    p_exam_id,
    row_number() over (order by p.subject_order asc, pg_catalog.random())::integer,
    p.mcq_id,
    p.subject_id,
    private.build_option_layout(p.opt_a, p.opt_b, p.opt_c, p.opt_d, p.opt_e)
  from _picked_mock_mcqs p;

  -- Return strictly sanitized Mock payload (ZERO `correct_option`, ZERO `explanation_*`!)
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'seq_no',        si.seq_no,
        'mcq_id',        m.id,
        'subject_id',    s.id,
        'subject_name',  s.name,
        'question',      m.question,
        'question_urdu', m.question_urdu,
        'options',       private.render_mcq_options(si.option_layout, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e)
      )
      order by si.seq_no asc
    ),
    '[]'::jsonb
  )
  into v_questions
  from public.session_items si
  join public.mcqs m on m.id = si.mcq_id
  join public.subjects s on s.id = si.subject_id
  where si.session_id = v_session_id;

  return pg_catalog.jsonb_build_object(
    'session_id',         v_session_id,
    'exam_id',            p_exam_id,
    'mode',               v_mode,
    'title',              v_title,
    'total_questions',    v_actual_count,
    'marks_per_correct',  v_exam.marks_per_correct,
    'negative_marking',   (v_exam.negative_marking_penalty > 0),
    'penalty_per_wrong',  v_exam.negative_marking_penalty,
    'time_limit_seconds', v_duration_sec,
    'started_at',         pg_catalog.now(),
    'expires_at',         v_expires_at,
    'questions',          v_questions
  );
end;
$$;

-- Debounced Mock Draft Autosave (Strictly rejected after `expires_at` or `submitted_at`)
-- `p_items` format: `[{"seq_no": 1, "selected_option": "B", "is_marked": false, "time_spent_ms": 18400}, ...]`
create or replace function public.save_mock_draft(
  p_session_id     uuid,
  p_items          jsonb,
  p_current_seq_no integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_sess record;
  v_elem jsonb;
  v_seq  integer;
  v_opt  char(1);
  v_mark boolean;
  v_ms   integer;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_sess
    from public.quiz_sessions qs
   where qs.id = p_session_id and qs.user_id = v_uid
     for update;

  if not found or v_sess.mode not in ('mock_full', 'mock_mini') then
    raise exception 'mock_session_not_found' using errcode = '42501';
  end if;
  if v_sess.status <> 'active' or v_sess.submitted_at is not null then
    raise exception 'mock_already_submitted' using errcode = '22023';
  end if;
  if v_sess.expires_at is not null and pg_catalog.now() > v_sess.expires_at then
    raise exception 'mock_time_expired' using errcode = '22023';
  end if;

  if jsonb_typeof(p_items) = 'array' then
    for v_elem in select * from jsonb_array_elements(p_items)
    loop
      v_seq  := (v_elem ->> 'seq_no')::integer;
      v_opt  := nullif(pg_catalog.btrim(coalesce(v_elem ->> 'selected_option', '')), '')::char(1);
      v_mark := coalesce((v_elem ->> 'is_marked')::boolean, false);
      v_ms   := least(600000, greatest(0, coalesce((v_elem ->> 'time_spent_ms')::integer, 0)));

      update public.session_items si
         set first_selected_option = coalesce(si.first_selected_option, v_opt),
             answer_changes        = case
               when si.selected_option is not null and v_opt is not null and si.selected_option <> v_opt
               then si.answer_changes + 1
               else si.answer_changes
             end,
             selected_option = v_opt,
             is_marked       = v_mark,
             time_spent_ms   = greatest(si.time_spent_ms, v_ms),
             answered_at     = case when v_opt is not null then pg_catalog.now() else null end
       where si.session_id = p_session_id
         and si.seq_no     = v_seq
         and (v_opt is null or v_opt = any(si.option_layout));
    end loop;
  end if;

  update public.quiz_sessions
     set current_seq_no = coalesce(least(total_questions, greatest(1, p_current_seq_no)), current_seq_no),
         last_saved_at  = pg_catalog.now()
   where id = p_session_id;

  return pg_catalog.jsonb_build_object(
    'saved_at',           pg_catalog.now(),
    'remaining_seconds',  greatest(0, extract(epoch from (v_sess.expires_at - pg_catalog.now()))::integer)
  );
end;
$$;

-- Shared Internal Mock Grader (Used by BOTH `submit_mock_session` AND `pg_cron` auto-expiry!)
create or replace function private.grade_mock_session(
  p_session_id     uuid,
  p_final_items    jsonb default null,
  p_was_auto       boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sess         record;
  v_elem         jsonb;
  v_seq          integer;
  v_opt          char(1);
  v_mark         boolean;
  v_ms           integer;
  r              record;
  v_attempted    integer := 0;
  v_correct      integer := 0;
  v_wrong        integer := 0;
  v_skipped      integer := 0;
  v_mastered     integer := 0;
  v_raw          numeric(6,2);
  v_deduction    numeric(6,2);
  v_final        numeric(6,2);
  v_max          numeric(6,2);
  v_pct          numeric(5,2);
  v_duration     integer;
  v_attempt_id   bigint;
  v_prev_pct     numeric(5,2);
  v_tz           text;
begin
  select * into v_sess
    from public.quiz_sessions qs
   where qs.id = p_session_id
     for update;

  if not found or v_sess.mode not in ('mock_full', 'mock_mini') then
    raise exception 'mock_session_not_found' using errcode = 'P0002';
  end if;

  -- Idempotent return if already graded
  if v_sess.submitted_at is not null then
    select qa.id, qa.final_score, qa.max_score, qa.percentage, qa.correct, qa.wrong, qa.skipped, qa.duration_seconds
      into r
      from public.quiz_attempts qa
     where qa.session_id = p_session_id;

    return pg_catalog.jsonb_build_object(
      'already_submitted', true,
      'attempt_id',        r.id,
      'session_id',        p_session_id,
      'final_score',       r.final_score,
      'max_score',         r.max_score,
      'percentage',        r.percentage,
      'correct',           r.correct,
      'wrong',             r.wrong,
      'skipped',           r.skipped,
      'duration_seconds',  r.duration_seconds
    );
  end if;

  -- Apply final client payload ONLY if submitted within 15s network-grace window of `expires_at`
  if p_final_items is not null
     and jsonb_typeof(p_final_items) = 'array'
     and (v_sess.expires_at is null or pg_catalog.now() <= (v_sess.expires_at + interval '15 seconds')) then
    for v_elem in select * from jsonb_array_elements(p_final_items)
    loop
      v_seq  := (v_elem ->> 'seq_no')::integer;
      v_opt  := nullif(pg_catalog.btrim(coalesce(v_elem ->> 'selected_option', '')), '')::char(1);
      v_mark := coalesce((v_elem ->> 'is_marked')::boolean, false);
      v_ms   := least(600000, greatest(0, coalesce((v_elem ->> 'time_spent_ms')::integer, 0)));

      update public.session_items si
         set first_selected_option = coalesce(si.first_selected_option, v_opt),
             answer_changes        = case
               when si.selected_option is not null and v_opt is not null and si.selected_option <> v_opt
               then si.answer_changes + 1
               else si.answer_changes
             end,
             selected_option = v_opt,
             is_marked       = v_mark,
             time_spent_ms   = greatest(si.time_spent_ms, v_ms),
             answered_at     = case when v_opt is not null then coalesce(si.answered_at, pg_catalog.now()) else null end
       where si.session_id = p_session_id
         and si.seq_no     = v_seq
         and (v_opt is null or v_opt = any(si.option_layout));
    end loop;
  end if;

  -- Previous mock percentage for delta badge (`▲ +6.5`)
  select qa.percentage into v_prev_pct
    from public.quiz_attempts qa
   where qa.user_id = v_sess.user_id
     and qa.exam_id = v_sess.exam_id
     and qa.mode    = v_sess.mode
   order by qa.created_at desc
   limit 1;

  -- Grade every item in `session_items` against canonical `mcqs.correct_option`
  update public.session_items si
     set is_correct  = case when si.selected_option is not null then (si.selected_option = m.correct_option) else null end,
         answered_at = case when si.selected_option is not null then coalesce(si.answered_at, pg_catalog.now()) else null end
    from public.mcqs m
   where si.session_id = p_session_id
     and m.id          = si.mcq_id;

  -- Mark ALL items in the mock as `seen_in_mock = true` (even skipped ones, so future mocks stay fresh)
  insert into public.user_mcq_progress (user_id, mcq_id, exam_id, subject_id, seen_in_mock, first_seen_at)
  select v_sess.user_id, si.mcq_id, v_sess.exam_id, si.subject_id, true, pg_catalog.now()
    from public.session_items si
   where si.session_id      = p_session_id
     and si.selected_option is null
  on conflict (user_id, mcq_id) do update
    set seen_in_mock = true,
        updated_at   = pg_catalog.now();

  -- Feed every answered item through the 5-state mastery + spaced-repetition engine
  for r in
    select si.mcq_id, si.subject_id, si.is_correct, si.confidence, si.time_spent_ms, si.answered_at
      from public.session_items si
     where si.session_id      = p_session_id
       and si.selected_option is not null
     order by si.seq_no asc
  loop
    v_attempted := v_attempted + 1;
    if r.is_correct then
      v_correct := v_correct + 1;
    else
      v_wrong := v_wrong + 1;
    end if;

    perform private.apply_answer_to_progress(
      v_sess.user_id, v_sess.exam_id, r.subject_id, r.mcq_id,
      r.is_correct, r.confidence, true, r.time_spent_ms, r.answered_at
    );
  end loop;

  v_skipped   := greatest(0, v_sess.total_questions - v_attempted);
  v_raw       := round(v_correct * v_sess.marks_per_correct, 2);
  v_deduction := case when v_sess.negative_marking then round(v_wrong * v_sess.penalty_per_wrong, 2) else 0.00 end;
  v_final     := round(v_raw - v_deduction, 2);
  v_max       := round(v_sess.total_questions * v_sess.marks_per_correct, 2);
  v_pct       := round(100.0 * v_final / greatest(1.00, v_max), 2);

  v_duration := least(
    coalesce(v_sess.time_limit_seconds, 5400),
    greatest(1, extract(epoch from (pg_catalog.now() - v_sess.started_at))::integer)
  );

  select count(*)::integer into v_mastered
    from public.session_items si
    join public.user_mcq_progress ump
      on ump.user_id = v_sess.user_id and ump.mcq_id = si.mcq_id
   where si.session_id = p_session_id
     and si.is_correct = true
     and ump.state     = 'mastered';

  update public.quiz_sessions
     set status        = case when p_was_auto then 'expired'::public.session_status else 'completed'::public.session_status end,
         submitted_at  = pg_catalog.now(),
         last_saved_at = pg_catalog.now()
   where id = p_session_id;

  insert into public.quiz_attempts (
    session_id, user_id, exam_id, mode, title,
    total_questions, attempted, correct, wrong, skipped,
    marks_per_correct, negative_marking, penalty_per_wrong,
    raw_score, negative_deduction, final_score, max_score, percentage,
    duration_seconds, was_auto_submitted, newly_mastered, added_to_wrong
  )
  values (
    p_session_id, v_sess.user_id, v_sess.exam_id, v_sess.mode, v_sess.title,
    v_sess.total_questions, v_attempted, v_correct, v_wrong, v_skipped,
    v_sess.marks_per_correct, v_sess.negative_marking, v_sess.penalty_per_wrong,
    v_raw, v_deduction, v_final, v_max, v_pct,
    v_duration, p_was_auto, v_mastered, v_wrong
  )
  returning id into v_attempt_id;

  -- Increment daily mock counter
  select p.timezone into v_tz from public.profiles p where p.id = v_sess.user_id;
  insert into public.user_daily_activity (user_id, exam_id, day, mocks_completed)
  values (v_sess.user_id, v_sess.exam_id, private.local_today(v_tz), 1)
  on conflict (user_id, exam_id, day) do update
    set mocks_completed = public.user_daily_activity.mocks_completed + 1,
        updated_at      = pg_catalog.now();

  perform private.recompute_user_exam_stats(v_sess.user_id, v_sess.exam_id);

  return pg_catalog.jsonb_build_object(
    'attempt_id',          v_attempt_id,
    'session_id',          p_session_id,
    'title',               v_sess.title,
    'mode',                v_sess.mode,
    'total_questions',     v_sess.total_questions,
    'attempted',           v_attempted,
    'correct',             v_correct,
    'wrong',               v_wrong,
    'skipped',             v_skipped,
    'raw_score',           v_raw,
    'negative_deduction',  v_deduction,
    'final_score',         v_final,
    'max_score',           v_max,
    'percentage',          v_pct,
    'delta_pct',           case when v_prev_pct is not null then round(v_pct - v_prev_pct, 2) else null end,
    'duration_seconds',    v_duration,
    'was_auto_submitted',  p_was_auto,
    'newly_mastered',      v_mastered,
    'added_to_wrong',      v_wrong
  );
end;
$$;

create or replace function public.submit_mock_session(
  p_session_id  uuid,
  p_final_items jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.quiz_sessions qs
     where qs.id = p_session_id and qs.user_id = v_uid and qs.mode in ('mock_full', 'mock_mini')
  ) then
    raise exception 'mock_session_not_found' using errcode = '42501';
  end if;

  return private.grade_mock_session(p_session_id, p_final_items, false);
end;
$$;

-- ============================================================================
-- 7. Session State (Safe Resume) & Post-Submission Forensic Review
-- ============================================================================
create or replace function public.get_session_state(p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid           uuid := (select auth.uid());
  v_sess          record;
  v_reveal_inline boolean;
  v_items         jsonb;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_sess
    from public.quiz_sessions qs
   where qs.id = p_session_id and qs.user_id = v_uid;

  if not found then
    raise exception 'session_not_found' using errcode = '42501';
  end if;

  v_reveal_inline := (v_sess.mode = 'prepare' and not coalesce((v_sess.config ->> 'reveal_at_end')::boolean, false));

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'seq_no',          si.seq_no,
        'mcq_id',          m.id,
        'subject_id',      s.id,
        'subject_name',    s.name,
        'question',        m.question,
        'question_urdu',   m.question_urdu,
        'options',         private.render_mcq_options(si.option_layout, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e),
        'selected_option', si.selected_option,
        'is_marked',       si.is_marked,
        'time_spent_ms',   si.time_spent_ms,
        'bookmarked',      coalesce(ump.bookmarked, false),
        -- Reveal answer ONLY if this is an instant-reveal Prepare session AND this item is ALREADY answered!
        'reveal', case
          when v_reveal_inline and si.selected_option is not null then
            pg_catalog.jsonb_build_object(
              'is_correct',           si.is_correct,
              'correct_option',       m.correct_option,
              'correct_answer',       m.correct_answer,
              'explanation_why_md',   m.explanation_why_md,
              'explanation_extra_md', m.explanation_extra_md,
              'source_label',         m.source_label
            )
          else null
        end
      )
      order by si.seq_no asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.session_items si
  join public.mcqs m on m.id = si.mcq_id
  join public.subjects s on s.id = si.subject_id
  left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
  where si.session_id = p_session_id;

  return pg_catalog.jsonb_build_object(
    'session_id',         v_sess.id,
    'exam_id',            v_sess.exam_id,
    'mode',               v_sess.mode,
    'status',             v_sess.status,
    'title',              v_sess.title,
    'config',             v_sess.config,
    'total_questions',    v_sess.total_questions,
    'current_seq_no',     v_sess.current_seq_no,
    'active_seconds',     v_sess.active_seconds,
    'time_limit_seconds', v_sess.time_limit_seconds,
    'expires_at',         v_sess.expires_at,
    'remaining_seconds',  case
                            when v_sess.expires_at is not null
                            then greatest(0, extract(epoch from (v_sess.expires_at - pg_catalog.now()))::integer)
                            else null
                          end,
    'submitted_at',       v_sess.submitted_at,
    'items',              v_items
  );
end;
$$;

-- Forensic Review (`PRODUCT_RESEARCH_UX_SPEC.md` §6.4.3)
-- HARD ANTI-CHEAT GATE: Raises `42501` if a Mock (or `reveal_at_end` Prepare) is unsubmitted!
create or replace function public.get_session_review(
  p_session_id uuid,
  p_filter     text default 'all' -- 'all' | 'wrong' | 'skipped' | 'correct' | 'marked'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_sess       record;
  v_attempt    record;
  v_by_subj    jsonb;
  v_items      jsonb;
  v_changed_wr integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_sess
    from public.quiz_sessions qs
   where qs.id = p_session_id and qs.user_id = v_uid;

  if not found then
    raise exception 'session_not_found' using errcode = '42501';
  end if;

  if v_sess.submitted_at is null and (
    v_sess.mode in ('mock_full', 'mock_mini')
    or coalesce((v_sess.config ->> 'reveal_at_end')::boolean, false)
  ) then
    raise exception 'forbidden_review_before_submit' using errcode = '42501';
  end if;

  select * into v_attempt from public.quiz_attempts qa where qa.session_id = p_session_id;

  select count(*)::integer into v_changed_wr
    from public.session_items si
   where si.session_id     = p_session_id
     and si.is_correct     = false
     and si.answer_changes > 0;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'subject_id',   s.id,
        'subject_name', s.name,
        'total',        count(*)::integer,
        'correct',      count(*) filter (where si.is_correct = true)::integer,
        'wrong',        count(*) filter (where si.is_correct = false)::integer,
        'skipped',      count(*) filter (where si.selected_option is null)::integer,
        'marks_earned', round(
          count(*) filter (where si.is_correct = true) * v_sess.marks_per_correct -
          (case when v_sess.negative_marking then count(*) filter (where si.is_correct = false) * v_sess.penalty_per_wrong else 0 end),
          2
        )
      )
      order by s.display_order asc
    ),
    '[]'::jsonb
  )
  into v_by_subj
  from public.session_items si
  join public.subjects s on s.id = si.subject_id
  where si.session_id = p_session_id
  group by s.id, s.name, s.display_order;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'seq_no',               si.seq_no,
        'mcq_id',               m.id,
        'subject_id',           s.id,
        'subject_name',         s.name,
        'question',             m.question,
        'question_urdu',        m.question_urdu,
        'options',              private.render_mcq_options(si.option_layout, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e),
        'selected_option',      si.selected_option,
        'first_selected_option', si.first_selected_option,
        'answer_changes',       si.answer_changes,
        'correct_option',       m.correct_option,
        'correct_answer',       m.correct_answer,
        'is_correct',           si.is_correct,
        'is_marked',            si.is_marked,
        'marks_delta',          case
                                  when si.selected_option is null then 0.00
                                  when si.is_correct = true       then v_sess.marks_per_correct
                                  when v_sess.negative_marking    then -v_sess.penalty_per_wrong
                                  else 0.00
                                end,
        'time_spent_ms',        si.time_spent_ms,
        'explanation_why_md',   m.explanation_why_md,
        'explanation_extra_md', m.explanation_extra_md,
        'source_label',         m.source_label,
        'bookmarked',           coalesce(ump.bookmarked, false),
        'user_note',            coalesce(ump.user_note, '')
      )
      order by si.seq_no asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.session_items si
  join public.mcqs m on m.id = si.mcq_id
  join public.subjects s on s.id = si.subject_id
  left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
  where si.session_id = p_session_id
    and (
      p_filter = 'all'
      or (p_filter = 'wrong'   and si.is_correct = false)
      or (p_filter = 'skipped' and si.selected_option is null)
      or (p_filter = 'correct' and si.is_correct = true)
      or (p_filter = 'marked'  and si.is_marked = true)
    );

  return pg_catalog.jsonb_build_object(
    'session_id',           v_sess.id,
    'exam_id',              v_sess.exam_id,
    'mode',                 v_sess.mode,
    'title',                v_sess.title,
    'submitted_at',         v_sess.submitted_at,
    'attempt',              case when v_attempt.id is not null then pg_catalog.to_jsonb(v_attempt) else null end,
    'filter_counts', (
      select pg_catalog.jsonb_build_object(
        'all',     count(*)::integer,
        'wrong',   count(*) filter (where si2.is_correct = false)::integer,
        'skipped', count(*) filter (where si2.selected_option is null)::integer,
        'correct', count(*) filter (where si2.is_correct = true)::integer,
        'marked',  count(*) filter (where si2.is_marked = true)::integer
      )
      from public.session_items si2 where si2.session_id = p_session_id
    ),
    'insights', pg_catalog.jsonb_build_object(
      'wrong_after_changing_answer', v_changed_wr
    ),
    'by_subject',           v_by_subj,
    'items',                v_items
  );
end;
$$;

-- ============================================================================
-- 8. Secondary Question Bank Search, Bookmarks, Notes, Reports & Account Tools
-- ============================================================================
create or replace function public.search_job_bank_paginated(
  p_exam_id         integer,
  p_subject_id      integer default null,
  p_state_filter    text default 'all', -- 'all' | 'unseen' | 'wrong' | 'mastered' | 'bookmarked'
  p_query           text default '',
  p_limit           integer default 20,
  p_offset          integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_lim   integer := least(25, greatest(1, coalesce(p_limit, 20)));
  v_off   integer := greatest(0, coalesce(p_offset, 0));
  v_q     text := pg_catalog.btrim(coalesce(p_query, ''));
  v_total integer := 0;
  v_rows  jsonb;
begin
  if v_uid is null or not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  -- Block bulk automated bank scraping via strict per-minute pagination rate limit
  perform private.check_rate_limit(v_uid::text, 'bank_search', 60, 45);

  -- Also block browsing answers if the user currently has an active unsubmitted Mock in this job!
  if exists (
    select 1 from public.quiz_sessions qs
     where qs.user_id = v_uid
       and qs.exam_id = p_exam_id
       and qs.mode in ('mock_full', 'mock_mini')
       and qs.status  = 'active'
       and qs.submitted_at is null
       and (qs.expires_at is null or qs.expires_at > pg_catalog.now())
  ) then
    raise exception 'bank_locked_during_active_mock: finish or submit your active Mock Test first'
      using errcode = '42501';
  end if;

  with filtered as (
    select
      m.id as mcq_id,
      s.id as subject_id,
      s.name as subject_name,
      m.subject_seq,
      m.question,
      m.question_urdu,
      private.render_mcq_options(
        private.build_option_layout(m.option_a, m.option_b, m.option_c, m.option_d, m.option_e),
        m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
      ) as options,
      -- Only reveal answer key in Bank if candidate has ALREADY seen the item (encourages retrieval first!)
      case when coalesce(ump.state, 'unseen') <> 'unseen' then m.correct_option else null end as correct_option,
      case when coalesce(ump.state, 'unseen') <> 'unseen' then m.explanation_why_md else null end as explanation_why_md,
      case when coalesce(ump.state, 'unseen') <> 'unseen' then m.explanation_extra_md else null end as explanation_extra_md,
      coalesce(ump.state, 'unseen') as state,
      coalesce(ump.bookmarked, false) as bookmarked,
      coalesce(ump.user_note, '') as user_note,
      count(*) over ()::integer as full_count
    from public.mcqs m
    join public.subjects s on s.id = m.subject_id and s.exam_id = m.exam_id
    left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
    where m.exam_id   = p_exam_id
      and m.status    = 'verified'
      and m.is_canary = false
      and (p_subject_id is null or m.subject_id = p_subject_id)
      and (
        p_state_filter = 'all'
        or (p_state_filter = 'unseen'     and coalesce(ump.state, 'unseen') = 'unseen')
        or (p_state_filter = 'wrong'      and ump.state in ('wrong', 'recovering'))
        or (p_state_filter = 'mastered'   and ump.state = 'mastered')
        or (p_state_filter = 'bookmarked' and ump.bookmarked = true)
      )
      and (
        v_q = ''
        or m.search_tsv @@ pg_catalog.websearch_to_tsquery('english', v_q)
        or m.question ilike ('%' || v_q || '%')
      )
    order by s.display_order asc, m.subject_seq asc
    limit v_lim offset v_off
  )
  select
    coalesce(max(f.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(f) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from filtered f;

  return pg_catalog.jsonb_build_object(
    'total',  v_total,
    'limit',  v_lim,
    'offset', v_off,
    'items',  v_rows
  );
end;
$$;

create or replace function public.toggle_mcq_bookmark(
  p_mcq_id     bigint,
  p_bookmarked boolean default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_mcq   record;
  v_final boolean;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select m.id, m.exam_id, m.subject_id into v_mcq from public.mcqs m where m.id = p_mcq_id;
  if not found or not private.has_job_access(v_mcq.exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  insert into public.user_mcq_progress (user_id, mcq_id, exam_id, subject_id, bookmarked)
  values (v_uid, p_mcq_id, v_mcq.exam_id, v_mcq.subject_id, coalesce(p_bookmarked, true))
  on conflict (user_id, mcq_id) do update
    set bookmarked = coalesce(p_bookmarked, not public.user_mcq_progress.bookmarked),
        updated_at = pg_catalog.now()
  returning bookmarked into v_final;

  update public.user_exam_stats
     set bookmarked_count = (
           select count(*)::integer from public.user_mcq_progress ump
            where ump.user_id = v_uid and ump.exam_id = v_mcq.exam_id and ump.bookmarked = true
         ),
         updated_at = pg_catalog.now()
   where user_id = v_uid and exam_id = v_mcq.exam_id;

  return v_final;
end;
$$;

create or replace function public.save_mcq_note(
  p_mcq_id bigint,
  p_note   text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_mcq record;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select m.id, m.exam_id, m.subject_id into v_mcq from public.mcqs m where m.id = p_mcq_id;
  if not found or not private.has_job_access(v_mcq.exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  insert into public.user_mcq_progress (user_id, mcq_id, exam_id, subject_id, user_note)
  values (v_uid, p_mcq_id, v_mcq.exam_id, v_mcq.subject_id, pg_catalog.substr(coalesce(p_note, ''), 1, 2000))
  on conflict (user_id, mcq_id) do update
    set user_note  = pg_catalog.substr(coalesce(p_note, ''), 1, 2000),
        updated_at = pg_catalog.now();
end;
$$;

create or replace function public.submit_mcq_report(
  p_mcq_id     bigint,
  p_reason     public.report_reason,
  p_details    text default '',
  p_session_id uuid default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_exam_id   integer;
  v_report_id bigint;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  perform private.check_rate_limit(v_uid::text, 'submit_report', 60, 10);

  select m.exam_id into v_exam_id from public.mcqs m where m.id = p_mcq_id;
  if not found or not private.has_job_access(v_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  insert into public.mcq_reports (mcq_id, exam_id, session_id, reporter_id, reason, details)
  values (p_mcq_id, v_exam_id, p_session_id, v_uid, p_reason, pg_catalog.substr(pg_catalog.btrim(coalesce(p_details, '')), 1, 1000))
  returning id into v_report_id;

  return v_report_id;
end;
$$;

-- Self-service single-job progress reset (requires typing exact `exams.slug` to confirm)
create or replace function public.reset_my_job_progress(
  p_exam_id      integer,
  p_confirm_slug text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_slug text;
begin
  if v_uid is null or not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  select x.slug into v_slug from public.exams x where x.id = p_exam_id;
  if v_slug is distinct from pg_catalog.btrim(coalesce(p_confirm_slug, '')) then
    raise exception 'confirmation_slug_mismatch' using errcode = '22023';
  end if;

  delete from public.quiz_sessions       where user_id = v_uid and exam_id = p_exam_id;
  delete from public.quiz_attempts       where user_id = v_uid and exam_id = p_exam_id;
  delete from public.user_mcq_progress   where user_id = v_uid and exam_id = p_exam_id;
  delete from public.user_daily_activity where user_id = v_uid and exam_id = p_exam_id;

  perform private.recompute_user_exam_stats(v_uid, p_exam_id);
end;
$$;

-- Self-service data export & account deletion request (`SUPABASE_ISOLATION_SUPERADMIN_SPEC.md` §7 #8)
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  perform private.check_rate_limit(v_uid::text, 'export_data', 3600, 3);

  return pg_catalog.jsonb_build_object(
    'exported_at', pg_catalog.now(),
    'profile',     (select pg_catalog.to_jsonb(p) from public.profiles p where p.id = v_uid),
    'enrollments', coalesce((select pg_catalog.jsonb_agg(e) from public.user_exam_enrollments e where e.user_id = v_uid), '[]'::jsonb),
    'stats',       coalesce((select pg_catalog.jsonb_agg(s) from public.user_exam_stats s where s.user_id = v_uid), '[]'::jsonb),
    'attempts',    coalesce((select pg_catalog.jsonb_agg(a) from public.quiz_attempts a where a.user_id = v_uid), '[]'::jsonb),
    'notes',       coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('mcq_id', ump.mcq_id, 'exam_id', ump.exam_id, 'bookmarked', ump.bookmarked, 'note', ump.user_note))
        from public.user_mcq_progress ump
       where ump.user_id = v_uid and (ump.bookmarked = true or ump.user_note <> '')
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.request_account_deletion()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  update public.profiles
     set deletion_requested_at = pg_catalog.now()
   where id = v_uid;
end;
$$;

-- ============================================================================
-- 9. Explicit RPC Execute Grants
-- ============================================================================
revoke all on function public.get_public_job_samples(text) from public;
grant execute on function public.get_public_job_samples(text) to anon, authenticated;

revoke all on function public.enroll_in_job(integer, date, integer)                         from public, anon;
revoke all on function public.get_my_jobs()                                                 from public, anon;
revoke all on function public.get_job_progress(integer)                                     from public, anon;
revoke all on function public.get_prepare_pool_counts(integer, integer[])                   from public, anon;
revoke all on function public.create_prepare_session(integer, jsonb, boolean)               from public, anon;
revoke all on function public.check_prepare_answer(uuid, integer, char, integer, public.answer_confidence) from public, anon;
revoke all on function public.finish_prepare_session(uuid)                                  from public, anon;
revoke all on function public.create_mock_session(integer, text)                            from public, anon;
revoke all on function public.save_mock_draft(uuid, jsonb, integer)                         from public, anon;
revoke all on function public.submit_mock_session(uuid, jsonb)                              from public, anon;
revoke all on function public.get_session_state(uuid)                                       from public, anon;
revoke all on function public.get_session_review(uuid, text)                                from public, anon;
revoke all on function public.search_job_bank_paginated(integer, integer, text, text, integer, integer) from public, anon;
revoke all on function public.toggle_mcq_bookmark(bigint, boolean)                          from public, anon;
revoke all on function public.save_mcq_note(bigint, text)                                   from public, anon;
revoke all on function public.submit_mcq_report(bigint, public.report_reason, text, uuid)   from public, anon;
revoke all on function public.reset_my_job_progress(integer, text)                          from public, anon;
revoke all on function public.export_my_data()                                              from public, anon;
revoke all on function public.request_account_deletion()                                    from public, anon;

grant execute on function public.enroll_in_job(integer, date, integer)                         to authenticated;
grant execute on function public.get_my_jobs()                                                 to authenticated;
grant execute on function public.get_job_progress(integer)                                     to authenticated;
grant execute on function public.get_prepare_pool_counts(integer, integer[])                   to authenticated;
grant execute on function public.create_prepare_session(integer, jsonb, boolean)               to authenticated;
grant execute on function public.check_prepare_answer(uuid, integer, char, integer, public.answer_confidence) to authenticated;
grant execute on function public.finish_prepare_session(uuid)                                  to authenticated;
grant execute on function public.create_mock_session(integer, text)                            to authenticated;
grant execute on function public.save_mock_draft(uuid, jsonb, integer)                         to authenticated;
grant execute on function public.submit_mock_session(uuid, jsonb)                              to authenticated;
grant execute on function public.get_session_state(uuid)                                       to authenticated;
grant execute on function public.get_session_review(uuid, text)                                to authenticated;
grant execute on function public.search_job_bank_paginated(integer, integer, text, text, integer, integer) to authenticated;
grant execute on function public.toggle_mcq_bookmark(bigint, boolean)                          to authenticated;
grant execute on function public.save_mcq_note(bigint, text)                                   to authenticated;
grant execute on function public.submit_mcq_report(bigint, public.report_reason, text, uuid)   to authenticated;
grant execute on function public.reset_my_job_progress(integer, text)                          to authenticated;
grant execute on function public.export_my_data()                                              to authenticated;
grant execute on function public.request_account_deletion()                                    to authenticated;

commit;
