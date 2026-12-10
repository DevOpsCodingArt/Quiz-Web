-- Migration 0029: Third-pass adversarial audit hardening & mock grading write-amplification fix
-- 1. Validate p_session_id ownership & exam match in submit_mcq_report()
-- 2. Add private.is_active_account() to get_my_jobs(); tighten own_enroll_update RLS & tg_check_active_exam()
-- 3. Auto-resolve matching pending job_access_requests & enforce active target profile in admin_grant_access_bundle()
-- 4. Reject open_free jobs in request_job_access(); revoke EXECUTE on unused legacy admin_grant_entitlement()
-- 5. Add admin_log_password_reset() (authenticated only) for /api/admin/users/reset-password audit trail
-- 6. Eliminate 99 redundant user_exam_enrollments row writes per 100-Q mock submit

BEGIN;

-- =============================================================================
-- 1. submit_mcq_report: verify optional p_session_id belongs to caller & exam
-- =============================================================================
CREATE OR REPLACE FUNCTION public.submit_mcq_report(
  p_mcq_id     bigint,
  p_reason     public.report_reason,
  p_details    text DEFAULT ''::text,
  p_session_id uuid DEFAULT NULL::uuid
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid       uuid := (SELECT auth.uid());
  v_exam_id   integer;
  v_report_id bigint;
BEGIN
  IF v_uid IS NULL OR NOT private.is_active_account() THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  PERFORM private.check_rate_limit(v_uid::text, 'submit_report', 60, 10);

  SELECT m.exam_id INTO v_exam_id FROM public.mcqs m WHERE m.id = p_mcq_id;
  IF NOT FOUND OR NOT private.has_job_access(v_exam_id) THEN
    RAISE EXCEPTION 'not_enrolled_in_job' USING ERRCODE = '42501';
  END IF;

  IF p_session_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
      FROM public.quiz_sessions qs
     WHERE qs.id      = p_session_id
       AND qs.user_id = v_uid
       AND qs.exam_id = v_exam_id
  ) THEN
    RAISE EXCEPTION 'invalid_session_reference' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.mcq_reports (mcq_id, exam_id, session_id, reporter_id, reason, details)
  VALUES (
    p_mcq_id,
    v_exam_id,
    p_session_id,
    v_uid,
    p_reason,
    pg_catalog.substr(pg_catalog.btrim(coalesce(p_details, '')), 1, 1000)
  )
  RETURNING id INTO v_report_id;

  RETURN v_report_id;
END;
$function$;

-- =============================================================================
-- 2. get_my_jobs + own_enroll_update RLS + tg_check_active_exam + admin_revoke_entitlement fallback
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_my_jobs()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid      uuid := (SELECT auth.uid());
  v_is_super boolean := private.is_superadmin();
  v_tz       text;
  v_today    date;
  v_res      jsonb;
BEGIN
  IF v_uid IS NULL OR NOT private.is_active_account() THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  SELECT p.timezone INTO v_tz FROM public.profiles p WHERE p.id = v_uid;
  v_today := private.local_today(v_tz);

  SELECT coalesce(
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
        'access_policy',     x.access_policy,
        'agency_short',      ag.short_name,
        'theme_accent',      ag.theme_accent,
        'roll_number',       x.roll_prefix || '-' || pg_catalog.lpad(e.roll_seq::text, 5, '0'),
        'status',            e.status,
        'target_score',      e.target_score,
        'test_date',         coalesce(e.test_date, x.official_test_date),
        'days_left',         CASE
                               WHEN coalesce(e.test_date, x.official_test_date) IS NOT NULL
                               THEN (coalesce(e.test_date, x.official_test_date) - v_today)
                               ELSE NULL
                             END,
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
      ORDER BY e.last_active_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_res
  FROM public.user_exam_enrollments e
  JOIN public.exams x ON x.id = e.exam_id AND x.is_published = true
  JOIN public.agencies ag ON ag.id = x.agency_id
  LEFT JOIN public.user_exam_stats ues
    ON ues.user_id = e.user_id AND ues.exam_id = e.exam_id
  WHERE e.user_id = v_uid
    AND e.status = 'active'
    AND (
      v_is_super
      OR x.access_policy = 'open_free'
      OR private.has_paid_entitlement(v_uid, x.id)
    );

  RETURN v_res;
END;
$function$;

DROP POLICY IF EXISTS own_enroll_update ON public.user_exam_enrollments;
CREATE POLICY own_enroll_update
  ON public.user_exam_enrollments
  FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()) AND status = 'active')
  WITH CHECK (user_id = (SELECT auth.uid()) AND status = 'active');

