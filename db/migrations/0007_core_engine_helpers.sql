-- ============================================================================
-- 0007_core_engine_helpers.sql
-- Purpose: Shared Internal Engine (`private` schema, `search_path = ''`):
--          1) Fixed-window rate limiter (`private.check_rate_limit`)
--          2) Context-aware option shuffler (`private.build_option_layout`)
--          3) 5-State MCQ Mastery + Spaced Repetition state machine
--          4) Enrollment auto-seeder for `user_exam_stats` / `user_subject_stats`
--          5) Exact Readiness & Rollup Recomputer (`private.recompute_user_exam_stats`)
--          6) Retroactive single-pair progress replayer (`private.rebuild_mcq_progress_for_pair`)
--          7) Shared Per-Job Progress Dashboard Builder (`private.build_job_progress`)
--             reused identically by candidate `get_job_progress` and Superadmin User-360!
-- ============================================================================

begin;

-- ============================================================================
-- 1. Rate Limiter (DB-level defense-in-depth against direct PostgREST scraping)
-- ============================================================================
create or replace function private.check_rate_limit(
  p_actor_key   text,
  p_action_name text,
  p_window_sec  integer,
  p_max_hits    integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bucket timestamptz;
  v_hits   integer;
begin
  v_bucket := pg_catalog.to_timestamp(
    pg_catalog.floor(extract(epoch from pg_catalog.now()) / greatest(1, p_window_sec)) * greatest(1, p_window_sec)
  );

  insert into private.rate_limit_buckets (actor_key, action_name, window_start, hit_count)
  values (p_actor_key, p_action_name, v_bucket, 1)
  on conflict (actor_key, action_name, window_start)
  do update set hit_count = private.rate_limit_buckets.hit_count + 1
  returning hit_count into v_hits;

  if v_hits > p_max_hits then
    raise exception 'rate_limit_exceeded: too many % requests, please wait briefly', p_action_name
      using errcode = 'P0001';
  end if;
end;
$$;

-- ============================================================================
-- 2. Context-Aware Option Layout Builder
--    Keeps canonical A..D/E order when any option references position ("All of the above",
--    "None of these", "Both A and B"); randomly shuffles non-empty options otherwise.
-- ============================================================================
create or replace function private.build_option_layout(
  p_opt_a text,
  p_opt_b text,
  p_opt_c text,
  p_opt_d text,
  p_opt_e text
)
returns char(1)[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_keys char(1)[] := array[]::char(1)[];
  v_all_text text;
begin
  if pg_catalog.btrim(coalesce(p_opt_a, '')) <> '' then v_keys := array_append(v_keys, 'A'::char(1)); end if;
  if pg_catalog.btrim(coalesce(p_opt_b, '')) <> '' then v_keys := array_append(v_keys, 'B'::char(1)); end if;
  if pg_catalog.btrim(coalesce(p_opt_c, '')) <> '' then v_keys := array_append(v_keys, 'C'::char(1)); end if;
  if pg_catalog.btrim(coalesce(p_opt_d, '')) <> '' then v_keys := array_append(v_keys, 'D'::char(1)); end if;
  if pg_catalog.btrim(coalesce(p_opt_e, '')) <> '' then v_keys := array_append(v_keys, 'E'::char(1)); end if;

  v_all_text := coalesce(p_opt_a, '') || ' | ' || coalesce(p_opt_b, '') || ' | ' ||
                coalesce(p_opt_c, '') || ' | ' || coalesce(p_opt_d, '') || ' | ' || coalesce(p_opt_e, '');

  if v_all_text ~* '\m(all of (the )?(above|these)|none of (the )?(above|these)|both [a-e] (&|and) [a-e]|[a-d] and [a-d] both)\M' then
    return v_keys;
  end if;

  return array(
    select k
      from unnest(v_keys) as k
     order by pg_catalog.random()
  );
end;
$$;

-- Helper: Builds `{label, key, text}` array in `option_layout` order for client rendering
create or replace function private.render_mcq_options(
  p_layout char(1)[],
  p_opt_a  text,
  p_opt_b  text,
  p_opt_c  text,
  p_opt_d  text,
  p_opt_e  text
)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'label', chr(64 + ord::integer),  -- Display bubble letter A, B, C, D, E
        'key',   opt_key,                 -- Canonical option key submitted back by client
        'text',  case opt_key
                   when 'A' then p_opt_a
                   when 'B' then p_opt_b
                   when 'C' then p_opt_c
                   when 'D' then p_opt_d
                   when 'E' then p_opt_e
                 end
      )
      order by ord
    ),
    '[]'::jsonb
  )
  from unnest(p_layout) with ordinality as u(opt_key, ord);
