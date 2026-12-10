-- ============================================================================
-- Migration 0028: Revoke anon EXECUTE on Migration-0026 RPCs, Active-Account
--                 Approval Check, access_policy Propagation, Active-Only Admin
--                 Metrics, Pending Job Requests KPI, and FK Covering Index
-- ============================================================================

-- 1. Defense-in-depth: revoke PUBLIC & anon EXECUTE on all 6 authenticated/admin RPCs from 0026
REVOKE ALL ON FUNCTION public.admin_list_job_access_requests(text, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_job_access_requests(text, integer, integer, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_resolve_job_access_request(bigint, text, text, integer, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_job_access_request(bigint, text, text, integer, integer, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.cancel_job_access_request(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_job_access_request(bigint) TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_job_catalog_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_job_catalog_status() TO authenticated;

REVOKE ALL ON FUNCTION public.request_job_access(integer, text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_job_access(integer, text, text, integer, text) TO authenticated;

REVOKE ALL ON FUNCTION public.set_active_exam(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_active_exam(integer) TO authenticated;

-- 2. Covering index for job_access_requests(exam_id) FK & exam-filtered admin queue
CREATE INDEX IF NOT EXISTS idx_job_access_requests_exam_status
  ON public.job_access_requests (exam_id, status, created_at DESC);

-- 3. Require active target account before approving job access requests
CREATE OR REPLACE FUNCTION public.admin_resolve_job_access_request(
  p_request_id  bigint,
  p_decision    text,
  p_access_kind text DEFAULT 'paid',
  p_valid_days  integer DEFAULT 90,
  p_amount_pkr  integer DEFAULT 0,
  p_payment_ref text DEFAULT '',
  p_admin_note  text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid        uuid := (SELECT auth.uid());
  v_req        record;
  v_exam_title text;
  v_exam_slug  text;
  v_dec        text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_decision, '')));
  v_note       text := pg_catalog.substr(pg_catalog.btrim(coalesce(p_admin_note, '')), 1, 500);
  v_kind       text := coalesce(nullif(pg_catalog.btrim(p_access_kind), ''), 'paid');
  v_days       integer := greatest(1, least(36500, coalesce(p_valid_days, 90)));
  v_amt        integer := greatest(0, coalesce(p_amount_pkr, 0));
  v_ref        text := pg_catalog.btrim(coalesce(p_payment_ref, ''));
  v_grant_res  jsonb;
  v_ent_id     bigint := NULL;
BEGIN
  IF NOT private.is_superadmin() THEN
    RAISE EXCEPTION 'forbidden: superadmin required' USING ERRCODE = '42501';
  END IF;

  IF v_dec NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'invalid_decision: expected approved or rejected' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_req
    FROM public.job_access_requests
   WHERE id = p_request_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'request_already_resolved' USING ERRCODE = '22023';
  END IF;

  SELECT x.title, x.slug INTO v_exam_title, v_exam_slug
    FROM public.exams x WHERE x.id = v_req.exam_id;

  IF v_dec = 'approved' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = v_req.user_id AND p.status = 'active'
    ) THEN
      RAISE EXCEPTION 'target_account_not_active: unsuspend user before approving job access'
        USING ERRCODE = '22023';
    END IF;

    v_grant_res := public.admin_grant_access_bundle(
      pg_catalog.jsonb_build_object(
        'target_user_id', v_req.user_id,
        'access_kind',    v_kind,
        'scope',          'jobs',
        'exam_ids',       pg_catalog.jsonb_build_array(v_req.exam_id),
        'valid_days',     v_days,
        'amount_pkr',     CASE WHEN v_amt > 0 THEN v_amt ELSE v_req.amount_pkr END,
        'payment_ref',    coalesce(nullif(v_ref, ''), v_req.payment_ref),
        'reason',         coalesce(nullif(v_note, ''), 'Approved job access request #' || v_req.id::text)
      )
    );

    v_ent_id := (v_grant_res -> 'entitlement_ids' ->> 0)::bigint;

    UPDATE public.job_access_requests
       SET status         = 'approved',
           admin_note     = v_note,
           reviewed_by    = v_uid,
           reviewed_at    = pg_catalog.now(),
           entitlement_id = v_ent_id,
           updated_at     = pg_catalog.now()
     WHERE id = p_request_id;
  ELSE
    IF v_note = '' THEN
      RAISE EXCEPTION 'rejection_reason_required' USING ERRCODE = '22023';
    END IF;

    UPDATE public.job_access_requests
       SET status      = 'rejected',
           admin_note  = v_note,
           reviewed_by = v_uid,
           reviewed_at = pg_catalog.now(),
           updated_at  = pg_catalog.now()
     WHERE id = p_request_id;

    INSERT INTO public.user_notifications (user_id, exam_id, kind, priority, title, body, action_url, action_label)
    VALUES (
      v_req.user_id,
      v_req.exam_id,
      'entitlement',
      'normal',
      'Job Access Request Declined',
      'Your access request for ' || coalesce(v_exam_title, 'this job') || ' was declined: ' || v_note,
      '/my-jobs',
      'Open My Jobs →'
    );
  END IF;

  PERFORM private.log_admin_action(
    CASE WHEN v_dec = 'approved' THEN 'approve_job_access_request' ELSE 'reject_job_access_request' END,
    v_req.user_id,
    v_req.exam_id,
    NULL,
    coalesce(nullif(v_note, ''), 'Request #' || v_req.id::text),
    pg_catalog.jsonb_build_object('request_id', v_req.id, 'decision', v_dec, 'entitlement_id', v_ent_id)
  );

  RETURN pg_catalog.jsonb_build_object(
    'request_id',     v_req.id,
    'status',         v_dec,
    'exam_id',        v_req.exam_id,
    'exam_slug',      v_exam_slug,
    'entitlement_id', v_ent_id
  );
END;
$$;

-- 4. Include access_policy in private.build_job_progress()
CREATE OR REPLACE FUNCTION private.build_job_progress(p_user_id uuid, p_exam_id integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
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
BEGIN
  SELECT
    x.id, x.slug, x.title, x.short_title, x.bps_scale, x.roll_prefix,
    x.employment_type, x.contract_duration, x.apply_url, x.access_price_pkr, x.access_policy,
    x.total_mcqs, x.mock_total_questions, x.mock_duration_minutes,
    x.negative_marking_penalty, x.passing_percentage, x.official_test_date,
    ag.short_name AS agency_short, ag.theme_accent
  INTO v_exam
  FROM public.exams x
  JOIN public.agencies ag ON ag.id = x.agency_id
  WHERE x.id = p_exam_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'job_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT *
    INTO v_enroll
    FROM public.user_exam_enrollments e
   WHERE e.user_id = p_user_id
     AND e.exam_id = p_exam_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_enrolled_in_job' USING ERRCODE = '42501';
  END IF;

  SELECT *
    INTO v_stats
    FROM public.user_exam_stats ues
   WHERE ues.user_id = p_user_id
     AND ues.exam_id = p_exam_id;

  SELECT p.timezone INTO v_tz FROM public.profiles p WHERE p.id = p_user_id;
  v_today    := private.local_today(v_tz);
  v_eff_date := coalesce(v_enroll.test_date, v_exam.official_test_date);

  IF v_eff_date IS NOT NULL THEN
    v_days_left := (v_eff_date - v_today);
  END IF;

  v_unseen := greatest(0, v_exam.total_mcqs - coalesce(v_stats.seen_count, 0));

  v_band := CASE
    WHEN coalesce(v_stats.answers_total, 0) < 20 THEN 'Unlocking (answer 20 MCQs)'
    WHEN coalesce(v_stats.readiness_score, 0) >= greatest(80, v_enroll.target_score) THEN 'Exam ready'
    WHEN coalesce(v_stats.readiness_score, 0) >= 65 THEN 'Almost ready'
    WHEN coalesce(v_stats.readiness_score, 0) >= 40 THEN 'Building'
    ELSE 'Getting started'
  END;

  SELECT coalesce(
    round(100.0 * sum(uda.correct_count) / nullif(sum(uda.answers_count), 0), 2),
    0
  )::numeric(5,2)
  INTO v_acc_7d
  FROM public.user_daily_activity uda
  WHERE uda.user_id = p_user_id
    AND uda.exam_id = p_exam_id
    AND uda.day >= (v_today - 6);

  SELECT coalesce(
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
      ORDER BY coalesce(uss.mastery_pct, 0) ASC, s.weight_pct DESC, s.display_order ASC
    ),
    '[]'::jsonb
  )
  INTO v_subjects
  FROM public.subjects s
  LEFT JOIN public.user_subject_stats uss
    ON uss.user_id    = p_user_id
   AND uss.exam_id    = p_exam_id
   AND uss.subject_id = s.id
  WHERE s.exam_id   = p_exam_id
    AND s.is_active = true;

  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(m) ORDER BY m.created_at ASC), '[]'::jsonb)
    INTO v_mocks
    FROM (
      SELECT
        qa.id AS attempt_id,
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
      FROM public.quiz_attempts qa
      WHERE qa.user_id = p_user_id
        AND qa.exam_id = p_exam_id
        AND qa.mode IN ('mock_full', 'mock_mini')
      ORDER BY qa.created_at DESC
      LIMIT 25
    ) m;

  SELECT coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'day',           uda.day,
        'answers_count', uda.answers_count,
        'correct_count', uda.correct_count,
        'study_seconds', uda.study_seconds,
        'mocks',         uda.mocks_completed
      )
      ORDER BY uda.day ASC
    ),
    '[]'::jsonb
  )
  INTO v_heatmap
  FROM public.user_daily_activity uda
  WHERE uda.user_id = p_user_id
    AND uda.exam_id = p_exam_id
    AND uda.day >= (v_today - 83);

  SELECT pg_catalog.jsonb_build_object(
    'session_id',      qs.id,
    'title',           qs.title,
    'total_questions', qs.total_questions,
    'answered_count',  (SELECT count(*) FROM public.session_items si
                         WHERE si.session_id = qs.id AND si.selected_option IS NOT NULL),
    'current_seq_no',  qs.current_seq_no,
    'started_at',      qs.started_at
  )
  INTO v_active_prep
  FROM public.quiz_sessions qs
  WHERE qs.user_id = p_user_id
    AND qs.exam_id = p_exam_id
    AND qs.mode    = 'prepare'
    AND qs.status  = 'active'
  ORDER BY qs.started_at DESC
  LIMIT 1;

  RETURN pg_catalog.jsonb_build_object(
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
      'access_policy',            v_exam.access_policy,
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
      'daily_pace_needed', CASE
        WHEN v_days_left IS NOT NULL AND v_days_left > 0 THEN ceil(v_unseen::numeric / v_days_left)::integer
        ELSE NULL
      END,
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
      'overall_pct', CASE
        WHEN coalesce(v_stats.answers_total, 0) > 0 THEN
          round(100.0 * v_stats.answers_correct / v_stats.answers_total, 2)
        ELSE 0
      END,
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
        SELECT uda.answers_count FROM public.user_daily_activity uda
         WHERE uda.user_id = p_user_id AND uda.exam_id = p_exam_id AND uda.day = v_today
      ), 0),
      'heatmap_84d',                v_heatmap
    ),
    'subjects',               v_subjects,
    'mock_trend',             v_mocks,
    'active_prepare_session', v_active_prep
  );