CREATE OR REPLACE FUNCTION private.tg_check_active_exam()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.active_exam_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
      FROM public.user_exam_enrollments e
      JOIN public.exams x ON x.id = e.exam_id AND x.is_published = true
     WHERE e.user_id = NEW.id
       AND e.exam_id = NEW.active_exam_id
       AND e.status  = 'active'
       AND (
         NEW.role = 'superadmin'
         OR x.access_policy = 'open_free'
         OR private.has_paid_entitlement(NEW.id, NEW.active_exam_id)
       )
  ) THEN
    RAISE EXCEPTION 'active job must be one of your active authorized jobs'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_revoke_entitlement(
  p_entitlement_id bigint,
  p_reason         text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_ent    record;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
BEGIN
  IF NOT private.is_superadmin() THEN
    RAISE EXCEPTION 'forbidden: superadmin required' USING ERRCODE = '42501';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.entitlements
     SET status = 'revoked',
         notes  = CASE WHEN notes = '' THEN 'Revoked: ' || v_reason ELSE notes || ' | Revoked: ' || v_reason END
   WHERE id = p_entitlement_id
     AND status = 'active'
  RETURNING * INTO v_ent;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'active_entitlement_not_found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.user_exam_enrollments e
     SET status     = 'revoked',
         updated_at = pg_catalog.now()
    FROM public.exams x
   WHERE e.user_id = v_ent.user_id
     AND x.id      = e.exam_id
     AND e.status  = 'active'
     AND x.access_policy = 'approval_required'
     AND (v_ent.exam_id IS NULL OR e.exam_id = v_ent.exam_id)
     AND NOT private.has_paid_entitlement(v_ent.user_id, e.exam_id);

  UPDATE public.profiles p
     SET active_exam_id = (
       SELECT e.exam_id
         FROM public.user_exam_enrollments e
         JOIN public.exams x ON x.id = e.exam_id AND x.is_published = true
        WHERE e.user_id = p.id
          AND e.status  = 'active'
          AND (
            p.role = 'superadmin'
            OR x.access_policy = 'open_free'
            OR private.has_paid_entitlement(p.id, e.exam_id)
          )
        ORDER BY e.last_active_at DESC
        LIMIT 1
     )
   WHERE p.id = v_ent.user_id
     AND p.active_exam_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
         FROM public.user_exam_enrollments e
         JOIN public.exams x ON x.id = e.exam_id AND x.is_published = true
        WHERE e.user_id = p.id
          AND e.exam_id = p.active_exam_id
          AND e.status  = 'active'
          AND (
            p.role = 'superadmin'
            OR x.access_policy = 'open_free'
            OR private.has_paid_entitlement(p.id, e.exam_id)
          )
     );

  INSERT INTO public.user_notifications (user_id, exam_id, kind, priority, title, body, action_url, action_label)
  VALUES (
    v_ent.user_id,
    v_ent.exam_id,
    'entitlement',
    'normal',
    'Access Pass Updated',
    'An administrator updated an access pass on your account: ' || v_reason,
    '/my-jobs',
    'View My Jobs →'
  );

  PERFORM private.log_admin_action(
    'revoke_entitlement',
    v_ent.user_id,
    v_ent.exam_id,
    NULL,
    v_reason,
    pg_catalog.jsonb_build_object('entitlement_id', p_entitlement_id, 'plan', v_ent.plan, 'access_kind', v_ent.access_kind)
  );
END;
$function$;