$$;

-- ============================================================================
-- 3. 5-State MCQ Mastery & Spaced Repetition State Machine
--    States: `unseen` -> `correct1` | `wrong` -> `recovering` -> `mastered`
--    Wrong pool = `wrong` + `recovering` (must answer right TWICE consecutively to clear).
--    Guessed-correct (`confidence = 'guess'`) does NOT advance mastery streak!
--    Spaced intervals: wrong = +1d, recovering = +3d, mastered-from-wrong = +7d, +14d.
-- ============================================================================
create or replace function private.compute_next_mcq_state(
  p_old_state   public.mcq_mastery_state,
  p_old_consec  integer,
  p_is_correct  boolean,
  p_confidence  public.answer_confidence,
  p_now         timestamptz default now()
)
returns table (
  new_state      public.mcq_mastery_state,
  new_consec     integer,
  next_review_at timestamptz
)
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_state  public.mcq_mastery_state := coalesce(p_old_state, 'unseen');
  v_consec integer := coalesce(p_old_consec, 0);
begin
  if not coalesce(p_is_correct, false) then
    return query select
      'wrong'::public.mcq_mastery_state,
      0,
      p_now + interval '1 day';
    return;
  end if;

  -- Answered correctly, but flagged as a guess: do not advance streak or clear wrong pool
  if p_confidence = 'guess' then
    if v_state = 'unseen' then
      return query select 'correct1'::public.mcq_mastery_state, 0, p_now + interval '1 day';
    elsif v_state in ('wrong', 'recovering') then
      return query select v_state, v_consec, p_now + interval '1 day';
    else
      return query select v_state, v_consec, null::timestamptz;
    end if;
    return;
  end if;

  -- Confident / normal correct answer
  case v_state
    when 'unseen' then
      return query select 'correct1'::public.mcq_mastery_state, 1, null::timestamptz;
    when 'correct1' then
      return query select 'mastered'::public.mcq_mastery_state, 2, null::timestamptz;
    when 'wrong' then
      return query select 'recovering'::public.mcq_mastery_state, 1, p_now + interval '3 days';
    when 'recovering' then
      return query select 'mastered'::public.mcq_mastery_state, 2, p_now + interval '7 days';
    when 'mastered' then
      return query select
        'mastered'::public.mcq_mastery_state,
        v_consec + 1,
        case when v_consec = 2 then p_now + interval '14 days' else null::timestamptz end;
  end case;
end;
$$;

-- ============================================================================
-- 4. Enrollment Auto-Seeder Trigger (Initializes 0-Row Stats on Job Enroll)
-- ============================================================================
create or replace function private.tg_seed_enrollment_stats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_exam_stats (user_id, exam_id)
  values (new.user_id, new.exam_id)
  on conflict (user_id, exam_id) do nothing;

  insert into public.user_subject_stats (user_id, exam_id, subject_id)
  select new.user_id, new.exam_id, s.id
    from public.subjects s
   where s.exam_id = new.exam_id
     and s.is_active = true
  on conflict (user_id, exam_id, subject_id) do nothing;

  return new;
end;
$$;

drop trigger if exists enrollments_seed_stats on public.user_exam_enrollments;
create trigger enrollments_seed_stats
  after insert on public.user_exam_enrollments
  for each row execute function private.tg_seed_enrollment_stats();