END;
$$;

-- 5. Scope admin_list_users() to active enrollments only (revoked stay visible in User-360)
CREATE OR REPLACE FUNCTION public.admin_list_users(
  p_query         text DEFAULT ''::text,
  p_exam_id       integer DEFAULT NULL::integer,
  p_status        public.account_status DEFAULT NULL::public.account_status,
  p_paid_only     boolean DEFAULT false,
  p_readiness_min numeric DEFAULT NULL::numeric,
  p_readiness_max numeric DEFAULT NULL::numeric,
  p_sort_by       text DEFAULT 'last_active'::text,
  p_limit         integer DEFAULT 25,
  p_offset        integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_is_super boolean := private.is_superadmin();
  v_q        text := pg_catalog.btrim(coalesce(p_query, ''));
  v_lim      integer := least(100, greatest(1, coalesce(p_limit, 25)));
  v_off      integer := greatest(0, coalesce(p_offset, 0));
  v_total    integer := 0;
  v_rows     jsonb;
BEGIN
  IF NOT private.is_support_or_superadmin() THEN
    RAISE EXCEPTION 'forbidden: staff access required' USING ERRCODE = '42501';
  END IF;

  WITH candidate_pool AS (
    SELECT
      p.id AS user_id,
      p.username,
      p.full_name,
      CASE WHEN v_is_super THEN p.email ELSE private.mask_email(p.email) END AS email,
      CASE WHEN v_is_super THEN p.phone ELSE private.mask_phone(p.phone) END AS phone,
      p.city,
      p.role,
      p.status,
      p.streak_days,
      p.last_active_date,
      p.created_at,
      coalesce(max(ues.readiness_score), 0) AS top_readiness,
      coalesce(sum(ues.answers_total), 0)::bigint AS total_answers,
      EXISTS (
        SELECT 1 FROM public.entitlements ent
         WHERE ent.user_id = p.id
           AND ent.status  = 'active'
           AND pg_catalog.now() BETWEEN ent.valid_from AND ent.valid_until
      ) AS has_paid_plan,
      coalesce(
        (
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'exam_id',         x.id,
              'short_title',     x.short_title,
              'status',          e2.status,
              'readiness_score', coalesce(ues2.readiness_score, 0),
              'seen_count',      coalesce(ues2.seen_count, 0),
              'mocks_full',      coalesce(ues2.mocks_full_completed, 0),
              'last_mock_pct',   ues2.last_mock_pct
            )
            ORDER BY e2.last_active_at DESC
          )
          FROM public.user_exam_enrollments e2
          JOIN public.exams x ON x.id = e2.exam_id
          LEFT JOIN public.user_exam_stats ues2 ON ues2.user_id = e2.user_id AND ues2.exam_id = e2.exam_id
          WHERE e2.user_id = p.id
            AND e2.status  = 'active'
        ),
        '[]'::jsonb
      ) AS jobs,
      count(*) OVER ()::integer AS full_count
    FROM public.profiles p
    LEFT JOIN public.user_exam_stats ues
      ON ues.user_id = p.id
     AND (p_exam_id IS NULL OR ues.exam_id = p_exam_id)
    WHERE (p_status IS NULL OR p.status = p_status)
      AND (
        p_exam_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.user_exam_enrollments e
           WHERE e.user_id = p.id AND e.exam_id = p_exam_id AND e.status = 'active'
        )
      )
      AND (
        NOT p_paid_only
        OR EXISTS (
          SELECT 1 FROM public.entitlements ent
           WHERE ent.user_id = p.id
             AND ent.status  = 'active'
             AND pg_catalog.now() BETWEEN ent.valid_from AND ent.valid_until
        )
      )
      AND (
        v_q = ''
        OR p.username  ILIKE ('%' || v_q || '%')
        OR p.full_name ILIKE ('%' || v_q || '%')
        OR p.email     ILIKE ('%' || v_q || '%')
        OR p.city      ILIKE ('%' || v_q || '%')
        OR coalesce(p.phone, '') ILIKE ('%' || v_q || '%')
      )
    GROUP BY p.id
    HAVING (p_readiness_min IS NULL OR coalesce(max(ues.readiness_score), 0) >= p_readiness_min)
       AND (p_readiness_max IS NULL OR coalesce(max(ues.readiness_score), 0) <= p_readiness_max)
    ORDER BY
      CASE WHEN p_sort_by = 'readiness'  THEN coalesce(max(ues.readiness_score), 0) END DESC NULLS LAST,
      CASE WHEN p_sort_by = 'answers'    THEN coalesce(sum(ues.answers_total), 0) END DESC NULLS LAST,
      CASE WHEN p_sort_by = 'created_at' THEN extract(epoch FROM p.created_at) END DESC NULLS LAST,
      p.last_active_date DESC NULLS LAST,
      p.created_at DESC
    LIMIT v_lim OFFSET v_off
  )
  SELECT
    coalesce(max(cp.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(cp) - 'full_count'), '[]'::jsonb)
  INTO v_total, v_rows
  FROM candidate_pool cp;

  RETURN pg_catalog.jsonb_build_object(
    'total',  v_total,
    'limit',  v_lim,
    'offset', v_off,
    'users',  v_rows
  );