-- =============================================================================
-- 3. request_job_access (reject open_free) + admin_grant_access_bundle (active guard & auto-approve pending requests)
--    + revoke unused legacy admin_grant_entitlement
-- =============================================================================
CREATE OR REPLACE FUNCTION public.request_job_access(
  p_exam_id        integer,
  p_payment_method text DEFAULT ''::text,
  p_payment_ref    text DEFAULT ''::text,
  p_amount_pkr     integer DEFAULT 0,
  p_note           text DEFAULT ''::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid    uuid := (SELECT auth.uid());
  v_exam   record;
  v_req    record;
  v_method text := pg_catalog.substr(pg_catalog.btrim(coalesce(p_payment_method, '')), 1, 60);
  v_ref    text := pg_catalog.substr(pg_catalog.btrim(coalesce(p_payment_ref, '')), 1, 120);
  v_note   text := pg_catalog.substr(pg_catalog.btrim(coalesce(p_note, '')), 1, 500);
  v_amt    integer := least(1000000, greatest(0, coalesce(p_amount_pkr, 0)));
BEGIN
  IF v_uid IS NULL OR NOT private.is_active_account() THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  PERFORM private.check_rate_limit(v_uid::text, 'request_job_access', 3600, 10);

  SELECT x.id, x.slug, x.title, x.access_policy, x.access_price_pkr
    INTO v_exam
    FROM public.exams x
   WHERE x.id = p_exam_id
     AND x.is_published = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'job_not_found_or_unpublished' USING ERRCODE = 'P0002';
  END IF;

  IF v_exam.access_policy = 'open_free' THEN
    RAISE EXCEPTION 'job_is_open_free: open this job directly without submitting a request' USING ERRCODE = '22023';
  END IF;

  IF private.has_paid_entitlement(v_uid, p_exam_id) THEN
    RAISE EXCEPTION 'already_have_job_access' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.job_access_requests r
     WHERE r.user_id = v_uid AND r.exam_id = p_exam_id AND r.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'pending_request_already_exists' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.job_access_requests (
    user_id, exam_id, status, payment_method, payment_ref, amount_pkr, candidate_note
  )
  VALUES (
    v_uid, p_exam_id, 'pending', v_method, v_ref,
    CASE WHEN v_amt > 0 THEN v_amt ELSE coalesce(v_exam.access_price_pkr, 0) END,
    v_note
  )
  RETURNING * INTO v_req;

  PERFORM private.record_user_event(
    v_uid, 'request_job_access', p_exam_id, '/my-jobs',
    pg_catalog.jsonb_build_object('request_id', v_req.id, 'payment_method', v_method, 'amount_pkr', v_req.amount_pkr)
  );

  RETURN pg_catalog.jsonb_build_object(
    'id',             v_req.id,
    'exam_id',        v_req.exam_id,
    'status',         v_req.status,
    'payment_method', v_req.payment_method,
    'payment_ref',    v_req.payment_ref,
    'amount_pkr',     v_req.amount_pkr,
    'candidate_note', v_req.candidate_note,
    'created_at',     v_req.created_at
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_grant_access_bundle(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid         uuid := (SELECT auth.uid());
  v_target      uuid := (p_payload ->> 'target_user_id')::uuid;
  v_access_kind text := coalesce(nullif(p_payload ->> 'access_kind', ''), 'paid');
  v_scope       text := coalesce(nullif(p_payload ->> 'scope', ''), 'all_access');
  v_valid_days  integer := greatest(1, least(36500, coalesce((p_payload ->> 'valid_days')::integer, 90)));
  v_amount      integer := greatest(0, coalesce((p_payload ->> 'amount_pkr')::integer, 0));
  v_reason      text := pg_catalog.btrim(coalesce(p_payload ->> 'reason', ''));
  v_txn_id      text := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'payment_ref', '')), '');
  v_exam_ids    integer[];
  v_eid         integer;
  v_first_eid   integer := NULL;
  v_ent_ids     bigint[] := '{}';
  v_new_id      bigint;
  v_notif_title text;
  v_notif_body  text;