-- ============================================================================
-- 5. Apply Single Answer Effect (Upserts `user_mcq_progress`, PKT Daily Activity, & Streak)
-- ============================================================================
create or replace function private.apply_answer_to_progress(
  p_user_id       uuid,
  p_exam_id       integer,
  p_subject_id    integer,
  p_mcq_id        bigint,
  p_is_correct    boolean,
  p_confidence    public.answer_confidence,
  p_is_mock       boolean,
  p_time_spent_ms integer,
  p_answered_at   timestamptz default now()
)
returns table (
  prev_state public.mcq_mastery_state,
  curr_state public.mcq_mastery_state
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_state   public.mcq_mastery_state := 'unseen';
  v_old_consec  integer := 0;
  v_new_state   public.mcq_mastery_state;
  v_new_consec  integer;
  v_next_rev    timestamptz;
  v_tz          text;
  v_today       date;
  v_last_date   date;
  v_streak      integer;
  v_longest     integer;
  v_sec         integer;
begin
  select ump.state, ump.consecutive_correct
    into v_old_state, v_old_consec
    from public.user_mcq_progress ump
   where ump.user_id = p_user_id
     and ump.mcq_id  = p_mcq_id
     for update;

  if not found then
    v_old_state  := 'unseen';
    v_old_consec := 0;
  end if;

  select s.new_state, s.new_consec, s.next_review_at
    into v_new_state, v_new_consec, v_next_rev
    from private.compute_next_mcq_state(v_old_state, v_old_consec, p_is_correct, p_confidence, p_answered_at) s;

  insert into public.user_mcq_progress (
    user_id, mcq_id, exam_id, subject_id,
    times_attempted, times_correct, times_wrong, consecutive_correct,
    state, seen_in_mock, first_seen_at, last_answered_at, next_review_at
  )
  values (
    p_user_id, p_mcq_id, p_exam_id, p_subject_id,
    1,
    case when p_is_correct then 1 else 0 end,
    case when p_is_correct then 0 else 1 end,
    v_new_consec,
    v_new_state,
    p_is_mock,
    p_answered_at,
    p_answered_at,
    v_next_rev
  )
  on conflict (user_id, mcq_id) do update
    set times_attempted     = public.user_mcq_progress.times_attempted + 1,
        times_correct       = public.user_mcq_progress.times_correct + (case when p_is_correct then 1 else 0 end),
        times_wrong         = public.user_mcq_progress.times_wrong   + (case when p_is_correct then 0 else 1 end),
        consecutive_correct = v_new_consec,
        state               = v_new_state,
        seen_in_mock        = public.user_mcq_progress.seen_in_mock or p_is_mock,
        first_seen_at       = coalesce(public.user_mcq_progress.first_seen_at, p_answered_at),
        last_answered_at    = p_answered_at,
        next_review_at      = v_next_rev,
        updated_at          = pg_catalog.now();

  -- Clamp per-question study seconds to [0, 300] so an idle open tab never inflates study hours
  v_sec := least(300, greatest(0, coalesce(p_time_spent_ms, 0) / 1000));

  select p.timezone, p.last_active_date, p.streak_days, p.longest_streak_days
    into v_tz, v_last_date, v_streak, v_longest
    from public.profiles p
   where p.id = p_user_id
     for update;

  v_today := private.local_today(v_tz);

  insert into public.user_daily_activity (
    user_id, exam_id, day,
    answers_count, correct_count, prepare_answers, study_seconds
  )
  values (
    p_user_id, p_exam_id, v_today,
    1,
    case when p_is_correct then 1 else 0 end,
    case when p_is_mock then 0 else 1 end,
    v_sec
  )
  on conflict (user_id, exam_id, day) do update
    set answers_count   = public.user_daily_activity.answers_count + 1,
        correct_count   = public.user_daily_activity.correct_count + (case when p_is_correct then 1 else 0 end),
        prepare_answers = public.user_daily_activity.prepare_answers + (case when p_is_mock then 0 else 1 end),
        study_seconds   = public.user_daily_activity.study_seconds + v_sec,
        updated_at      = pg_catalog.now();

  -- Update global streak on `profiles` (Asia/Karachi calendar day)
  if v_last_date is null or v_today > v_last_date then
    if v_last_date = (v_today - 1) then
      v_streak := coalesce(v_streak, 0) + 1;
    else
      v_streak := 1;
    end if;
    v_longest := greatest(coalesce(v_longest, 0), v_streak);

    update public.profiles
       set streak_days         = v_streak,
           longest_streak_days = v_longest,
           last_active_date    = v_today
     where id = p_user_id;
  end if;

  update public.user_exam_enrollments
     set last_active_at = pg_catalog.now()
   where user_id = p_user_id
     and exam_id = p_exam_id;

  return query select v_old_state, v_new_state;
end;
$$;

-- ============================================================================
-- 6. Exact Per-Job Rollup & Readiness Recomputer (`PRODUCT_RESEARCH_UX_SPEC.md` §7.3)
--    Formula:
--      With >=1 Full Mock:  Readiness = 0.45 * M_w + 0.35 * S_mock + 0.20 * A_recent
--      Without Full Mock:   Readiness = 0.65 * M_w + 0.35 * A_recent
--    Scoped strictly to `(p_user_id, p_exam_id)` — never touches any other job!
-- ============================================================================
create or replace function private.recompute_user_exam_stats(
  p_user_id uuid,
  p_exam_id integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mw             numeric(5,2) := 0;
  v_smock          numeric(5,2);
  v_arecent        numeric(5,2) := 0;
  v_readiness      numeric(5,2) := 0;
  v_mocks_full     integer := 0;
  v_mocks_mini     integer := 0;
  v_prep_completed integer := 0;
  v_last_mock_pct  numeric(5,2);
  v_best_mock_pct  numeric(5,2);
  v_study_sec      bigint := 0;
  v_last_day       date;
  v_job_streak     integer := 0;
  v_tz             text;
  v_today          date;
begin
  -- 1. Refresh `user_subject_stats` for every active subject of `p_exam_id`
  insert into public.user_subject_stats (
    user_id, exam_id, subject_id,
    seen_count, correct1_count, wrong_pool_count, mastered_count,
    answers_total, answers_correct, mastery_pct, accuracy_pct, updated_at
  )
  select
    p_user_id,
    p_exam_id,
    s.id,
    count(ump.mcq_id) filter (where ump.state <> 'unseen')::integer as seen_count,
    count(ump.mcq_id) filter (where ump.state = 'correct1')::integer as correct1_count,
    count(ump.mcq_id) filter (where ump.state in ('wrong', 'recovering'))::integer as wrong_pool_count,
    count(ump.mcq_id) filter (where ump.state = 'mastered')::integer as mastered_count,
    coalesce(sum(ump.times_attempted), 0)::integer as answers_total,
    coalesce(sum(ump.times_correct), 0)::integer   as answers_correct,
    least(
      100.00,
      round(
        100.0 * (
          count(ump.mcq_id) filter (where ump.state = 'mastered') +
          0.5 * count(ump.mcq_id) filter (where ump.state = 'correct1')
        ) / greatest(1, s.question_count),
        2
      )
    )::numeric(5,2) as mastery_pct,
    case
      when coalesce(sum(ump.times_attempted), 0) > 0 then
        round(100.0 * sum(ump.times_correct) / sum(ump.times_attempted), 2)::numeric(5,2)
      else 0.00
    end as accuracy_pct,
    pg_catalog.now()
  from public.subjects s
  left join public.user_mcq_progress ump
    on ump.user_id    = p_user_id
   and ump.exam_id    = p_exam_id
   and ump.subject_id = s.id
  where s.exam_id   = p_exam_id
    and s.is_active = true
  group by s.id, s.question_count
  on conflict (user_id, exam_id, subject_id) do update
    set seen_count       = excluded.seen_count,
        correct1_count   = excluded.correct1_count,
        wrong_pool_count = excluded.wrong_pool_count,
        mastered_count   = excluded.mastered_count,
        answers_total    = excluded.answers_total,
        answers_correct  = excluded.answers_correct,
        mastery_pct      = excluded.mastery_pct,
        accuracy_pct     = excluded.accuracy_pct,
        updated_at       = pg_catalog.now();

  -- 2. Compute syllabus-weighted mastery $M_w$ across subjects
  with subj_weights as (
    select
      uss.mastery_pct,
      case
        when sum(s.weight_pct) over () > 0      then s.weight_pct::numeric / sum(s.weight_pct) over ()
        when sum(s.mock_allocation) over () > 0 then s.mock_allocation::numeric / sum(s.mock_allocation) over ()
        when sum(s.question_count) over () > 0  then s.question_count::numeric / sum(s.question_count) over ()
        else 1.0 / greatest(1, count(*) over ())
      end as norm_w
    from public.subjects s
    join public.user_subject_stats uss
      on uss.user_id    = p_user_id
     and uss.exam_id    = p_exam_id
     and uss.subject_id = s.id
    where s.exam_id   = p_exam_id
      and s.is_active = true
  )
  select coalesce(round(sum(mastery_pct * norm_w), 2), 0)::numeric(5,2)
    into v_mw
    from subj_weights;

  -- 3. Compute Mock metrics & $S_{mock}$ (average of last 3 full mocks, clamped 0..100)
  select
    count(*) filter (where qa.mode = 'mock_full')::integer,
    count(*) filter (where qa.mode = 'mock_mini')::integer,
    count(*) filter (where qa.mode = 'prepare')::integer,
    max(qa.percentage) filter (where qa.mode = 'mock_full')
  into v_mocks_full, v_mocks_mini, v_prep_completed, v_best_mock_pct
  from public.quiz_attempts qa
  where qa.user_id = p_user_id
    and qa.exam_id = p_exam_id;

  select qa.percentage
    into v_last_mock_pct
    from public.quiz_attempts qa
   where qa.user_id = p_user_id
     and qa.exam_id = p_exam_id
     and qa.mode    = 'mock_full'
   order by qa.created_at desc
   limit 1;

  if v_mocks_full > 0 then
    select round(avg(least(100.0, greatest(0.0, sub.percentage))), 2)::numeric(5,2)
      into v_smock
      from (
        select qa.percentage
          from public.quiz_attempts qa
         where qa.user_id = p_user_id
           and qa.exam_id = p_exam_id
           and qa.mode    = 'mock_full'
         order by qa.created_at desc
         limit 3
      ) sub;
  else
    v_smock := null;
  end if;

  -- 4. Compute $A_{recent}$ (accuracy over last 200 answered questions in this job)
  select coalesce(
    round(100.0 * count(*) filter (where r.is_correct = true) / nullif(count(*), 0), 2),
    0
  )::numeric(5,2)
  into v_arecent
  from (
    select si.is_correct
      from public.session_items si
     where si.user_id         = p_user_id
       and si.exam_id         = p_exam_id
       and si.selected_option is not null
       and si.answered_at     is not null
       and si.is_correct      is not null
     order by si.answered_at desc
     limit 200
  ) r;

  -- 5. Combine into 0..100 Readiness score
  if v_smock is not null then
    v_readiness := least(100.00, greatest(0.00, round(0.45 * v_mw + 0.35 * v_smock + 0.20 * v_arecent, 2)));
  else
    v_readiness := least(100.00, greatest(0.00, round(0.65 * v_mw + 0.35 * v_arecent, 2)));
  end if;

  -- 6. Compute total study seconds & consecutive per-job streak
  select coalesce(sum(uda.study_seconds), 0)::bigint, max(uda.day)
    into v_study_sec, v_last_day
    from public.user_daily_activity uda
   where uda.user_id = p_user_id
     and uda.exam_id = p_exam_id
     and uda.answers_count > 0;

  select p.timezone into v_tz from public.profiles p where p.id = p_user_id;
  v_today := private.local_today(v_tz);

  if v_last_day is not null and v_last_day >= (v_today - 1) then
    with active_days as (
      select uda.day,
             uda.day - (row_number() over (order by uda.day))::integer as grp
        from public.user_daily_activity uda
       where uda.user_id = p_user_id
         and uda.exam_id = p_exam_id
         and uda.answers_count > 0
    )
    select count(*)::integer
      into v_job_streak
      from active_days
     where grp = (select grp from active_days where day = v_last_day);
  else
    v_job_streak := 0;
  end if;

  -- 7. Upsert `user_exam_stats`
  insert into public.user_exam_stats (
    user_id, exam_id,
    seen_count, correct1_count, wrong_pool_count, mastered_count,
    bookmarked_count, due_review_count,
    answers_total, answers_correct, study_seconds,
    prepare_sessions_completed, mocks_full_completed, mocks_mini_completed,
    last_mock_pct, best_mock_pct,
    mastery_weighted_pct, mock_avg_last3_pct, recent_accuracy_pct, readiness_score,
    job_streak_days, last_studied_day, updated_at
  )
  select
    p_user_id,
    p_exam_id,
    count(*) filter (where ump.state <> 'unseen')::integer,
    count(*) filter (where ump.state = 'correct1')::integer,
    count(*) filter (where ump.state in ('wrong', 'recovering'))::integer,
    count(*) filter (where ump.state = 'mastered')::integer,
    count(*) filter (where ump.bookmarked = true)::integer,
    count(*) filter (
      where ump.state in ('wrong', 'recovering')
        and (ump.next_review_at is null or ump.next_review_at <= pg_catalog.now())
    )::integer,
    coalesce(sum(ump.times_attempted), 0)::integer,
    coalesce(sum(ump.times_correct), 0)::integer,
    v_study_sec,
    v_prep_completed,
    v_mocks_full,
    v_mocks_mini,
    v_last_mock_pct,
    v_best_mock_pct,
    v_mw,
    v_smock,
    v_arecent,
    v_readiness,
    v_job_streak,
    v_last_day,
    pg_catalog.now()
  from public.user_mcq_progress ump
  where ump.user_id = p_user_id
    and ump.exam_id = p_exam_id
  on conflict (user_id, exam_id) do update
    set seen_count                 = excluded.seen_count,
        correct1_count             = excluded.correct1_count,
        wrong_pool_count           = excluded.wrong_pool_count,
        mastered_count             = excluded.mastered_count,
        bookmarked_count           = excluded.bookmarked_count,
        due_review_count           = excluded.due_review_count,
        answers_total              = excluded.answers_total,
        answers_correct            = excluded.answers_correct,
        study_seconds              = excluded.study_seconds,
        prepare_sessions_completed = excluded.prepare_sessions_completed,
        mocks_full_completed       = excluded.mocks_full_completed,
        mocks_mini_completed       = excluded.mocks_mini_completed,
        last_mock_pct              = excluded.last_mock_pct,
        best_mock_pct              = excluded.best_mock_pct,
        mastery_weighted_pct       = excluded.mastery_weighted_pct,
        mock_avg_last3_pct         = excluded.mock_avg_last3_pct,
        recent_accuracy_pct        = excluded.recent_accuracy_pct,
        readiness_score            = excluded.readiness_score,
        job_streak_days            = excluded.job_streak_days,
        last_studied_day           = excluded.last_studied_day,
        updated_at                 = pg_catalog.now();
end;
$$;

-- ============================================================================
-- 7. Retroactive Progress Replayer for `(p_user_id, p_mcq_id)`
--    Replays every answered `session_items` row chronologically when an admin
--    fixes an MCQ answer key (`admin_fix_mcq_key`), preserving bookmarks & notes!
-- ============================================================================
create or replace function private.rebuild_mcq_progress_for_pair(
  p_user_id uuid,
  p_mcq_id  bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exam_id     integer;
  v_subject_id  integer;
  v_state       public.mcq_mastery_state := 'unseen';
  v_consec      integer := 0;
  v_next_rev    timestamptz := null;
  v_attempts    integer := 0;
  v_correct     integer := 0;
  v_wrong       integer := 0;
  v_seen_mock   boolean := false;
  v_first_seen  timestamptz := null;
  v_last_seen   timestamptz := null;
  r             record;
begin
  select m.exam_id, m.subject_id
    into v_exam_id, v_subject_id
    from public.mcqs m
   where m.id = p_mcq_id;

  if not found then return; end if;

  for r in
    select
      si.is_correct,
      si.confidence,
      si.answered_at,
      (qs.mode in ('mock_full', 'mock_mini')) as is_mock
    from public.session_items si
    join public.quiz_sessions qs on qs.id = si.session_id
    where si.user_id         = p_user_id
      and si.mcq_id          = p_mcq_id
      and si.selected_option is not null
      and si.answered_at     is not null
      and (qs.mode = 'prepare' or qs.submitted_at is not null)
    order by si.answered_at asc, si.seq_no asc
  loop
    v_attempts   := v_attempts + 1;
    v_correct    := v_correct + (case when r.is_correct then 1 else 0 end);
    v_wrong      := v_wrong   + (case when r.is_correct then 0 else 1 end);
    v_seen_mock  := v_seen_mock or r.is_mock;
    v_first_seen := coalesce(v_first_seen, r.answered_at);
    v_last_seen  := r.answered_at;

    select s.new_state, s.new_consec, s.next_review_at
      into v_state, v_consec, v_next_rev
      from private.compute_next_mcq_state(v_state, v_consec, r.is_correct, r.confidence, r.answered_at) s;
  end loop;

  if v_attempts > 0 then
    insert into public.user_mcq_progress (
      user_id, mcq_id, exam_id, subject_id,
      times_attempted, times_correct, times_wrong, consecutive_correct,
      state, seen_in_mock, first_seen_at, last_answered_at, next_review_at
    )
    values (
      p_user_id, p_mcq_id, v_exam_id, v_subject_id,
      v_attempts, v_correct, v_wrong, v_consec,
      v_state, v_seen_mock, v_first_seen, v_last_seen, v_next_rev
    )
    on conflict (user_id, mcq_id) do update
      set times_attempted     = excluded.times_attempted,
          times_correct       = excluded.times_correct,
          times_wrong         = excluded.times_wrong,
          consecutive_correct = excluded.consecutive_correct,
          state               = excluded.state,
          seen_in_mock        = excluded.seen_in_mock,
          first_seen_at       = excluded.first_seen_at,
          last_answered_at    = excluded.last_answered_at,
          next_review_at      = excluded.next_review_at,
          updated_at          = pg_catalog.now();
  end if;
end;
$$;

-- ============================================================================
-- 8. Shared Per-Job Progress Dashboard Builder (`private.build_job_progress`)
--    Single source of truth rendered on BOTH `/jobs/[slug]/progress` AND
--    Superadmin `/admin/users/[id]` Job Tabs (<50ms from indexed rollup tables).
-- ============================================================================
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

  if v_eff_date is not null then
    v_days_left := (v_eff_date - v_today);
  end if;

  v_unseen := greatest(0, v_exam.total_mcqs - coalesce(v_stats.seen_count, 0));

  -- Readiness Band Label (`PRODUCT_RESEARCH_UX_SPEC.md` §7.3)
  v_band := case
    when coalesce(v_stats.answers_total, 0) < 20 then 'Unlocking (answer 20 MCQs)'
    when coalesce(v_stats.readiness_score, 0) >= greatest(80, v_enroll.target_score) then 'Exam ready'
    when coalesce(v_stats.readiness_score, 0) >= 65 then 'Almost ready'
    when coalesce(v_stats.readiness_score, 0) >= 40 then 'Building'
    else 'Getting started'
  end;

  -- Last 7 days accuracy for this job
  select coalesce(
    round(100.0 * sum(uda.correct_count) / nullif(sum(uda.answers_count), 0), 2),
    0
  )::numeric(5,2)
  into v_acc_7d
  from public.user_daily_activity uda
  where uda.user_id = p_user_id
    and uda.exam_id = p_exam_id
    and uda.day >= (v_today - 6);

  -- Subject Ledger (sorted weakest mastery first, weighted by syllabus importance)
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'subject_id',       s.id,
        'slug',             s.slug,
        'name',             s.name,
        'weight_label',     s.syllabus_weight_label,
        'weight_pct',       s.weight_pct,
        'mock_allocation',  s.mock_allocation,
        'total_mcqs',       s.question_count,
        'seen_count',       coalesce(uss.seen_count, 0),
        'unseen_count',     greatest(0, s.question_count - coalesce(uss.seen_count, 0)),
        'correct1_count',   coalesce(uss.correct1_count, 0),
        'wrong_pool_count', coalesce(uss.wrong_pool_count, 0),
        'mastered_count',   coalesce(uss.mastered_count, 0),
        'coverage_pct',     round(100.0 * coalesce(uss.seen_count, 0) / greatest(1, s.question_count), 1),
        'mastery_pct',      coalesce(uss.mastery_pct, 0),
        'accuracy_pct',     coalesce(uss.accuracy_pct, 0)
      )
      order by coalesce(uss.mastery_pct, 0) asc, s.weight_pct desc, s.display_order asc
    ),
    '[]'::jsonb
  )
  into v_subjects
  from public.subjects s
  left join public.user_subject_stats uss
    on uss.user_id    = p_user_id
   and uss.exam_id    = p_exam_id
   and uss.subject_id = s.id
  where s.exam_id   = p_exam_id
    and s.is_active = true;

  -- Mock Score Trend (chronological, up to last 25 mocks for chart)
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(m) order by m.created_at asc), '[]'::jsonb)
    into v_mocks
    from (
      select
        qa.id as attempt_id,
        qa.session_id,
        qa.mode,
        qa.title,
        qa.final_score,
        qa.max_score,
        qa.percentage,
        qa.correct,
        qa.wrong,
        qa.skipped,
        qa.duration_seconds,
        qa.created_at
      from public.quiz_attempts qa
      where qa.user_id = p_user_id
        and qa.exam_id = p_exam_id
        and qa.mode in ('mock_full', 'mock_mini')
      order by qa.created_at desc
      limit 25
    ) m;

  -- 12-Week (84-Day) Kashi Tile Activity Heatmap (PKT days)
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'day',           uda.day,
        'answers_count', uda.answers_count,
        'correct_count', uda.correct_count,
        'study_seconds', uda.study_seconds,
        'mocks',         uda.mocks_completed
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

  -- Unfinished Prepare Session (powers the "Continue: Prepare (12/30 left)" card on Job Hub)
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
      'prepare_sessions_completed', coalesce(v_stats.prepare_sessions_completed, 0),
      'mocks_full_completed',       coalesce(v_stats.mocks_full_completed, 0),
      'mocks_mini_completed',       coalesce(v_stats.mocks_mini_completed, 0),
      'last_mock_pct',              v_stats.last_mock_pct,
      'best_mock_pct',              v_stats.best_mock_pct,
      'today_answers',              coalesce((
        select uda.answers_count from public.user_daily_activity uda
         where uda.user_id = p_user_id and uda.exam_id = p_exam_id and uda.day = v_today
      ), 0),
      'heatmap_84d',                v_heatmap
    ),
    'subjects',              v_subjects,
    'mock_trend',            v_mocks,
    'active_prepare_session', v_active_prep
  );
end;
$$;

commit;