END;
$$;

-- 6. Scope admin_get_job_analytics() funnel to active enrollments
CREATE OR REPLACE FUNCTION public.admin_get_job_analytics(p_exam_id integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_funnel    jsonb;
  v_histogram jsonb;
  v_subjects  jsonb;
  v_top50     jsonb;
BEGIN
  IF NOT private.is_superadmin() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  PERFORM private.log_admin_action('view_job_analytics', NULL, p_exam_id);

  SELECT pg_catalog.jsonb_build_object(
    'enrolled',         count(*)::integer,
    'first_answer',     count(*) FILTER (WHERE coalesce(ues.answers_total, 0) >= 1)::integer,
    'unlocked_20_mcqs', count(*) FILTER (WHERE coalesce(ues.answers_total, 0) >= 20)::integer,
    'first_full_mock',  count(*) FILTER (WHERE coalesce(ues.mocks_full_completed, 0) >= 1)::integer,
    'three_full_mocks', count(*) FILTER (WHERE coalesce(ues.mocks_full_completed, 0) >= 3)::integer
  )
  INTO v_funnel
  FROM public.user_exam_enrollments e
  LEFT JOIN public.user_exam_stats ues ON ues.user_id = e.user_id AND ues.exam_id = e.exam_id
  WHERE e.exam_id = p_exam_id
    AND e.status  = 'active';

  SELECT pg_catalog.jsonb_build_object(
    'band_0_19',   count(*) FILTER (WHERE ues.readiness_score < 20)::integer,
    'band_20_39',  count(*) FILTER (WHERE ues.readiness_score >= 20 AND ues.readiness_score < 40)::integer,
    'band_40_59',  count(*) FILTER (WHERE ues.readiness_score >= 40 AND ues.readiness_score < 60)::integer,
    'band_60_79',  count(*) FILTER (WHERE ues.readiness_score >= 60 AND ues.readiness_score < 80)::integer,
    'band_80_100', count(*) FILTER (WHERE ues.readiness_score >= 80)::integer
  )
  INTO v_histogram
  FROM public.user_exam_stats ues
  WHERE ues.exam_id = p_exam_id
    AND ues.answers_total >= 20;

  SELECT coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'subject_id',      sub.subject_id,
        'subject_name',    sub.subject_name,
        'question_count',  sub.question_count,
        'avg_accuracy',    sub.avg_accuracy,
        'avg_mastery',     sub.avg_mastery
      )
      ORDER BY sub.sort_acc ASC
    ),
    '[]'::jsonb
  )
  INTO v_subjects
  FROM (
    SELECT
      s.id AS subject_id,
      s.name AS subject_name,
      s.question_count,
      coalesce(round(avg(uss.accuracy_pct) FILTER (WHERE uss.answers_total >= 5), 1), 0) AS avg_accuracy,
      coalesce(round(avg(uss.mastery_pct), 1), 0) AS avg_mastery,
      coalesce(avg(uss.accuracy_pct) FILTER (WHERE uss.answers_total >= 5), 100) AS sort_acc
    FROM public.subjects s
    LEFT JOIN public.user_subject_stats uss ON uss.subject_id = s.id AND uss.exam_id = s.exam_id
    WHERE s.exam_id = p_exam_id AND s.is_active = true
    GROUP BY s.id, s.name, s.question_count
  ) sub;

  SELECT coalesce(
    pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)),
    '[]'::jsonb
  )
  INTO v_top50
  FROM (
    SELECT
      p.id AS user_id,
      p.username,
      p.full_name,
      p.city,
      ues.readiness_score,
      ues.mastered_count,
      ues.answers_total,
      ues.mocks_full_completed,
      ues.best_mock_pct
    FROM public.user_exam_stats ues
    JOIN public.profiles p ON p.id = ues.user_id
    WHERE ues.exam_id = p_exam_id
      AND ues.answers_total >= 20
    ORDER BY ues.readiness_score DESC, ues.best_mock_pct DESC NULLS LAST
    LIMIT 50
  ) t;

  RETURN pg_catalog.jsonb_build_object(
    'funnel',              v_funnel,
    'readiness_histogram', v_histogram,
    'subjects_cohort',     v_subjects,
    'top_candidates',      v_top50
  );