BEGIN
  IF NOT private.is_superadmin() THEN
    RAISE EXCEPTION 'forbidden: superadmin required' USING ERRCODE = '42501';
  END IF;
  IF v_target IS NULL THEN
    RAISE EXCEPTION 'target_user_id_required' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = v_target AND p.status = 'active'
  ) THEN
    RAISE EXCEPTION 'target_account_not_active: unsuspend user before granting job access'
      USING ERRCODE = '22023';
  END IF;
  IF v_access_kind NOT IN ('paid', 'free_grant', 'scholarship') THEN
    RAISE EXCEPTION 'invalid_access_kind' USING ERRCODE = '22023';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;

  IF v_access_kind IN ('free_grant', 'scholarship') THEN
    v_amount := 0;
  END IF;

  IF v_scope = 'all_access' THEN
    INSERT INTO public.entitlements (
      user_id, exam_id, plan, access_kind, amount_pkr, status,
      valid_from, valid_until, provider, provider_txn_id, granted_by, notes
    )
    VALUES (
      v_target, NULL, 'all_access', v_access_kind, v_amount, 'active',
      pg_catalog.now(), pg_catalog.now() + make_interval(days => v_valid_days),
      'manual', v_txn_id, v_uid, v_reason
    )
    RETURNING id INTO v_new_id;
    v_ent_ids := array_append(v_ent_ids, v_new_id);

    -- Auto-resolve any pending job access requests covered by this all-access grant
    UPDATE public.job_access_requests
       SET status         = 'approved',
           admin_note     = coalesce(nullif(admin_note, ''), 'Granted via All-Access pass: ' || v_reason),
           reviewed_by    = v_uid,
           reviewed_at    = pg_catalog.now(),
           entitlement_id = v_new_id,
           updated_at     = pg_catalog.now()
     WHERE user_id = v_target
       AND status  = 'pending';
  ELSE
    SELECT array_agg(x.id)
      INTO v_exam_ids
      FROM jsonb_array_elements_text(coalesce(p_payload -> 'exam_ids', '[]'::jsonb)) AS val
      JOIN public.exams x ON x.id = val::integer;

    IF coalesce(array_length(v_exam_ids, 1), 0) = 0 THEN
      RAISE EXCEPTION 'at_least_one_exam_required' USING ERRCODE = '22023';
    END IF;

    v_first_eid := v_exam_ids[1];
    FOREACH v_eid IN ARRAY v_exam_ids LOOP
      INSERT INTO public.entitlements (
        user_id, exam_id, plan, access_kind, amount_pkr, status,
        valid_from, valid_until, provider, provider_txn_id, granted_by, notes
      )
      VALUES (
        v_target, v_eid, 'job_pass', v_access_kind, v_amount, 'active',
        pg_catalog.now(), pg_catalog.now() + make_interval(days => v_valid_days),
        'manual',
        CASE WHEN v_txn_id IS NOT NULL THEN v_txn_id || '-' || v_eid::text ELSE NULL END,
        v_uid, v_reason
      )
      RETURNING id INTO v_new_id;
      v_ent_ids := array_append(v_ent_ids, v_new_id);

      INSERT INTO public.user_exam_enrollments (user_id, exam_id, status)
      VALUES (v_target, v_eid, 'active')
      ON CONFLICT (user_id, exam_id) DO UPDATE
        SET status = 'active', last_active_at = pg_catalog.now();

      -- Auto-resolve any pending request for this exact (user, exam)
      UPDATE public.job_access_requests
         SET status         = 'approved',
             admin_note     = coalesce(nullif(admin_note, ''), v_reason),
             reviewed_by    = v_uid,
             reviewed_at    = pg_catalog.now(),
             entitlement_id = v_new_id,
             updated_at     = pg_catalog.now()
       WHERE user_id = v_target
         AND exam_id = v_eid
         AND status  = 'pending';
    END LOOP;

    UPDATE public.profiles
       SET active_exam_id = coalesce(active_exam_id, v_first_eid)
     WHERE id = v_target;
  END IF;

  v_notif_title := CASE
    WHEN v_access_kind IN ('free_grant', 'scholarship') THEN 'Free Full Access Activated'
    ELSE 'Your Pass is Now Active'
  END;
  v_notif_body := CASE
    WHEN v_access_kind IN ('free_grant', 'scholarship') THEN
      'An administrator granted complimentary full access on your account (' ||
      CASE WHEN v_valid_days >= 3650 THEN 'Lifetime' ELSE v_valid_days::text || ' days' END || ').'
    ELSE
      'Your pass has been activated (' ||
      CASE WHEN v_valid_days >= 3650 THEN 'Lifetime' ELSE v_valid_days::text || ' days' END || ').'
  END;

  INSERT INTO public.user_notifications (user_id, exam_id, kind, priority, title, body, action_url, action_label)
  VALUES (
    v_target,
    CASE WHEN v_scope = 'jobs' AND array_length(v_exam_ids, 1) = 1 THEN v_exam_ids[1] ELSE NULL END,
    'entitlement',
    'important',
    v_notif_title,
    v_notif_body,
    '/my-jobs',
    'Open My Jobs →'
  );

  PERFORM private.emit_notification_ping(
    'notif:user:' || v_target::text,
    'new_notification',
    pg_catalog.jsonb_build_object('title', v_notif_title)
  );

  PERFORM private.log_admin_action(
    CASE WHEN v_access_kind IN ('free_grant', 'scholarship') THEN 'grant_free_access' ELSE 'grant_paid_access' END,
    v_target,
    CASE WHEN v_scope = 'jobs' AND array_length(v_exam_ids, 1) = 1 THEN v_exam_ids[1] ELSE NULL END,
    NULL,
    v_reason,
    pg_catalog.jsonb_build_object(
      'entitlement_ids', v_ent_ids,
      'scope', v_scope,
      'access_kind', v_access_kind,
      'amount_pkr', v_amount,
      'valid_days', v_valid_days
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'entitlement_ids', v_ent_ids,
    'access_kind',     v_access_kind,
    'scope',           v_scope
  );
END;
$function$;

-- Revoke unused legacy entitlement RPC (all grants flow through admin_grant_access_bundle)
REVOKE ALL ON FUNCTION public.admin_grant_entitlement(uuid, public.entitlement_plan, integer, integer, text) FROM PUBLIC, anon, authenticated;

-- =============================================================================
-- 4. Superadmin password reset audit RPC (authenticated-only)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.admin_log_password_reset(p_target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NOT private.is_superadmin() THEN
    RAISE EXCEPTION 'forbidden: superadmin required' USING ERRCODE = '42501';
  END IF;
  IF p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'target_user_id_required' USING ERRCODE = '22023';
  END IF;

  PERFORM private.log_admin_action(
    'reset_user_password',
    p_target_user_id,
    NULL,
    NULL,
    'Superadmin issued temporary password reset',
    '{}'::jsonb
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_log_password_reset(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_log_password_reset(uuid) TO authenticated;

-- =============================================================================
-- 5. Eliminate 99 redundant user_exam_enrollments writes during 100-Q mock grading
-- =============================================================================
CREATE OR REPLACE FUNCTION private.apply_answer_to_progress(
  p_user_id       uuid,
  p_exam_id       integer,
  p_subject_id    integer,
  p_mcq_id        bigint,
  p_is_correct    boolean,
  p_confidence    public.answer_confidence,
  p_is_mock       boolean,
  p_time_spent_ms integer,
  p_answered_at   timestamp with time zone DEFAULT now()
)
RETURNS TABLE(prev_state public.mcq_mastery_state, curr_state public.mcq_mastery_state)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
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
BEGIN
  SELECT ump.state, ump.consecutive_correct
    INTO v_old_state, v_old_consec
    FROM public.user_mcq_progress ump
   WHERE ump.user_id = p_user_id
     AND ump.mcq_id  = p_mcq_id
     FOR UPDATE;

  IF NOT FOUND THEN
    v_old_state  := 'unseen';
    v_old_consec := 0;
  END IF;

  SELECT s.new_state, s.new_consec, s.next_review_at
    INTO v_new_state, v_new_consec, v_next_rev
    FROM private.compute_next_mcq_state(v_old_state, v_old_consec, p_is_correct, p_confidence, p_answered_at) s;

  INSERT INTO public.user_mcq_progress (
    user_id, mcq_id, exam_id, subject_id,
    times_attempted, times_correct, times_wrong, consecutive_correct,
    state, seen_in_mock, first_seen_at, last_answered_at, next_review_at
  )
  VALUES (
    p_user_id, p_mcq_id, p_exam_id, p_subject_id,
    1,
    CASE WHEN p_is_correct THEN 1 ELSE 0 END,
    CASE WHEN p_is_correct THEN 0 ELSE 1 END,
    v_new_consec,
    v_new_state,
    p_is_mock,
    p_answered_at,
    p_answered_at,
    v_next_rev
  )
  ON CONFLICT (user_id, mcq_id) DO UPDATE
    SET times_attempted     = public.user_mcq_progress.times_attempted + 1,
        times_correct       = public.user_mcq_progress.times_correct + (CASE WHEN p_is_correct THEN 1 ELSE 0 END),
        times_wrong         = public.user_mcq_progress.times_wrong   + (CASE WHEN p_is_correct THEN 0 ELSE 1 END),
        consecutive_correct = v_new_consec,
        state               = v_new_state,
        seen_in_mock        = public.user_mcq_progress.seen_in_mock OR p_is_mock,
        first_seen_at       = coalesce(public.user_mcq_progress.first_seen_at, p_answered_at),
        last_answered_at    = p_answered_at,
        next_review_at      = v_next_rev,
        updated_at          = pg_catalog.now();

  v_sec := least(300, greatest(0, coalesce(p_time_spent_ms, 0) / 1000));

  SELECT p.timezone, p.last_active_date
    INTO v_tz, v_last_date
    FROM public.profiles p
   WHERE p.id = p_user_id;

  v_today := private.local_today(v_tz);

  INSERT INTO public.user_daily_activity (
    user_id, exam_id, day,
    answers_count, correct_count, prepare_answers, study_seconds
  )
  VALUES (
    p_user_id, p_exam_id, v_today,
    1,
    CASE WHEN p_is_correct THEN 1 ELSE 0 END,
    CASE WHEN p_is_mock THEN 0 ELSE 1 END,
    v_sec
  )
  ON CONFLICT (user_id, exam_id, day) DO UPDATE
    SET answers_count   = public.user_daily_activity.answers_count + 1,
        correct_count   = public.user_daily_activity.correct_count + (CASE WHEN p_is_correct THEN 1 ELSE 0 END),
        prepare_answers = public.user_daily_activity.prepare_answers + (CASE WHEN p_is_mock THEN 0 ELSE 1 END),
        study_seconds   = public.user_daily_activity.study_seconds + v_sec,
        updated_at      = pg_catalog.now();

  IF v_last_date IS NULL OR v_today > v_last_date THEN
    SELECT p.last_active_date, p.streak_days, p.longest_streak_days
      INTO v_last_date, v_streak, v_longest
      FROM public.profiles p
     WHERE p.id = p_user_id
       FOR UPDATE;

    IF v_last_date IS NULL OR v_today > v_last_date THEN
      IF v_last_date = (v_today - 1) THEN
        v_streak := coalesce(v_streak, 0) + 1;
      ELSE
        v_streak := 1;
      END IF;
      v_longest := greatest(coalesce(v_longest, 0), v_streak);

      UPDATE public.profiles
         SET streak_days         = v_streak,
             longest_streak_days = v_longest,
             last_active_date    = v_today
       WHERE id = p_user_id;
    END IF;
  END IF;

  -- For mock grading, grade_mock_session updates last_active_at once at the end (avoids 100x redundant row writes)
  IF NOT p_is_mock THEN
    UPDATE public.user_exam_enrollments
       SET last_active_at = pg_catalog.now()
     WHERE user_id = p_user_id
       AND exam_id = p_exam_id;
  END IF;

  RETURN QUERY SELECT v_old_state, v_new_state;
END;
$function$;

CREATE OR REPLACE FUNCTION private.grade_mock_session(
  p_session_id  uuid,
  p_final_items jsonb DEFAULT NULL::jsonb,
  p_was_auto    boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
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
BEGIN
  SELECT * INTO v_sess
    FROM public.quiz_sessions qs
   WHERE qs.id = p_session_id
     FOR UPDATE;

  IF NOT FOUND OR v_sess.mode NOT IN ('mock_full', 'mock_mini') THEN
    RAISE EXCEPTION 'mock_session_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_sess.submitted_at IS NOT NULL THEN
    SELECT qa.id, qa.final_score, qa.max_score, qa.percentage, qa.correct, qa.wrong, qa.skipped, qa.duration_seconds
      INTO r
      FROM public.quiz_attempts qa
     WHERE qa.session_id = p_session_id;

    RETURN pg_catalog.jsonb_build_object(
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
  END IF;

  IF p_final_items IS NOT NULL
     AND jsonb_typeof(p_final_items) = 'array'
     AND (v_sess.expires_at IS NULL OR pg_catalog.now() <= (v_sess.expires_at + interval '15 seconds')) THEN
    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_final_items)
    LOOP
      v_seq  := (v_elem ->> 'seq_no')::integer;
      v_opt  := nullif(pg_catalog.btrim(coalesce(v_elem ->> 'selected_option', '')), '')::char(1);
      v_mark := coalesce((v_elem ->> 'is_marked')::boolean, false);
      v_ms   := least(600000, greatest(0, coalesce((v_elem ->> 'time_spent_ms')::integer, 0)));

      UPDATE public.session_items si
         SET first_selected_option = coalesce(si.first_selected_option, v_opt),
             answer_changes        = CASE
               WHEN si.selected_option IS NOT NULL AND v_opt IS NOT NULL AND si.selected_option <> v_opt
               THEN si.answer_changes + 1
               ELSE si.answer_changes
             END,
             selected_option = v_opt,
             is_marked       = v_mark,
             time_spent_ms   = greatest(si.time_spent_ms, v_ms),
             answered_at     = CASE WHEN v_opt IS NOT NULL THEN coalesce(si.answered_at, pg_catalog.now()) ELSE NULL END
       WHERE si.session_id = p_session_id
         AND si.seq_no     = v_seq
         AND (v_opt IS NULL OR v_opt = ANY(si.option_layout));
    END LOOP;
  END IF;

  SELECT qa.percentage INTO v_prev_pct
    FROM public.quiz_attempts qa
   WHERE qa.user_id = v_sess.user_id
     AND qa.exam_id = v_sess.exam_id
     AND qa.mode    = v_sess.mode
   ORDER BY qa.created_at DESC
   LIMIT 1;

  UPDATE public.session_items si
     SET is_correct  = CASE WHEN si.selected_option IS NOT NULL THEN (si.selected_option = m.correct_option) ELSE NULL END,
         answered_at = CASE WHEN si.selected_option IS NOT NULL THEN coalesce(si.answered_at, pg_catalog.now()) ELSE NULL END
    FROM public.mcqs m
   WHERE si.session_id = p_session_id
     AND m.id          = si.mcq_id;

  INSERT INTO public.user_mcq_progress (user_id, mcq_id, exam_id, subject_id, seen_in_mock, first_seen_at)
  SELECT v_sess.user_id, si.mcq_id, v_sess.exam_id, si.subject_id, true, pg_catalog.now()
    FROM public.session_items si
   WHERE si.session_id      = p_session_id
     AND si.selected_option IS NULL
  ON CONFLICT (user_id, mcq_id) DO UPDATE
    SET seen_in_mock = true,
        updated_at   = pg_catalog.now();

  FOR r IN
    SELECT si.mcq_id, si.subject_id, si.is_correct, si.confidence, si.time_spent_ms, si.answered_at
      FROM public.session_items si
     WHERE si.session_id      = p_session_id
       AND si.selected_option IS NOT NULL
     ORDER BY si.seq_no ASC
  LOOP
    v_attempted := v_attempted + 1;
    IF r.is_correct THEN
      v_correct := v_correct + 1;
    ELSE
      v_wrong := v_wrong + 1;
    END IF;

    PERFORM private.apply_answer_to_progress(
      v_sess.user_id, v_sess.exam_id, r.subject_id, r.mcq_id,
      r.is_correct, r.confidence, true, r.time_spent_ms, r.answered_at
    );
  END LOOP;

  -- Single enrollment touch per mock submission
  UPDATE public.user_exam_enrollments
     SET last_active_at = pg_catalog.now()
   WHERE user_id = v_sess.user_id
     AND exam_id = v_sess.exam_id;

  v_skipped   := greatest(0, v_sess.total_questions - v_attempted);
  v_raw       := round(v_correct * v_sess.marks_per_correct, 2);
  v_deduction := CASE WHEN v_sess.negative_marking THEN round(v_wrong * v_sess.penalty_per_wrong, 2) ELSE 0.00 END;
  v_final     := round(v_raw - v_deduction, 2);
  v_max       := round(v_sess.total_questions * v_sess.marks_per_correct, 2);
  v_pct       := round(100.0 * v_final / greatest(1.00, v_max), 2);

  v_duration := least(
    coalesce(v_sess.time_limit_seconds, 5400),
    greatest(1, extract(epoch FROM (pg_catalog.now() - v_sess.started_at))::integer)
  );

  SELECT count(*)::integer INTO v_mastered
    FROM public.session_items si
    JOIN public.user_mcq_progress ump
      ON ump.user_id = v_sess.user_id AND ump.mcq_id = si.mcq_id
   WHERE si.session_id = p_session_id
     AND si.is_correct = true
     AND ump.state     = 'mastered';

  UPDATE public.quiz_sessions
     SET status        = CASE WHEN p_was_auto THEN 'expired'::public.session_status ELSE 'completed'::public.session_status END,
         submitted_at  = pg_catalog.now(),
         last_saved_at = pg_catalog.now()
   WHERE id = p_session_id;

  INSERT INTO public.quiz_attempts (
    session_id, user_id, exam_id, mode, title,
    total_questions, attempted, correct, wrong, skipped,
    marks_per_correct, negative_marking, penalty_per_wrong,
    raw_score, negative_deduction, final_score, max_score, percentage,
    duration_seconds, was_auto_submitted, newly_mastered, added_to_wrong
  )
  VALUES (
    p_session_id, v_sess.user_id, v_sess.exam_id, v_sess.mode, v_sess.title,
    v_sess.total_questions, v_attempted, v_correct, v_wrong, v_skipped,
    v_sess.marks_per_correct, v_sess.negative_marking, v_sess.penalty_per_wrong,
    v_raw, v_deduction, v_final, v_max, v_pct,
    v_duration, p_was_auto, v_mastered, v_wrong
  )
  RETURNING id INTO v_attempt_id;

  SELECT p.timezone INTO v_tz FROM public.profiles p WHERE p.id = v_sess.user_id;
  INSERT INTO public.user_daily_activity (user_id, exam_id, day, mocks_completed)
  VALUES (v_sess.user_id, v_sess.exam_id, private.local_today(v_tz), 1)
  ON CONFLICT (user_id, exam_id, day) DO UPDATE
    SET mocks_completed = public.user_daily_activity.mocks_completed + 1,
        updated_at      = pg_catalog.now();

  PERFORM private.recompute_user_exam_stats(v_sess.user_id, v_sess.exam_id);

  RETURN pg_catalog.jsonb_build_object(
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
    'delta_pct',           CASE WHEN v_prev_pct IS NOT NULL THEN round(v_pct - v_prev_pct, 2) ELSE NULL END,
    'duration_seconds',    v_duration,
    'was_auto_submitted',  p_was_auto,
    'newly_mastered',      v_mastered,
    'added_to_wrong',      v_wrong
  );
END;
$function$;

COMMIT;
