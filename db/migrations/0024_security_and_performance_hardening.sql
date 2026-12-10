-- ============================================================================
-- db/migrations/0024_security_and_performance_hardening.sql
-- Purpose: Security, concurrency, rate-limit, and query performance hardening:
--   1. Revoke direct REST INSERT on user_exam_enrollments & mcq_reports
--      so free-plan job limits and report rate limits cannot be bypassed.
--   2. Harden private.record_user_event & public.log_user_activity against
--      client IP spoofing, suspended-user writes, and JSONB log flooding.
--   3. Close free daily Prepare quota multi-session bypass and Mock limit race
--      via transaction-scoped advisory locks and answer-time quota checks.
--   4. Key anonymous public sample rate limits per client IP instead of one
--      global 'anon' bucket.
--   5. Add covering indexes on hot FKs & profile trigram search columns.
--   6. Remove write-amplifying audit inserts from high-frequency read RPCs
--      (admin_get_platform_overview, admin_list_users).
--   7. Schedule pg_cron maintenance jobs when pg_cron extension is enabled.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Close direct REST INSERT bypasses (force writes through guarded RPCs)
-- ----------------------------------------------------------------------------
revoke insert on public.user_exam_enrollments from authenticated;
revoke insert on public.mcq_reports from authenticated;

drop policy if exists own_enroll_insert on public.user_exam_enrollments;
drop policy if exists own_reports_insert on public.mcq_reports;

-- ----------------------------------------------------------------------------
-- 2. Harden activity logging against IP spoofing, suspended accounts & bloat
-- ----------------------------------------------------------------------------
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
set search_path to ''
as $function$
declare
  v_ip   text;
  v_meta jsonb := coalesce(p_metadata, '{}'::jsonb) - 'ip';
begin
  if p_user_id is null then
    return;
  end if;

  -- Never trust client-supplied p_metadata->>'ip'; derive strictly from request headers.
  v_ip := coalesce(private.request_client_ip(), '');

  if pg_catalog.octet_length(v_meta::text) > 4096 then
    v_meta := pg_catalog.jsonb_build_object('truncated', true);
  end if;

  insert into private.user_activity_log (user_id, exam_id, event_type, path, ip_address, metadata)
  values (
    p_user_id,
    p_exam_id,
    p_event_type,
    pg_catalog.substr(coalesce(p_path, ''), 1, 240),
    pg_catalog.substr(v_ip, 1, 64),
    v_meta
  );
end;
$function$;