END;
$$;

-- 7. Add pending_job_requests KPI & access_policy to admin_get_platform_overview()
CREATE OR REPLACE FUNCTION public.admin_get_platform_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_today date := private.local_today('Asia/Karachi');
  v_jobs  jsonb;
BEGIN
  IF NOT private.is_superadmin() THEN
    RAISE EXCEPTION 'forbidden: superadmin required' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'exam_id',          x.id,
        'slug',             x.slug,
        'title',            x.title,
        'short_title',      x.short_title,
        'is_published',     x.is_published,
        'employment_type',  x.employment_type,
        'access_price_pkr', x.access_price_pkr,
        'access_policy',    x.access_policy,
        'total_mcqs',       x.total_mcqs,
        'enrolled_active',  (SELECT count(*)::integer FROM public.user_exam_enrollments e WHERE e.exam_id = x.id AND e.status = 'active'),
        'active_7d_users',  (SELECT count(DISTINCT uda.user_id)::integer FROM public.user_daily_activity uda WHERE uda.exam_id = x.id AND uda.day >= (v_today - 6) AND uda.answers_count > 0),
        'avg_readiness',    coalesce((SELECT round(avg(ues.readiness_score), 1) FROM public.user_exam_stats ues WHERE ues.exam_id = x.id AND ues.answers_total >= 20), 0),
        'mocks_taken',      (SELECT count(*)::integer FROM public.quiz_attempts qa WHERE qa.exam_id = x.id AND qa.mode IN ('mock_full', 'mock_mini')),
        'open_reports',     (SELECT count(*)::integer FROM public.mcq_reports mr WHERE mr.exam_id = x.id AND mr.status = 'open')
      )
      ORDER BY x.display_order ASC, x.id DESC
    ),
    '[]'::jsonb
  )
  INTO v_jobs
  FROM public.exams x;

  RETURN pg_catalog.jsonb_build_object(
    'kpis', pg_catalog.jsonb_build_object(
      'total_candidates',     (SELECT count(*)::integer FROM public.profiles p WHERE p.role = 'candidate' AND p.status = 'active'),
      'signups_today',        (SELECT count(*)::integer FROM public.profiles p WHERE (p.created_at AT TIME ZONE 'Asia/Karachi')::date = v_today),
      'signups_7d',           (SELECT count(*)::integer FROM public.profiles p WHERE p.created_at >= pg_catalog.now() - interval '7 days'),
      'signups_30d',          (SELECT count(*)::integer FROM public.profiles p WHERE p.created_at >= pg_catalog.now() - interval '30 days'),
      'dau_today',            (SELECT count(DISTINCT uda.user_id)::integer FROM public.user_daily_activity uda WHERE uda.day = v_today AND uda.answers_count > 0),
      'wau_7d',               (SELECT count(DISTINCT uda.user_id)::integer FROM public.user_daily_activity uda WHERE uda.day >= (v_today - 6) AND uda.answers_count > 0),
      'mau_30d',              (SELECT count(DISTINCT uda.user_id)::integer FROM public.user_daily_activity uda WHERE uda.day >= (v_today - 29) AND uda.answers_count > 0),
      'online_last_5m',       (SELECT count(DISTINCT qs.user_id)::integer FROM public.quiz_sessions qs WHERE qs.last_saved_at >= pg_catalog.now() - interval '5 minutes'),
      'answers_today',        coalesce((SELECT sum(uda.answers_count)::bigint FROM public.user_daily_activity uda WHERE uda.day = v_today), 0),
      'mocks_today',          coalesce((SELECT sum(uda.mocks_completed)::integer FROM public.user_daily_activity uda WHERE uda.day = v_today), 0),
      'active_paid_users',    (SELECT count(DISTINCT ent.user_id)::integer FROM public.entitlements ent WHERE ent.status = 'active' AND ent.access_kind = 'paid' AND pg_catalog.now() BETWEEN ent.valid_from AND ent.valid_until),
      'active_free_grants',   (SELECT count(DISTINCT ent.user_id)::integer FROM public.entitlements ent WHERE ent.status = 'active' AND ent.access_kind IN ('free_grant', 'scholarship') AND pg_catalog.now() BETWEEN ent.valid_from AND ent.valid_until),
      'revenue_total_pkr',    coalesce((SELECT sum(ent.amount_pkr)::bigint FROM public.entitlements ent WHERE ent.status IN ('active', 'expired') AND ent.access_kind = 'paid'), 0),
      'open_mcq_reports',     (SELECT count(*)::integer FROM public.mcq_reports mr WHERE mr.status = 'open'),
      'pending_job_requests', (SELECT count(*)::integer FROM public.job_access_requests r WHERE r.status = 'pending')
    ),
    'jobs', v_jobs
  );
END;
$$;
