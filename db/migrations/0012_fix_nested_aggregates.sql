-- ============================================================================
-- 0012_fix_nested_aggregates.sql
-- Purpose: Fix PostgreSQL nested-aggregate queries (`jsonb_agg` wrapping
--          `count(*)`/`avg(...)` with `GROUP BY`) in:
--          1. `public.finish_prepare_session`
--          2. `public.get_session_review`
--          3. `public.admin_get_job_analytics`
-- ============================================================================

begin;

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
       set status        = 'completed',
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
        'subject_id',   sub.subject_id,
        'subject_name', sub.subject_name,
        'total',        sub.total,
        'correct',      sub.correct,
        'wrong',        sub.wrong,
        'skipped',      sub.skipped
      )
      order by sub.display_order asc
    ),
    '[]'::jsonb
  )
  into v_by_subj
  from (
    select
      s.id as subject_id,
      s.name as subject_name,
      s.display_order,
      count(*)::integer as total,
      count(*) filter (where si.is_correct = true)::integer as correct,
      count(*) filter (where si.is_correct = false)::integer as wrong,
      count(*) filter (where si.selected_option is null)::integer as skipped
    from public.session_items si
    join public.subjects s on s.id = si.subject_id
    where si.session_id = p_session_id
    group by s.id, s.name, s.display_order
  ) sub;

  return pg_catalog.jsonb_build_object(
    'attempt_id',           v_attempt_id,
    'session_id',           p_session_id,
    'total_questions',      v_sess.total_questions,
    'attempted',            v_attempted,
    'correct',              v_correct,
    'wrong',                v_wrong,
    'skipped',              v_skipped,
    'percentage',           v_pct,
    'duration_seconds',     v_duration,
    'avg_sec_per_answered', case when v_attempted > 0 then round(v_duration::numeric / v_attempted, 1) else 0 end,
    'exam_pace_sec',        round((v_exam.mock_duration_minutes * 60.0) / greatest(1, v_exam.mock_total_questions), 1),
    'newly_mastered',       v_mastered,
    'added_to_wrong',       v_wrong,
    'by_subject',           v_by_subj
  );
end;
$$;

create or replace function public.get_session_review(
  p_session_id uuid,
  p_filter     text default 'all'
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
        'subject_id',   sub.subject_id,
        'subject_name', sub.subject_name,
        'total',        sub.total,
        'correct',      sub.correct,
        'wrong',        sub.wrong,
        'skipped',      sub.skipped,
        'marks_earned', sub.marks_earned
      )
      order by sub.display_order asc
    ),
    '[]'::jsonb
  )
  into v_by_subj
  from (
    select
      s.id as subject_id,
      s.name as subject_name,
      s.display_order,
      count(*)::integer as total,
      count(*) filter (where si.is_correct = true)::integer as correct,
      count(*) filter (where si.is_correct = false)::integer as wrong,
      count(*) filter (where si.selected_option is null)::integer as skipped,
      round(
        count(*) filter (where si.is_correct = true) * v_sess.marks_per_correct -
        (case when v_sess.negative_marking then count(*) filter (where si.is_correct = false) * v_sess.penalty_per_wrong else 0 end),
        2
      ) as marks_earned
    from public.session_items si
    join public.subjects s on s.id = si.subject_id
    where si.session_id = p_session_id
    group by s.id, s.name, s.display_order
  ) sub;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'seq_no',                si.seq_no,
        'mcq_id',                m.id,
        'subject_id',            s.id,
        'subject_name',          s.name,
        'question',              m.question,
        'question_urdu',         m.question_urdu,
        'options',               private.render_mcq_options(si.option_layout, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e),
        'selected_option',       si.selected_option,
        'first_selected_option', si.first_selected_option,
        'answer_changes',        si.answer_changes,
        'correct_option',        m.correct_option,
        'correct_answer',        m.correct_answer,
        'is_correct',            si.is_correct,
        'is_marked',             si.is_marked,
        'marks_delta',           case
                                   when si.selected_option is null then 0.00
                                   when si.is_correct = true       then v_sess.marks_per_correct
                                   when v_sess.negative_marking    then -v_sess.penalty_per_wrong
                                   else 0.00
                                 end,
        'time_spent_ms',         si.time_spent_ms,
        'explanation_why_md',    m.explanation_why_md,
        'explanation_extra_md',  m.explanation_extra_md,
        'source_label',          m.source_label,
        'bookmarked',            coalesce(ump.bookmarked, false),
        'user_note',             coalesce(ump.user_note, '')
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
        'subject_id',      sub.subject_id,
        'subject_name',    sub.subject_name,
        'question_count',  sub.question_count,
        'avg_accuracy',    sub.avg_accuracy,
        'avg_mastery',     sub.avg_mastery
      )
      order by sub.sort_acc asc
    ),
    '[]'::jsonb
  )
  into v_subjects
  from (
    select
      s.id as subject_id,
      s.name as subject_name,
      s.question_count,
      coalesce(round(avg(uss.accuracy_pct) filter (where uss.answers_total >= 5), 1), 0) as avg_accuracy,
      coalesce(round(avg(uss.mastery_pct), 1), 0) as avg_mastery,
      coalesce(avg(uss.accuracy_pct) filter (where uss.answers_total >= 5), 100) as sort_acc
    from public.subjects s
    left join public.user_subject_stats uss on uss.subject_id = s.id and uss.exam_id = s.exam_id
    where s.exam_id = p_exam_id and s.is_active = true
    group by s.id, s.name, s.question_count
  ) sub;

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

commit;