create or replace function public.log_user_activity(
  p_event_type text,
  p_exam_id    integer default null,
  p_path       text default '',
  p_metadata   jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not private.is_active_account() then
    return;
  end if;

  if p_event_type not in (
    'login', 'logout', 'bookmark', 'save_note',
    'bank_search', 'data_export', 'job_reset', 'profile_update', 'page_visit'
  ) then
    raise exception 'invalid_activity_event' using errcode = '22023';
  end if;

  if pg_catalog.octet_length(coalesce(p_metadata, '{}'::jsonb)::text) > 4096 then
    raise exception 'activity_metadata_too_large' using errcode = '22023';
  end if;

  perform private.check_rate_limit(v_uid::text, 'activity_log', 60, 60);
  perform private.record_user_event(v_uid, p_event_type, p_exam_id, p_path, p_metadata);
end;
$function$;

-- ----------------------------------------------------------------------------
-- 3. Per-IP anonymous rate-limit bucket on public.get_public_job_samples
-- ----------------------------------------------------------------------------
create or replace function public.get_public_job_samples(p_exam_slug text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_exam_id integer;
  v_actor   text := coalesce(
    (select auth.uid())::text,
    'ip:' || nullif(private.request_client_ip(), ''),
    'anon'
  );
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
$function$;

-- ----------------------------------------------------------------------------
-- 4. Close free daily Prepare limit multi-session bypass & Mock limit race
-- ----------------------------------------------------------------------------
create or replace function public.create_prepare_session(
  p_exam_id           integer,
  p_config            jsonb default '{}'::jsonb,
  p_remember_defaults boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid              uuid := (select auth.uid());
  v_exam             record;
  v_tz               text;
  v_today            date;
  v_today_prep       integer := 0;
  v_today_reserved   integer := 0;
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

  -- Serialize session creation per (user, exam) to prevent concurrent free-quota races
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('prep:' || v_uid::text || ':' || p_exam_id::text)
  );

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

  -- Check free daily Prepare quota (answered today + unanswered reserved in active sessions today)
  v_is_paid := private.has_paid_entitlement(v_uid, p_exam_id);
  if not v_is_paid and v_exam.free_daily_mcq_limit > 0 then
    select p.timezone into v_tz from public.profiles p where p.id = v_uid;
    v_today := private.local_today(v_tz);

    select coalesce(uda.prepare_answers, 0)
      into v_today_prep
      from public.user_daily_activity uda
     where uda.user_id = v_uid and uda.exam_id = p_exam_id and uda.day = v_today;

    select count(*)::integer
      into v_today_reserved
      from public.session_items si
      join public.quiz_sessions qs on qs.id = si.session_id
     where qs.user_id = v_uid
       and qs.exam_id = p_exam_id
       and qs.mode    = 'prepare'
       and qs.status  = 'active'
       and (qs.started_at at time zone coalesce(nullif(v_tz, ''), 'Asia/Karachi'))::date = v_today
       and si.selected_option is null;

    if (v_today_prep + v_today_reserved) >= v_exam.free_daily_mcq_limit then
      raise exception 'free_daily_limit_reached: you have completed your % free Prepare MCQs today', v_exam.free_daily_mcq_limit
        using errcode = 'P0001';
    end if;
    v_req_count := least(v_req_count, v_exam.free_daily_mcq_limit - v_today_prep - v_today_reserved);
  end if;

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

  -- shortcut: ORDER BY random() scans per-exam pool; upgrade to subject_seq range sampling when any single exam exceeds 15,000 MCQs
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
$function$;

create or replace function public.check_prepare_answer(
  p_session_id      uuid,
  p_seq_no          integer,
  p_selected_option character,
  p_time_spent_ms   integer default 0,
  p_confidence      public.answer_confidence default null::public.answer_confidence
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid           uuid := (select auth.uid());
  v_sess          record;
  v_exam_limit    integer := 0;
  v_tz            text;
  v_today         date;
  v_today_prep    integer := 0;
  v_item          record;
  v_mcq           record;
  v_is_correct    boolean;
  v_prev_state    public.mcq_mastery_state;
  v_curr_state    public.mcq_mastery_state;
  v_reveal_at_end boolean;
  v_pause_reveal  boolean;
begin
  if v_uid is null or not private.is_active_account() then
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

  -- Enforce free daily Prepare limit at answer time too (prevents pre-opened session bypass)
  select coalesce(x.free_daily_mcq_limit, 0)
    into v_exam_limit
    from public.exams x
   where x.id = v_sess.exam_id;

  if v_exam_limit > 0 and not private.has_paid_entitlement(v_uid, v_sess.exam_id) then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext('prep_ans:' || v_uid::text || ':' || v_sess.exam_id::text)
    );
    select p.timezone into v_tz from public.profiles p where p.id = v_uid;
    v_today := private.local_today(v_tz);
    select coalesce(uda.prepare_answers, 0)
      into v_today_prep
      from public.user_daily_activity uda
     where uda.user_id = v_uid and uda.exam_id = v_sess.exam_id and uda.day = v_today;

    if v_today_prep >= v_exam_limit then
      raise exception 'free_daily_limit_reached: you have completed your % free Prepare MCQs today', v_exam_limit
        using errcode = 'P0001';
    end if;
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
$function$;

create or replace function public.create_mock_session(
  p_exam_id integer,
  p_kind    text default 'full'::text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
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
  v_used_mocks     integer := 0;
begin
  if v_uid is null or not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  -- Serialize mock creation per (user, exam) to prevent concurrent free_mock_limit races
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('mock:' || v_uid::text || ':' || p_exam_id::text)
  );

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

  -- Enforce free Full Mock limit across both submitted attempts and active unsubmitted full mocks
  if v_mode = 'mock_full' and not private.has_paid_entitlement(v_uid, p_exam_id) and v_exam.free_mock_limit > 0 then
    select count(*)::integer
      into v_used_mocks
      from public.quiz_sessions qs
     where qs.user_id = v_uid
       and qs.exam_id = p_exam_id
       and qs.mode    = 'mock_full'
       and qs.status in ('active', 'completed', 'expired');

    if v_used_mocks >= v_exam.free_mock_limit then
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

  -- shortcut: ORDER BY random() scans per-exam pool; upgrade to subject_seq range sampling when any single exam exceeds 15,000 MCQs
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
          coalesce(ump.seen_in_mock, false) asc,
          (coalesce(ump.state, 'unseen') = 'unseen') desc,
          ump.last_answered_at asc nulls first,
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
$function$;

-- ----------------------------------------------------------------------------
-- 5. Remove write-amplifying audit inserts from high-frequency admin read RPCs
-- ----------------------------------------------------------------------------
create or replace function public.admin_get_platform_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_today date := private.local_today('Asia/Karachi');
  v_jobs  jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin required' using errcode = '42501';
  end if;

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
$function$;

create or replace function public.admin_list_users(
  p_query         text default ''::text,
  p_exam_id       integer default null::integer,
  p_status        public.account_status default null::public.account_status,
  p_paid_only     boolean default false,
  p_readiness_min numeric default null::numeric,
  p_readiness_max numeric default null::numeric,
  p_sort_by       text default 'last_active'::text,
  p_limit         integer default 25,
  p_offset        integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_is_super boolean := private.is_superadmin();
  v_q        text := pg_catalog.btrim(coalesce(p_query, ''));
  v_lim      integer := least(100, greatest(1, coalesce(p_limit, 25)));
  v_off      integer := greatest(0, coalesce(p_offset, 0));
  v_total    integer := 0;
  v_rows     jsonb;
begin
  if not private.is_support_or_superadmin() then
    raise exception 'forbidden: staff access required' using errcode = '42501';
  end if;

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
$function$;

-- ----------------------------------------------------------------------------
-- 6. Covering indexes for hot foreign keys & admin trigram user search
-- ----------------------------------------------------------------------------
create index if not exists idx_ump_mcq_id
  on public.user_mcq_progress (mcq_id);

create index if not exists idx_session_items_mcq_id
  on public.session_items (mcq_id);

create index if not exists idx_entitlements_exam_id
  on public.entitlements (exam_id)
  where exam_id is not null;

create index if not exists idx_mcq_reports_reporter_id
  on public.mcq_reports (reporter_id, created_at desc);

create index if not exists idx_profiles_active_exam_id
  on public.profiles (active_exam_id)
  where active_exam_id is not null;

create index if not exists idx_profiles_username_trgm
  on public.profiles using gin (username public.gin_trgm_ops);

create index if not exists idx_profiles_city_trgm
  on public.profiles using gin (city public.gin_trgm_ops);

create index if not exists idx_audit_exam_id
  on private.admin_audit_log (exam_id)
  where exam_id is not null;

create index if not exists idx_activity_exam_id
  on private.user_activity_log (exam_id)
  where exam_id is not null;

-- ----------------------------------------------------------------------------
-- 7. Schedule background maintenance jobs if pg_cron is enabled
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    if not exists (select 1 from cron.job where jobname = 'tayyari_expire_stale_sessions') then
      perform cron.schedule(
        'tayyari_expire_stale_sessions',
        '*/5 * * * *',
        'select private.expire_stale_sessions();'
      );
    end if;
    if not exists (select 1 from cron.job where jobname = 'tayyari_refresh_analytics') then
      perform cron.schedule(
        'tayyari_refresh_analytics',
        '*/15 * * * *',
        'select private.refresh_analytics_and_flag_items();'
      );
    end if;
  end if;
end $$;

commit;
