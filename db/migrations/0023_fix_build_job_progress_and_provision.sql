-- ============================================================================
-- 0023_fix_build_job_progress_and_provision.sql
-- Purpose: 1. Fix `private.build_job_progress` regression from 0021 (`uda.correct_count`,
--             original `subjects`, `mock_trend`, `activity.today_answers`,
--             `activity.heatmap_84d`, `readiness.band` keys + additive `job` metadata).
--          2. Filter `get_my_jobs` to published exams so candidates cannot hit
--             404/not_found links from draft enrollments.
--          3. Sync `profiles.active_exam_id` in `admin_provision_user_access`
--             and `admin_grant_access_bundle`.
-- ============================================================================

begin;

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

  if v_eff_date is not null then
    v_days_left := (v_eff_date - v_today);
  end if;

  v_unseen := greatest(0, v_exam.total_mcqs - coalesce(v_stats.seen_count, 0));

  v_band := case
    when coalesce(v_stats.answers_total, 0) < 20 then 'Unlocking (answer 20 MCQs)'
    when coalesce(v_stats.readiness_score, 0) >= greatest(80, v_enroll.target_score) then 'Exam ready'
    when coalesce(v_stats.readiness_score, 0) >= 65 then 'Almost ready'
    when coalesce(v_stats.readiness_score, 0) >= 40 then 'Building'
    else 'Getting started'
  end;

  select coalesce(
    round(100.0 * sum(uda.correct_count) / nullif(sum(uda.answers_count), 0), 2),
    0
  )::numeric(5,2)
  into v_acc_7d
  from public.user_daily_activity uda
  where uda.user_id = p_user_id
    and uda.exam_id = p_exam_id
    and uda.day >= (v_today - 6);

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
    'subjects',               v_subjects,
    'mock_trend',             v_mocks,
    'active_prepare_session', v_active_prep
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
  join public.exams x on x.id = e.exam_id and x.is_published = true
  join public.agencies ag on ag.id = x.agency_id
  left join public.user_exam_stats ues
    on ues.user_id = e.user_id and ues.exam_id = e.exam_id
  where e.user_id = v_uid;

  return v_res;
end;
$$;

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
  v_scope       text := coalesce(nullif(p_payload ->> 'scope', ''), 'all_access');
  v_valid_days  integer := greatest(1, least(36500, coalesce((p_payload ->> 'valid_days')::integer, 90)));
  v_amount      integer := greatest(0, coalesce((p_payload ->> 'amount_pkr')::integer, 0));
  v_reason      text := pg_catalog.btrim(coalesce(p_payload ->> 'reason', ''));
  v_txn_id      text := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'payment_ref', '')), '');
  v_exam_ids    integer[];
  v_eid         integer;
  v_first_eid   integer := null;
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
    select array_agg(x.id)
      into v_exam_ids
      from jsonb_array_elements_text(coalesce(p_payload -> 'exam_ids', '[]'::jsonb)) as val
      join public.exams x on x.id = val::integer;

    if coalesce(array_length(v_exam_ids, 1), 0) = 0 then
      raise exception 'at_least_one_exam_required' using errcode = '22023';
    end if;

    v_first_eid := v_exam_ids[1];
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

      insert into public.user_exam_enrollments (user_id, exam_id, status)
      values (v_target, v_eid, 'active')
      on conflict (user_id, exam_id) do update
        set status = 'active', last_active_at = pg_catalog.now();
    end loop;

    update public.profiles
       set active_exam_id = coalesce(active_exam_id, v_first_eid)
     where id = v_target;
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
  v_first_eid   integer := null;
  v_access_mode text := coalesce(nullif(p_payload ->> 'access_mode', ''), 'free_standard');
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

  select array_agg(x.id)
    into v_enroll_ids
    from jsonb_array_elements_text(coalesce(p_payload -> 'enroll_exam_ids', '[]'::jsonb)) as val
    join public.exams x on x.id = val::integer;

  if coalesce(array_length(v_enroll_ids, 1), 0) > 0 then
    v_first_eid := v_enroll_ids[1];
    foreach v_eid in array v_enroll_ids loop
      insert into public.user_exam_enrollments (user_id, exam_id, status)
      values (v_target, v_eid, 'active')
      on conflict (user_id, exam_id) do update
        set status = 'active', last_active_at = pg_catalog.now();
    end loop;

    update public.profiles
       set active_exam_id = coalesce(active_exam_id, v_first_eid)
     where id = v_target;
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

commit;
