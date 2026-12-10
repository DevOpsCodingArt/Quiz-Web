-- ============================================================================
-- Migration 0026: Strict Job-Level RBAC, Zero-Job Provisioning,
--                 Job Access Request/Approval Workflow, Session Re-Auth,
--                 and High-Concurrency Write/Index Optimizations
-- ============================================================================

-- 1. Explicit job access policy (never auto-unlock just because price = 0)
ALTER TABLE public.exams
  ADD COLUMN IF NOT EXISTS access_policy text NOT NULL DEFAULT 'approval_required';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'exams_access_policy_check'
       AND conrelid = 'public.exams'::regclass
  ) THEN
    ALTER TABLE public.exams
      ADD CONSTRAINT exams_access_policy_check
      CHECK (access_policy IN ('approval_required', 'open_free'));
  END IF;
END $$;

-- 2. Extend enrollment status to distinguish admin-revoked vs archived,
--    and lock down candidate column privileges so users cannot self-archive to bypass RBAC
ALTER TABLE public.user_exam_enrollments
  DROP CONSTRAINT IF EXISTS user_exam_enrollments_status_check;

ALTER TABLE public.user_exam_enrollments
  ADD CONSTRAINT user_exam_enrollments_status_check
  CHECK (status IN ('active', 'archived', 'revoked'));

REVOKE UPDATE (status) ON public.user_exam_enrollments FROM authenticated;

-- 3. New table: public.job_access_requests (Candidate requests -> Superadmin verifies payment & approves)
CREATE TABLE IF NOT EXISTS public.job_access_requests (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  exam_id        integer NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  status         text NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  payment_method text NOT NULL DEFAULT '' CHECK (char_length(payment_method) <= 60),
  payment_ref    text NOT NULL DEFAULT '' CHECK (char_length(payment_ref) <= 120),
  amount_pkr     integer NOT NULL DEFAULT 0 CHECK (amount_pkr >= 0),
  candidate_note text NOT NULL DEFAULT '' CHECK (char_length(candidate_note) <= 500),
  admin_note     text NOT NULL DEFAULT '' CHECK (char_length(admin_note) <= 500),
  reviewed_by    uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at    timestamptz,
  entitlement_id bigint REFERENCES public.entitlements(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_job_access_req_one_pending
  ON public.job_access_requests (user_id, exam_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_job_access_requests_status_created
  ON public.job_access_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_job_access_requests_user_exam
  ON public.job_access_requests (user_id, exam_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_job_access_requests_updated_at ON public.job_access_requests;
CREATE TRIGGER trg_job_access_requests_updated_at
  BEFORE UPDATE ON public.job_access_requests
  FOR EACH ROW EXECUTE FUNCTION private.tg_set_updated_at();

ALTER TABLE public.job_access_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS own_job_access_req_read ON public.job_access_requests;
CREATE POLICY own_job_access_req_read
  ON public.job_access_requests
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

REVOKE ALL ON public.job_access_requests FROM anon, authenticated;
GRANT SELECT ON public.job_access_requests TO authenticated;

-- 4. High-concurrency RBAC & history indexes
CREATE INDEX IF NOT EXISTS idx_entitlements_user_exam_active
  ON public.entitlements (user_id, exam_id, valid_until DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_entitlements_user_all_access
  ON public.entitlements (user_id, valid_until DESC)
  WHERE status = 'active' AND plan = 'all_access';

CREATE INDEX IF NOT EXISTS idx_quiz_sessions_user_started
  ON public.quiz_sessions (user_id, started_at DESC);

-- 5. Single-Source-of-Truth RBAC Predicates
CREATE OR REPLACE FUNCTION private.has_paid_entitlement(p_user_id uuid, p_exam_id integer)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT
    EXISTS (
      SELECT 1
        FROM public.exams x
       WHERE x.id = p_exam_id
         AND x.is_published = true
         AND x.access_policy = 'open_free'
    )
    OR EXISTS (
      SELECT 1
        FROM public.entitlements ent
       WHERE ent.user_id = p_user_id
         AND ent.status  = 'active'
         AND pg_catalog.now() BETWEEN ent.valid_from AND ent.valid_until
         AND (
           ent.plan = 'all_access'
           OR ent.exam_id = p_exam_id
         )
    );
$$;

CREATE OR REPLACE FUNCTION private.has_job_access(p_exam_id integer)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.user_exam_enrollments e
      JOIN public.exams x ON x.id = e.exam_id AND x.is_published = true
      JOIN public.profiles p ON p.id = e.user_id AND p.status = 'active'
     WHERE e.user_id = (SELECT auth.uid())
       AND e.exam_id = p_exam_id
       AND e.status  = 'active'
       AND (
         p.role = 'superadmin'
         OR x.access_policy = 'open_free'
         OR private.has_paid_entitlement(e.user_id, p_exam_id)
       )
  );
$$;

-- 6. Clean up any legacy unentitled active enrollments (e.g. paid Job B but self-enrolled in Job A)
UPDATE public.user_exam_enrollments e
   SET status     = 'revoked',
       updated_at = pg_catalog.now()
  FROM public.exams x, public.profiles p
 WHERE x.id = e.exam_id
   AND p.id = e.user_id
   AND e.status = 'active'
   AND p.role <> 'superadmin'
   AND x.access_policy = 'approval_required'
   AND NOT EXISTS (
     SELECT 1
       FROM public.entitlements ent
      WHERE ent.user_id = e.user_id
        AND ent.status  = 'active'
        AND pg_catalog.now() BETWEEN ent.valid_from AND ent.valid_until
        AND (ent.plan = 'all_access' OR ent.exam_id = e.exam_id)
   );

UPDATE public.profiles p
   SET active_exam_id = (
     SELECT e.exam_id
       FROM public.user_exam_enrollments e
      WHERE e.user_id = p.id
        AND e.status  = 'active'
      ORDER BY e.last_active_at DESC
      LIMIT 1
   )
 WHERE p.active_exam_id IS NOT NULL
   AND NOT EXISTS (
     SELECT 1
       FROM public.user_exam_enrollments e
      WHERE e.user_id = p.id
        AND e.exam_id = p.active_exam_id
        AND e.status  = 'active'
   );

-- 7. Lock down enroll_in_job(): only open_free OR already entitled OR superadmin
CREATE OR REPLACE FUNCTION public.enroll_in_job(
  p_exam_id      integer,
  p_test_date    date DEFAULT NULL::date,
  p_target_score integer DEFAULT 80
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid    uuid := (SELECT auth.uid());
  v_exam   record;
  v_enroll record;
BEGIN
  IF v_uid IS NULL OR NOT private.is_active_account() THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  SELECT x.id, x.slug, x.title, x.short_title, x.roll_prefix, x.is_published,
         x.access_policy, coalesce(x.access_price_pkr, 0) AS access_price_pkr
    INTO v_exam
    FROM public.exams x
   WHERE x.id = p_exam_id
     AND x.is_published = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'job_not_found_or_unpublished' USING ERRCODE = 'P0002';
  END IF;

  IF v_exam.access_policy <> 'open_free'
     AND NOT private.is_superadmin()
     AND NOT private.has_paid_entitlement(v_uid, p_exam_id) THEN
    RAISE EXCEPTION 'job_access_required: submit an access request and wait for administrator approval for this job'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.user_exam_enrollments (user_id, exam_id, test_date, target_score, status, last_active_at)
  VALUES (
    v_uid,
    p_exam_id,
    p_test_date,
    least(100, greatest(33, coalesce(p_target_score, 80))),
    'active',
    pg_catalog.now()
  )
  ON CONFLICT (user_id, exam_id) DO UPDATE
    SET status         = 'active',
        test_date      = coalesce(excluded.test_date, public.user_exam_enrollments.test_date),
        target_score   = coalesce(excluded.target_score, public.user_exam_enrollments.target_score),
        last_active_at = pg_catalog.now(),
        updated_at     = pg_catalog.now()
  RETURNING * INTO v_enroll;

  UPDATE public.profiles
     SET active_exam_id = p_exam_id
   WHERE id = v_uid;

  RETURN pg_catalog.jsonb_build_object(
    'exam_id',      v_exam.id,
    'slug',         v_exam.slug,
    'title',        v_exam.title,
    'roll_number',  v_exam.roll_prefix || '-' || pg_catalog.lpad(v_enroll.roll_seq::text, 5, '0'),
    'status',       v_enroll.status,
    'target_score', v_enroll.target_score,
    'test_date',    v_enroll.test_date
  );
END;
$$;

-- 8. Fast validated helper for switching active job in background
CREATE OR REPLACE FUNCTION public.set_active_exam(p_exam_id integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR NOT private.has_job_access(p_exam_id) THEN
    RAISE EXCEPTION 'not_enrolled_in_job' USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles
     SET active_exam_id = p_exam_id
   WHERE id = v_uid;

  UPDATE public.user_exam_enrollments
     SET last_active_at = pg_catalog.now()
   WHERE user_id = v_uid
     AND exam_id = p_exam_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_active_exam(integer) TO authenticated;

-- 9. Update get_my_jobs() to return strictly authorized active jobs only
CREATE OR REPLACE FUNCTION public.get_my_jobs()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid      uuid := (SELECT auth.uid());
  v_is_super boolean := private.is_superadmin();
  v_tz       text;
  v_today    date;
  v_res      jsonb;
BEGIN
  IF v_uid IS NULL THEN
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
$$;

-- 10. Candidate Job Catalog Status + Access Request RPCs
CREATE OR REPLACE FUNCTION public.get_my_job_catalog_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid      uuid := (SELECT auth.uid());
  v_is_super boolean := private.is_superadmin();
  v_res      jsonb;
BEGIN
  IF v_uid IS NULL OR NOT private.is_active_account() THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',                       x.id,
        'slug',                     x.slug,
        'title',                    x.title,
        'short_title',              x.short_title,
        'bps_scale',                x.bps_scale,
        'department',               x.department,
        'roll_prefix',              x.roll_prefix,
        'total_mcqs',               x.total_mcqs,
        'mock_total_questions',     x.mock_total_questions,
        'mock_duration_minutes',    x.mock_duration_minutes,
        'negative_marking_penalty', x.negative_marking_penalty,
        'official_test_date',       x.official_test_date,
        'employment_type',          x.employment_type,
        'contract_duration',        x.contract_duration,
        'apply_url',                x.apply_url,
        'access_price_pkr',         x.access_price_pkr,
        'access_policy',            x.access_policy,
        'agency_short',             ag.short_name,
        'agency_name',              ag.name,
        'theme_accent',             ag.theme_accent,
        'subjects_count',           (SELECT count(*)::integer FROM public.subjects s WHERE s.exam_id = x.id AND s.is_active = true),
        'has_access',               (
                                      v_is_super
                                      OR x.access_policy = 'open_free'
                                      OR private.has_paid_entitlement(v_uid, x.id)
                                    ),
        'is_enrolled',              EXISTS (
                                      SELECT 1 FROM public.user_exam_enrollments e
                                       WHERE e.user_id = v_uid AND e.exam_id = x.id AND e.status = 'active'
                                    ),
        'pending_request',          (
                                      SELECT pg_catalog.jsonb_build_object(
                                        'id',             r.id,
                                        'status',         r.status,
                                        'payment_method', r.payment_method,
                                        'payment_ref',    r.payment_ref,
                                        'amount_pkr',     r.amount_pkr,
                                        'candidate_note', r.candidate_note,
                                        'created_at',     r.created_at
                                      )
                                        FROM public.job_access_requests r
                                       WHERE r.user_id = v_uid AND r.exam_id = x.id AND r.status = 'pending'
                                       LIMIT 1
                                    ),
        'latest_request',           (
                                      SELECT pg_catalog.jsonb_build_object(
                                        'id',          r.id,
                                        'status',      r.status,
                                        'admin_note',  r.admin_note,
                                        'reviewed_at', r.reviewed_at,
                                        'created_at',  r.created_at
                                      )
                                        FROM public.job_access_requests r
                                       WHERE r.user_id = v_uid AND r.exam_id = x.id
                                       ORDER BY r.created_at DESC
                                       LIMIT 1
                                    )
      )
      ORDER BY x.display_order ASC, x.id ASC
    ),
    '[]'::jsonb
  )
  INTO v_res
  FROM public.exams x
  JOIN public.agencies ag ON ag.id = x.agency_id
  WHERE x.is_published = true;

  RETURN v_res;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_job_catalog_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.request_job_access(
  p_exam_id        integer,
  p_payment_method text DEFAULT '',
  p_payment_ref    text DEFAULT '',
  p_amount_pkr     integer DEFAULT 0,
  p_note           text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid    uuid := (SELECT auth.uid());
  v_exam   record;
  v_req    record;
  v_method text := pg_catalog.substr(pg_catalog.btrim(coalesce(p_payment_method, '')), 1, 60);
  v_ref    text := pg_catalog.substr(pg_catalog.btrim(coalesce(p_payment_ref, '')), 1, 120);
  v_note   text := pg_catalog.substr(pg_catalog.btrim(coalesce(p_note, '')), 1, 500);
  v_amt    integer := greatest(0, coalesce(p_amount_pkr, 0));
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
$$;

GRANT EXECUTE ON FUNCTION public.request_job_access(integer, text, text, integer, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_job_access_request(p_request_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR NOT private.is_active_account() THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.job_access_requests
     SET status     = 'cancelled',
         updated_at = pg_catalog.now()
   WHERE id      = p_request_id
     AND user_id = v_uid
     AND status  = 'pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'pending_request_not_found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.cancel_job_access_request(bigint) TO authenticated;

-- 11. Superadmin Job Access Request Queue & Approval RPCs
CREATE OR REPLACE FUNCTION public.admin_list_job_access_requests(
  p_status  text DEFAULT 'pending',
  p_exam_id integer DEFAULT NULL,
  p_limit   integer DEFAULT 50,
  p_offset  integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_lim   integer := least(100, greatest(1, coalesce(p_limit, 50)));
  v_off   integer := greatest(0, coalesce(p_offset, 0));
  v_st    text := nullif(pg_catalog.btrim(coalesce(p_status, '')), '');
  v_total integer := 0;
  v_rows  jsonb;
BEGIN
  IF NOT private.is_superadmin() THEN
    RAISE EXCEPTION 'forbidden: superadmin required' USING ERRCODE = '42501';
  END IF;

  WITH rows AS (
    SELECT
      r.id,
      r.user_id,
      p.username,
      p.full_name,
      p.email,
      p.phone,
      r.exam_id,
      x.slug AS exam_slug,
      x.title AS exam_title,
      x.short_title AS exam_short_title,
      x.access_price_pkr AS exam_price_pkr,
      r.status,
      r.payment_method,
      r.payment_ref,
      r.amount_pkr,
      r.candidate_note,
      r.admin_note,
      r.reviewed_at,
      r.entitlement_id,
      r.created_at,
      count(*) OVER ()::integer AS full_count
    FROM public.job_access_requests r
    JOIN public.profiles p ON p.id = r.user_id
    JOIN public.exams x ON x.id = r.exam_id
    WHERE (v_st IS NULL OR v_st = 'all' OR r.status = v_st)
      AND (p_exam_id IS NULL OR r.exam_id = p_exam_id)
    ORDER BY (r.status = 'pending') DESC, r.created_at DESC
    LIMIT v_lim OFFSET v_off
  )
  SELECT
    coalesce(max(full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(rows) - 'full_count'), '[]'::jsonb)
  INTO v_total, v_rows
  FROM rows;

  RETURN pg_catalog.jsonb_build_object(
    'total',         v_total,
    'pending_count', (SELECT count(*)::integer FROM public.job_access_requests WHERE status = 'pending'),
    'items',         v_rows
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_job_access_requests(text, integer, integer, integer) TO authenticated;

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

GRANT EXECUTE ON FUNCTION public.admin_resolve_job_access_request(bigint, text, text, integer, integer, text, text) TO authenticated;

-- 12. Harden admin_provision_user_access: support 0-job creation ('no_jobs') and reject empty 'jobs' scope
CREATE OR REPLACE FUNCTION public.admin_provision_user_access(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_target      uuid := (p_payload ->> 'user_id')::uuid;
  v_username    text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_payload ->> 'username', '')));
  v_full_name   text := pg_catalog.btrim(coalesce(p_payload ->> 'full_name', ''));
  v_phone       text := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'phone', '')), '');
  v_city        text := coalesce(nullif(pg_catalog.btrim(p_payload ->> 'city'), ''), 'Lahore');
  v_role        public.app_role := coalesce(nullif(pg_catalog.btrim(p_payload ->> 'role'), '')::public.app_role, 'candidate');
  v_enroll_ids  integer[];
  v_eid         integer;
  v_first_eid   integer := NULL;
  v_access_mode text := coalesce(nullif(p_payload ->> 'access_mode', ''), 'no_jobs');
  v_scope       text := coalesce(nullif(p_payload ->> 'access_scope', ''), 'jobs');
  v_access_res  jsonb := NULL;
BEGIN
  IF NOT private.is_superadmin() THEN
    RAISE EXCEPTION 'forbidden: superadmin required' USING ERRCODE = '42501';
  END IF;
  IF v_target IS NULL THEN
    RAISE EXCEPTION 'user_id_required' USING ERRCODE = '22023';
  END IF;
  IF v_username !~ '^[a-z0-9_]{3,32}$' THEN
    RAISE EXCEPTION 'invalid_username_format' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.username = v_username AND p.id <> v_target) THEN
    RAISE EXCEPTION 'username_already_taken' USING ERRCODE = '23505';
  END IF;
  IF v_access_mode NOT IN ('no_jobs', 'free_standard', 'free_full_access', 'paid_pass') THEN
    RAISE EXCEPTION 'invalid_access_mode' USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles
     SET username  = v_username,
         full_name = v_full_name,
         phone     = v_phone,
         city      = v_city,
         role      = v_role
   WHERE id = v_target;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'profile_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_access_mode IN ('free_full_access', 'paid_pass') THEN
    SELECT public.admin_grant_access_bundle(
      pg_catalog.jsonb_build_object(
        'target_user_id', v_target,
        'access_kind',    CASE WHEN v_access_mode = 'free_full_access' THEN 'free_grant' ELSE 'paid' END,
        'scope',          v_scope,
        'exam_ids',       coalesce(p_payload -> 'access_exam_ids', p_payload -> 'enroll_exam_ids', '[]'::jsonb),
        'valid_days',     coalesce((p_payload ->> 'valid_days')::integer, 90),
        'amount_pkr',     coalesce((p_payload ->> 'amount_pkr')::integer, 0),
        'payment_ref',    coalesce(p_payload ->> 'payment_ref', ''),
        'reason',         coalesce(nullif(pg_catalog.btrim(p_payload ->> 'reason'), ''), 'Account created by administrator')
      )
    ) INTO v_access_res;

    -- For all_access grants, optionally enroll in selected initial jobs if provided
    IF v_scope = 'all_access' THEN
      SELECT array_agg(x.id)
        INTO v_enroll_ids
        FROM jsonb_array_elements_text(coalesce(p_payload -> 'enroll_exam_ids', '[]'::jsonb)) AS val
        JOIN public.exams x ON x.id = val::integer;

      IF coalesce(array_length(v_enroll_ids, 1), 0) > 0 THEN
        v_first_eid := v_enroll_ids[1];
        FOREACH v_eid IN ARRAY v_enroll_ids LOOP
          INSERT INTO public.user_exam_enrollments (user_id, exam_id, status)
          VALUES (v_target, v_eid, 'active')
          ON CONFLICT (user_id, exam_id) DO UPDATE
            SET status = 'active', last_active_at = pg_catalog.now();
        END LOOP;

        UPDATE public.profiles
           SET active_exam_id = coalesce(active_exam_id, v_first_eid)
         WHERE id = v_target;
      END IF;
    END IF;
  ELSE
    -- 'no_jobs' (or legacy 'free_standard'): zero entitlements & zero forced enrollments
    INSERT INTO public.user_notifications (user_id, kind, priority, title, body, action_url, action_label)
    VALUES (
      v_target,
      'system',
      'normal',
      'Welcome to your account',
      'Your account is ready. Open My Jobs to request access to any published job preparation track.',
      '/my-jobs',
      'Open My Jobs →'
    );
  END IF;

  PERFORM private.log_admin_action(
    'provision_user',
    v_target,
    NULL,
    NULL,
    coalesce(p_payload ->> 'reason', 'Admin provisioned user'),
    pg_catalog.jsonb_build_object(
      'role',           v_role,
      'access_mode',    v_access_mode,
      'access_scope',   v_scope,
      'enrolled_count', coalesce(array_length(v_enroll_ids, 1), 0)
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'user_id',     v_target,
    'username',    v_username,
    'role',        v_role,
    'access_mode', v_access_mode,
    'access',      v_access_res
  );
END;
$$;

-- 13. Cascade revocation in admin_revoke_entitlement()
CREATE OR REPLACE FUNCTION public.admin_revoke_entitlement(p_entitlement_id bigint, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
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

  -- Cascade-revoke any enrollment on approval_required exams that no longer has an active entitlement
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

  -- Repoint profiles.active_exam_id if it pointed to a revoked enrollment
  UPDATE public.profiles p
     SET active_exam_id = (
       SELECT e.exam_id
         FROM public.user_exam_enrollments e
        WHERE e.user_id = p.id
          AND e.status  = 'active'
        ORDER BY e.last_active_at DESC
        LIMIT 1
     )
   WHERE p.id = v_ent.user_id
     AND p.active_exam_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.user_exam_enrollments e
        WHERE e.user_id = p.id
          AND e.exam_id = p.active_exam_id
          AND e.status  = 'active'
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
$$;

-- 14. Update admin_upsert_exam to support access_policy
CREATE OR REPLACE FUNCTION public.admin_upsert_exam(p_payload jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_id            integer := (p_payload ->> 'id')::integer;
  v_agency_id     integer := (p_payload ->> 'agency_id')::integer;
  v_agency_text   text    := pg_catalog.btrim(coalesce(p_payload ->> 'agency_name', p_payload ->> 'agency_text', ''));
  v_emp_type      text    := coalesce(nullif(pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'employment_type')), ''), 'permanent');
  v_contract_dur  text    := pg_catalog.btrim(coalesce(p_payload ->> 'contract_duration', ''));
  v_apply_url     text    := pg_catalog.btrim(coalesce(p_payload ->> 'apply_url', ''));
  v_price_pkr     integer := coalesce((p_payload ->> 'access_price_pkr')::integer, 0);
  v_access_policy text    := coalesce(nullif(pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'access_policy')), ''), 'approval_required');
BEGIN
  IF NOT private.is_superadmin() THEN
    RAISE EXCEPTION 'forbidden: superadmin required' USING ERRCODE = '42501';
  END IF;

  IF v_emp_type NOT IN ('permanent', 'contract') THEN
    RAISE EXCEPTION 'invalid_employment_type' USING ERRCODE = '22023';
  END IF;
  IF v_access_policy NOT IN ('approval_required', 'open_free') THEN
    RAISE EXCEPTION 'invalid_access_policy' USING ERRCODE = '22023';
  END IF;
  IF v_emp_type = 'permanent' THEN
    v_contract_dur := '';
  END IF;
  IF v_apply_url <> '' AND v_apply_url !~* '^https?://' THEN
    RAISE EXCEPTION 'apply_url_must_start_with_http_or_https' USING ERRCODE = '22023';
  END IF;
  IF v_price_pkr < 0 THEN
    RAISE EXCEPTION 'access_price_must_be_non_negative' USING ERRCODE = '22023';
  END IF;

  IF v_agency_text <> '' THEN
    v_agency_id := private.resolve_or_create_agency(v_agency_text);
  END IF;

  IF v_id IS NULL THEN
    IF v_agency_id IS NULL THEN
      RAISE EXCEPTION 'agency_required' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.exams (
      agency_id, slug, roll_prefix, title, short_title, bps_scale,
      employment_type, contract_duration, apply_url, access_price_pkr, access_policy,
      department, category, description, syllabus_summary_md, cutoff_guidance_md,
      mock_total_questions, mock_duration_minutes, marks_per_correct, negative_marking_penalty,
      passing_percentage, free_daily_mcq_limit, free_mock_limit,
      has_urdu, official_test_date, is_published, display_order
    )
    VALUES (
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
      v_access_policy,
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
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.exams
       SET agency_id                = coalesce(v_agency_id, agency_id),
           slug                     = coalesce(nullif(pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'slug')), ''), slug),
           roll_prefix              = coalesce(nullif(pg_catalog.upper(pg_catalog.btrim(p_payload ->> 'roll_prefix')), ''), roll_prefix),
           title                    = coalesce(nullif(pg_catalog.btrim(p_payload ->> 'title'), ''), title),
           short_title              = coalesce(nullif(pg_catalog.btrim(p_payload ->> 'short_title'), ''), short_title),
           bps_scale                = CASE WHEN p_payload ? 'bps_scale' THEN coalesce(p_payload ->> 'bps_scale', '') ELSE bps_scale END,
           employment_type          = CASE WHEN p_payload ? 'employment_type' THEN v_emp_type ELSE employment_type END,
           contract_duration        = CASE WHEN p_payload ? 'contract_duration' OR (p_payload ? 'employment_type' AND v_emp_type = 'permanent') THEN v_contract_dur ELSE contract_duration END,
           apply_url                = CASE WHEN p_payload ? 'apply_url' THEN v_apply_url ELSE apply_url END,
           access_price_pkr         = CASE WHEN p_payload ? 'access_price_pkr' THEN v_price_pkr ELSE access_price_pkr END,
           access_policy            = CASE WHEN p_payload ? 'access_policy' THEN v_access_policy ELSE access_policy END,
           department               = CASE WHEN p_payload ? 'department' THEN coalesce(p_payload ->> 'department', '') ELSE department END,
           category                 = coalesce(p_payload ->> 'category', category),
           description              = CASE WHEN p_payload ? 'description' THEN coalesce(p_payload ->> 'description', '') ELSE description END,
           syllabus_summary_md      = CASE WHEN p_payload ? 'syllabus_summary_md' THEN coalesce(p_payload ->> 'syllabus_summary_md', '') ELSE syllabus_summary_md END,
           cutoff_guidance_md       = CASE WHEN p_payload ? 'cutoff_guidance_md' THEN coalesce(p_payload ->> 'cutoff_guidance_md', '') ELSE cutoff_guidance_md END,
           mock_total_questions     = coalesce((p_payload ->> 'mock_total_questions')::integer, mock_total_questions),
           mock_duration_minutes    = coalesce((p_payload ->> 'mock_duration_minutes')::integer, mock_duration_minutes),
           marks_per_correct        = coalesce((p_payload ->> 'marks_per_correct')::numeric, marks_per_correct),
           negative_marking_penalty = coalesce((p_payload ->> 'negative_marking_penalty')::numeric, negative_marking_penalty),
           passing_percentage       = coalesce((p_payload ->> 'passing_percentage')::numeric, passing_percentage),
           free_daily_mcq_limit     = coalesce((p_payload ->> 'free_daily_mcq_limit')::integer, free_daily_mcq_limit),
           free_mock_limit          = coalesce((p_payload ->> 'free_mock_limit')::integer, free_mock_limit),
           has_urdu                 = coalesce((p_payload ->> 'has_urdu')::boolean, has_urdu),
           official_test_date       = CASE WHEN p_payload ? 'official_test_date' THEN nullif(pg_catalog.btrim(coalesce(p_payload ->> 'official_test_date', '')), '')::date ELSE official_test_date END,
           is_published             = coalesce((p_payload ->> 'is_published')::boolean, is_published),
           display_order            = coalesce((p_payload ->> 'display_order')::integer, display_order)
     WHERE id = v_id;
  END IF;

  PERFORM private.log_admin_action('upsert_exam', NULL, v_id, NULL, '', p_payload);
  RETURN v_id;
END;
$$;

-- 15. Validate subject belongs to exam inside staff_upsert_mcq()
CREATE OR REPLACE FUNCTION public.staff_upsert_mcq(p_payload jsonb)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid          uuid := (SELECT auth.uid());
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
  v_target_exam  integer;
BEGIN
  IF NOT private.is_content_staff() THEN
    RAISE EXCEPTION 'forbidden: content staff required' USING ERRCODE = '42501';
  END IF;

  v_corr_ans := CASE v_corr_opt
    WHEN 'A' THEN v_opt_a
    WHEN 'B' THEN v_opt_b
    WHEN 'C' THEN v_opt_c
    WHEN 'D' THEN v_opt_d
    WHEN 'E' THEN v_opt_e
  END;

  v_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.lower(pg_catalog.regexp_replace(v_question || '||' || coalesce(v_corr_ans, ''), '\s+', ' ', 'g')),
        'UTF8'
      )
    ),
    'hex'
  );

  IF v_id IS NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.subjects s WHERE s.id = v_subject_id AND s.exam_id = v_exam_id
    ) THEN
      RAISE EXCEPTION 'subject_does_not_belong_to_exam' USING ERRCODE = '22023';
    END IF;

    SELECT coalesce(max(m.subject_seq), 0) + 1
      INTO v_seq
      FROM public.mcqs m
     WHERE m.exam_id = v_exam_id AND m.subject_id = v_subject_id;

    INSERT INTO public.mcqs (
      exam_id, subject_id, subject_seq, content_hash,
      question, question_urdu,
      option_a, option_b, option_c, option_d, option_e,
      correct_option, correct_answer,
      explanation_why_md, explanation_extra_md,
      source_label, source_url, is_public_sample, status
    )
    VALUES (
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
    RETURNING id, pg_catalog.to_jsonb(mcqs.*) INTO v_id, v_after;

    v_change_type := 'create';
  ELSE
    SELECT m.exam_id, pg_catalog.to_jsonb(m.*)
      INTO v_target_exam, v_before
      FROM public.mcqs m
     WHERE m.id = v_id
       FOR UPDATE;

    IF v_before IS NULL THEN
      RAISE EXCEPTION 'mcq_not_found' USING ERRCODE = 'P0002';
    END IF;

    IF v_subject_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.subjects s WHERE s.id = v_subject_id AND s.exam_id = v_target_exam
    ) THEN
      RAISE EXCEPTION 'subject_does_not_belong_to_exam' USING ERRCODE = '22023';
    END IF;

    UPDATE public.mcqs
       SET subject_id           = coalesce(v_subject_id, subject_id),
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
     WHERE id = v_id
    RETURNING exam_id, pg_catalog.to_jsonb(mcqs.*) INTO v_exam_id, v_after;

    v_change_type := CASE WHEN v_status = 'archived' THEN 'archive' ELSE 'edit' END;
  END IF;

  INSERT INTO public.mcq_revisions (mcq_id, exam_id, editor_id, change_type, before_snapshot, after_snapshot, reason)
  VALUES (v_id, v_exam_id, v_uid, v_change_type, coalesce(v_before, '{}'::jsonb), v_after, coalesce(p_payload ->> 'reason', ''));

  PERFORM private.log_admin_action('staff_' || v_change_type || '_mcq', NULL, v_exam_id, v_id);
  RETURN v_id;
END;
$$;

-- 16. High-Concurrency Scaling: avoid per-answer FOR UPDATE lock on profiles & O(1) incremental stats delta
CREATE OR REPLACE FUNCTION private.apply_answer_to_progress(
  p_user_id       uuid,
  p_exam_id       integer,
  p_subject_id    integer,
  p_mcq_id        bigint,
  p_is_correct    boolean,
  p_confidence    public.answer_confidence,
  p_is_mock       boolean,
  p_time_spent_ms integer,
  p_answered_at   timestamptz DEFAULT now()
)
RETURNS TABLE(prev_state public.mcq_mastery_state, curr_state public.mcq_mastery_state)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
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

  -- Read timezone & last_active_date without locking `profiles`; only lock once per day when streak advances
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

  UPDATE public.user_exam_enrollments
     SET last_active_at = pg_catalog.now()
   WHERE user_id = p_user_id
     AND exam_id = p_exam_id;

  RETURN QUERY SELECT v_old_state, v_new_state;
END;
$$;

CREATE OR REPLACE FUNCTION private.apply_answer_stats_delta(
  p_user_id    uuid,
  p_exam_id    integer,
  p_subject_id integer,
  p_prev_state public.mcq_mastery_state,
  p_curr_state public.mcq_mastery_state,
  p_is_correct boolean,
  p_study_sec  integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_d_seen     integer := (CASE WHEN p_prev_state = 'unseen' AND p_curr_state <> 'unseen' THEN 1 ELSE 0 END);
  v_d_c1       integer := (CASE WHEN p_curr_state = 'correct1' THEN 1 ELSE 0 END)
                        - (CASE WHEN p_prev_state = 'correct1' THEN 1 ELSE 0 END);
  v_d_wrong    integer := (CASE WHEN p_curr_state IN ('wrong', 'recovering') THEN 1 ELSE 0 END)
                        - (CASE WHEN p_prev_state IN ('wrong', 'recovering') THEN 1 ELSE 0 END);
  v_d_mastered integer := (CASE WHEN p_curr_state = 'mastered' THEN 1 ELSE 0 END)
                        - (CASE WHEN p_prev_state = 'mastered' THEN 1 ELSE 0 END);
  v_d_corr     integer := CASE WHEN p_is_correct THEN 1 ELSE 0 END;
  v_subj_q     integer := 1;
BEGIN
  SELECT greatest(1, s.question_count) INTO v_subj_q
    FROM public.subjects s
   WHERE s.id = p_subject_id AND s.exam_id = p_exam_id;

  INSERT INTO public.user_subject_stats (
    user_id, exam_id, subject_id,
    seen_count, correct1_count, wrong_pool_count, mastered_count,
    answers_total, answers_correct, mastery_pct, accuracy_pct, updated_at
  )
  VALUES (
    p_user_id, p_exam_id, p_subject_id,
    greatest(0, v_d_seen), greatest(0, v_d_c1), greatest(0, v_d_wrong), greatest(0, v_d_mastered),
    1, v_d_corr,
    least(100.00, round(100.0 * (greatest(0, v_d_mastered) + 0.5 * greatest(0, v_d_c1)) / greatest(1, v_subj_q), 2)),
    CASE WHEN p_is_correct THEN 100.00 ELSE 0.00 END,
    pg_catalog.now()
  )
  ON CONFLICT (user_id, exam_id, subject_id) DO UPDATE
    SET seen_count       = greatest(0, public.user_subject_stats.seen_count + v_d_seen),
        correct1_count   = greatest(0, public.user_subject_stats.correct1_count + v_d_c1),
        wrong_pool_count = greatest(0, public.user_subject_stats.wrong_pool_count + v_d_wrong),
        mastered_count   = greatest(0, public.user_subject_stats.mastered_count + v_d_mastered),
        answers_total    = public.user_subject_stats.answers_total + 1,
        answers_correct  = public.user_subject_stats.answers_correct + v_d_corr,
        mastery_pct      = least(
                             100.00,
                             round(
                               100.0 * (
                                 greatest(0, public.user_subject_stats.mastered_count + v_d_mastered) +
                                 0.5 * greatest(0, public.user_subject_stats.correct1_count + v_d_c1)
                               ) / greatest(1, v_subj_q),
                               2
                             )
                           ),
        accuracy_pct     = round(
                             100.0 * (public.user_subject_stats.answers_correct + v_d_corr) /
                             greatest(1, public.user_subject_stats.answers_total + 1),
                             2
                           ),
        updated_at       = pg_catalog.now();

  INSERT INTO public.user_exam_stats (
    user_id, exam_id,
    seen_count, correct1_count, wrong_pool_count, mastered_count,
    answers_total, answers_correct, study_seconds, updated_at
  )
  VALUES (
    p_user_id, p_exam_id,
    greatest(0, v_d_seen), greatest(0, v_d_c1), greatest(0, v_d_wrong), greatest(0, v_d_mastered),
    1, v_d_corr, greatest(0, p_study_sec), pg_catalog.now()
  )
  ON CONFLICT (user_id, exam_id) DO UPDATE
    SET seen_count       = greatest(0, public.user_exam_stats.seen_count + v_d_seen),
        correct1_count   = greatest(0, public.user_exam_stats.correct1_count + v_d_c1),
        wrong_pool_count = greatest(0, public.user_exam_stats.wrong_pool_count + v_d_wrong),
        mastered_count   = greatest(0, public.user_exam_stats.mastered_count + v_d_mastered),
        answers_total    = public.user_exam_stats.answers_total + 1,
        answers_correct  = public.user_exam_stats.answers_correct + v_d_corr,
        study_seconds    = public.user_exam_stats.study_seconds + greatest(0, p_study_sec),
        updated_at       = pg_catalog.now();
END;
$$;

-- 17. Re-verify private.has_job_access(v_sess.exam_id) across ALL 6 session RPCs
CREATE OR REPLACE FUNCTION public.get_session_state(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid           uuid := (SELECT auth.uid());
  v_sess          record;
  v_reveal_inline boolean;
  v_items         jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_sess
    FROM public.quiz_sessions qs
   WHERE qs.id = p_session_id AND qs.user_id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'session_not_found' USING ERRCODE = '42501';
  END IF;

  IF NOT private.has_job_access(v_sess.exam_id) THEN
    RAISE EXCEPTION 'job_access_revoked' USING ERRCODE = '42501';
  END IF;

  v_reveal_inline := (v_sess.mode = 'prepare' AND NOT coalesce((v_sess.config ->> 'reveal_at_end')::boolean, false));

  SELECT coalesce(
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
        'reveal', CASE
          WHEN v_reveal_inline AND si.selected_option IS NOT NULL THEN
            pg_catalog.jsonb_build_object(
              'is_correct',           si.is_correct,
              'correct_option',       m.correct_option,
              'correct_answer',       m.correct_answer,
              'explanation_why_md',   m.explanation_why_md,
              'explanation_extra_md', m.explanation_extra_md,
              'source_label',         m.source_label
            )
          ELSE NULL
        END
      )
      ORDER BY si.seq_no ASC
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM public.session_items si
  JOIN public.mcqs m ON m.id = si.mcq_id
  JOIN public.subjects s ON s.id = si.subject_id
  LEFT JOIN public.user_mcq_progress ump ON ump.user_id = v_uid AND ump.mcq_id = m.id
  WHERE si.session_id = p_session_id;

  RETURN pg_catalog.jsonb_build_object(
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
    'remaining_seconds',  CASE
                            WHEN v_sess.expires_at IS NOT NULL
                            THEN greatest(0, extract(epoch FROM (v_sess.expires_at - pg_catalog.now()))::integer)
                            ELSE NULL
                          END,
    'submitted_at',       v_sess.submitted_at,
    'items',              v_items
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.check_prepare_answer(
  p_session_id      uuid,
  p_seq_no          integer,
  p_selected_option character,
  p_time_spent_ms   integer DEFAULT 0,
  p_confidence      public.answer_confidence DEFAULT NULL::public.answer_confidence
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid           uuid := (SELECT auth.uid());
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
  v_study_sec     integer;
BEGIN
  IF v_uid IS NULL OR NOT private.is_active_account() THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  PERFORM private.check_rate_limit(v_uid::text, 'check_answer', 60, 120);

  SELECT * INTO v_sess
    FROM public.quiz_sessions qs
   WHERE qs.id      = p_session_id
     AND qs.user_id = v_uid
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'session_not_found' USING ERRCODE = '42501';
  END IF;
  IF NOT private.has_job_access(v_sess.exam_id) THEN
    RAISE EXCEPTION 'job_access_revoked' USING ERRCODE = '42501';
  END IF;
  IF v_sess.mode <> 'prepare' THEN
    RAISE EXCEPTION 'wrong_session_mode: check_prepare_answer is only allowed in prepare mode' USING ERRCODE = '22023';
  END IF;
  IF v_sess.status <> 'active' THEN
    RAISE EXCEPTION 'session_not_active' USING ERRCODE = '22023';
  END IF;

  v_pause_reveal  := coalesce((v_sess.config ->> 'pause_on_reveal')::boolean, true);
  v_reveal_at_end := coalesce((v_sess.config ->> 'reveal_at_end')::boolean, false);

  IF NOT v_pause_reveal AND v_sess.expires_at IS NOT NULL AND pg_catalog.now() > (v_sess.expires_at + interval '15 seconds') THEN
    RAISE EXCEPTION 'prepare_session_time_expired' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_item
    FROM public.session_items si
   WHERE si.session_id = p_session_id
     AND si.seq_no     = p_seq_no
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'question_seq_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_mcq FROM public.mcqs m WHERE m.id = v_item.mcq_id;

  IF v_item.selected_option IS NOT NULL THEN
    IF v_reveal_at_end THEN
      RETURN pg_catalog.jsonb_build_object(
        'already_answered', true,
        'seq_no',           p_seq_no,
        'selected_option',  v_item.selected_option,
        'revealed',         false
      );
    END IF;

    RETURN pg_catalog.jsonb_build_object(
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
  END IF;

  SELECT coalesce(x.free_daily_mcq_limit, 0)
    INTO v_exam_limit
    FROM public.exams x
   WHERE x.id = v_sess.exam_id;

  IF v_exam_limit > 0 AND NOT private.has_paid_entitlement(v_uid, v_sess.exam_id) THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtext('prep_ans:' || v_uid::text || ':' || v_sess.exam_id::text)
    );
    SELECT p.timezone INTO v_tz FROM public.profiles p WHERE p.id = v_uid;
    v_today := private.local_today(v_tz);
    SELECT coalesce(uda.prepare_answers, 0)
      INTO v_today_prep
      FROM public.user_daily_activity uda
     WHERE uda.user_id = v_uid AND uda.exam_id = v_sess.exam_id AND uda.day = v_today;

    IF v_today_prep >= v_exam_limit THEN
      RAISE EXCEPTION 'free_daily_limit_reached: you have completed your % free Prepare MCQs today', v_exam_limit
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF p_selected_option IS NULL OR NOT (p_selected_option = ANY(v_item.option_layout)) THEN
    RAISE EXCEPTION 'invalid_option_selection' USING ERRCODE = '22023';
  END IF;

  v_is_correct := (p_selected_option = v_mcq.correct_option);
  v_study_sec  := least(300, greatest(0, coalesce(p_time_spent_ms, 0) / 1000));

  UPDATE public.session_items
     SET selected_option       = p_selected_option,
         first_selected_option = p_selected_option,
         is_correct            = v_is_correct,
         confidence            = p_confidence,
         time_spent_ms         = least(300000, greatest(0, coalesce(p_time_spent_ms, 0))),
         answered_at           = pg_catalog.now()
   WHERE session_id = p_session_id
     AND seq_no     = p_seq_no;

  UPDATE public.quiz_sessions
     SET active_seconds = active_seconds + v_study_sec,
         current_seq_no = least(total_questions, p_seq_no + 1),
         last_saved_at  = pg_catalog.now()
   WHERE id = p_session_id;

  SELECT p.prev_state, p.curr_state
    INTO v_prev_state, v_curr_state
    FROM private.apply_answer_to_progress(
      v_uid, v_sess.exam_id, v_item.subject_id, v_item.mcq_id,
      v_is_correct, p_confidence, false, p_time_spent_ms, pg_catalog.now()
    ) p;

  -- O(1) incremental rollup on every click (full recompute runs on session finish / mock grade)
  PERFORM private.apply_answer_stats_delta(
    v_uid, v_sess.exam_id, v_item.subject_id, v_prev_state, v_curr_state, v_is_correct, v_study_sec
  );

  IF v_reveal_at_end THEN
    RETURN pg_catalog.jsonb_build_object(
      'seq_no',          p_seq_no,
      'selected_option', p_selected_option,
      'revealed',        false
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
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
    'newly_mastered',       (v_prev_state <> 'mastered' AND v_curr_state = 'mastered'),
    'revealed',             true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_prepare_session(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid        uuid := (SELECT auth.uid());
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
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_sess
    FROM public.quiz_sessions qs
   WHERE qs.id = p_session_id AND qs.user_id = v_uid
     FOR UPDATE;

  IF NOT FOUND OR v_sess.mode <> 'prepare' THEN
    RAISE EXCEPTION 'prepare_session_not_found' USING ERRCODE = '42501';
  END IF;

  IF NOT private.has_job_access(v_sess.exam_id) THEN
    RAISE EXCEPTION 'job_access_revoked' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_exam FROM public.exams x WHERE x.id = v_sess.exam_id;

  SELECT
    count(*) FILTER (WHERE si.selected_option IS NOT NULL)::integer,
    count(*) FILTER (WHERE si.is_correct = true)::integer,
    count(*) FILTER (WHERE si.is_correct = false)::integer,
    count(*) FILTER (WHERE si.selected_option IS NULL)::integer,
    coalesce(sum(si.time_spent_ms) / 1000, 0)::integer
  INTO v_attempted, v_correct, v_wrong, v_skipped, v_duration
  FROM public.session_items si
  WHERE si.session_id = p_session_id;

  IF v_duration = 0 THEN
    v_duration := greatest(1, v_sess.active_seconds);
  END IF;

  SELECT count(*)::integer
    INTO v_mastered
    FROM public.session_items si
    JOIN public.user_mcq_progress ump
      ON ump.user_id = v_uid AND ump.mcq_id = si.mcq_id
   WHERE si.session_id = p_session_id
     AND si.is_correct = true
     AND ump.state     = 'mastered';

  v_pct := round(100.0 * v_correct / greatest(1, v_sess.total_questions), 2);

  IF v_sess.status = 'active' THEN
    UPDATE public.quiz_sessions
       SET status        = 'completed',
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
      p_session_id, v_uid, v_sess.exam_id, 'prepare', v_sess.title,
      v_sess.total_questions, v_attempted, v_correct, v_wrong, v_skipped,
      v_sess.marks_per_correct, false, 0.00,
      v_correct * v_sess.marks_per_correct, 0.00,
      v_correct * v_sess.marks_per_correct,
      v_sess.total_questions * v_sess.marks_per_correct,
      v_pct, v_duration, false, v_mastered, v_wrong
    )
    ON CONFLICT (session_id) DO UPDATE
      SET attempted = excluded.attempted
    RETURNING id INTO v_attempt_id;

    PERFORM private.recompute_user_exam_stats(v_uid, v_sess.exam_id);
  ELSE
    SELECT qa.id INTO v_attempt_id FROM public.quiz_attempts qa WHERE qa.session_id = p_session_id;
  END IF;

  SELECT coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'subject_id',   sub.subject_id,
        'subject_name', sub.subject_name,
        'total',        sub.total,
        'correct',      sub.correct,
        'wrong',        sub.wrong,
        'skipped',      sub.skipped
      )
      ORDER BY sub.display_order ASC
    ),
    '[]'::jsonb
  )
  INTO v_by_subj
  FROM (
    SELECT
      s.id AS subject_id,
      s.name AS subject_name,
      s.display_order,
      count(*)::integer AS total,
      count(*) FILTER (WHERE si.is_correct = true)::integer AS correct,
      count(*) FILTER (WHERE si.is_correct = false)::integer AS wrong,
      count(*) FILTER (WHERE si.selected_option IS NULL)::integer AS skipped
    FROM public.session_items si
    JOIN public.subjects s ON s.id = si.subject_id
    WHERE si.session_id = p_session_id
    GROUP BY s.id, s.name, s.display_order
  ) sub;

  RETURN pg_catalog.jsonb_build_object(
    'attempt_id',           v_attempt_id,
    'session_id',           p_session_id,
    'total_questions',      v_sess.total_questions,
    'attempted',            v_attempted,
    'correct',              v_correct,
    'wrong',                v_wrong,
    'skipped',              v_skipped,
    'percentage',           v_pct,
    'duration_seconds',     v_duration,
    'avg_sec_per_answered', CASE WHEN v_attempted > 0 THEN round(v_duration::numeric / v_attempted, 1) ELSE 0 END,
    'exam_pace_sec',        round((v_exam.mock_duration_minutes * 60.0) / greatest(1, v_exam.mock_total_questions), 1),
    'newly_mastered',       v_mastered,
    'added_to_wrong',       v_wrong,
    'by_subject',           v_by_subj
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.save_mock_draft(
  p_session_id     uuid,
  p_items          jsonb,
  p_current_seq_no integer DEFAULT NULL::integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid  uuid := (SELECT auth.uid());
  v_sess record;
  v_elem jsonb;
  v_seq  integer;
  v_opt  char(1);
  v_mark boolean;
  v_ms   integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_sess
    FROM public.quiz_sessions qs
   WHERE qs.id = p_session_id AND qs.user_id = v_uid
     FOR UPDATE;

  IF NOT FOUND OR v_sess.mode NOT IN ('mock_full', 'mock_mini') THEN
    RAISE EXCEPTION 'mock_session_not_found' USING ERRCODE = '42501';
  END IF;
  IF NOT private.has_job_access(v_sess.exam_id) THEN
    RAISE EXCEPTION 'job_access_revoked' USING ERRCODE = '42501';
  END IF;
  IF v_sess.status <> 'active' OR v_sess.submitted_at IS NOT NULL THEN
    RAISE EXCEPTION 'mock_already_submitted' USING ERRCODE = '22023';
  END IF;
  IF v_sess.expires_at IS NOT NULL AND pg_catalog.now() > v_sess.expires_at THEN
    RAISE EXCEPTION 'mock_time_expired' USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(p_items) = 'array' THEN
    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items)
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
             answered_at     = CASE WHEN v_opt IS NOT NULL THEN pg_catalog.now() ELSE NULL END
       WHERE si.session_id = p_session_id
         AND si.seq_no     = v_seq
         AND (v_opt IS NULL OR v_opt = ANY(si.option_layout));
    END LOOP;
  END IF;

  UPDATE public.quiz_sessions
     SET current_seq_no = coalesce(least(total_questions, greatest(1, p_current_seq_no)), current_seq_no),
         last_saved_at  = pg_catalog.now()
   WHERE id = p_session_id;

  RETURN pg_catalog.jsonb_build_object(
    'saved_at',          pg_catalog.now(),
    'remaining_seconds', greatest(0, extract(epoch FROM (v_sess.expires_at - pg_catalog.now()))::integer)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_mock_session(
  p_session_id  uuid,
  p_final_items jsonb DEFAULT NULL::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid     uuid := (SELECT auth.uid());
  v_exam_id integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  SELECT qs.exam_id INTO v_exam_id
    FROM public.quiz_sessions qs
   WHERE qs.id = p_session_id
     AND qs.user_id = v_uid
     AND qs.mode IN ('mock_full', 'mock_mini');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'mock_session_not_found' USING ERRCODE = '42501';
  END IF;
  IF NOT private.has_job_access(v_exam_id) THEN
    RAISE EXCEPTION 'job_access_revoked' USING ERRCODE = '42501';
  END IF;

  RETURN private.grade_mock_session(p_session_id, p_final_items, false);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_session_review(
  p_session_id uuid,
  p_filter     text DEFAULT 'all'::text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid        uuid := (SELECT auth.uid());
  v_sess       record;
  v_attempt    record;
  v_by_subj    jsonb;
  v_items      jsonb;
  v_changed_wr integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_sess
    FROM public.quiz_sessions qs
   WHERE qs.id = p_session_id AND qs.user_id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'session_not_found' USING ERRCODE = '42501';
  END IF;

  IF NOT private.has_job_access(v_sess.exam_id) THEN
    RAISE EXCEPTION 'job_access_revoked' USING ERRCODE = '42501';
  END IF;

  IF v_sess.submitted_at IS NULL AND (
    v_sess.mode IN ('mock_full', 'mock_mini')
    OR coalesce((v_sess.config ->> 'reveal_at_end')::boolean, false)
  ) THEN
    RAISE EXCEPTION 'forbidden_review_before_submit' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_attempt FROM public.quiz_attempts qa WHERE qa.session_id = p_session_id;

  SELECT count(*)::integer INTO v_changed_wr
    FROM public.session_items si
   WHERE si.session_id     = p_session_id
     AND si.is_correct     = false
     AND si.answer_changes > 0;

  SELECT coalesce(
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
      ORDER BY sub.display_order ASC
    ),
    '[]'::jsonb
  )
  INTO v_by_subj
  FROM (
    SELECT
      s.id AS subject_id,
      s.name AS subject_name,
      s.display_order,
      count(*)::integer AS total,
      count(*) FILTER (WHERE si.is_correct = true)::integer AS correct,
      count(*) FILTER (WHERE si.is_correct = false)::integer AS wrong,
      count(*) FILTER (WHERE si.selected_option IS NULL)::integer AS skipped,
      round(
        count(*) FILTER (WHERE si.is_correct = true) * v_sess.marks_per_correct -
        (CASE WHEN v_sess.negative_marking THEN count(*) FILTER (WHERE si.is_correct = false) * v_sess.penalty_per_wrong ELSE 0 END),
        2
      ) AS marks_earned
    FROM public.session_items si
    JOIN public.subjects s ON s.id = si.subject_id
    WHERE si.session_id = p_session_id
    GROUP BY s.id, s.name, s.display_order
  ) sub;

  SELECT coalesce(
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
        'is_correct',            si.is_correct,
        'is_marked',             si.is_marked,
        'time_spent_ms',         si.time_spent_ms,
        'correct_option',        m.correct_option,
        'correct_answer',        m.correct_answer,
        'explanation_why_md',    m.explanation_why_md,
        'explanation_extra_md',  m.explanation_extra_md,
        'source_label',          m.source_label,
        'bookmarked',            coalesce(ump.bookmarked, false),
        'user_note',             coalesce(ump.user_note, '')
      )
      ORDER BY si.seq_no ASC
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM public.session_items si
  JOIN public.mcqs m ON m.id = si.mcq_id
  JOIN public.subjects s ON s.id = si.subject_id
  LEFT JOIN public.user_mcq_progress ump ON ump.user_id = v_uid AND ump.mcq_id = m.id
  WHERE si.session_id = p_session_id
    AND (
      p_filter = 'all'
      OR (p_filter = 'wrong'   AND si.is_correct = false)
      OR (p_filter = 'skipped' AND si.selected_option IS NULL)
      OR (p_filter = 'marked'  AND si.is_marked = true)
      OR (p_filter = 'correct' AND si.is_correct = true)
    );

  RETURN pg_catalog.jsonb_build_object(
    'session_id',           v_sess.id,
    'exam_id',              v_sess.exam_id,
    'mode',                 v_sess.mode,
    'status',               v_sess.status,
    'title',                v_sess.title,
    'submitted_at',         v_sess.submitted_at,
    'changed_to_wrong',     v_changed_wr,
    'attempt',              CASE WHEN v_attempt.id IS NOT NULL THEN pg_catalog.to_jsonb(v_attempt) ELSE NULL END,
    'by_subject',           v_by_subj,
    'items',                v_items
  );
END;
$$;

-- 18. Optimize search_job_bank_paginated() query predicate (avoid unnecessary dual GIN OR scan)
CREATE OR REPLACE FUNCTION public.search_job_bank_paginated(
  p_exam_id      integer,
  p_subject_id   integer DEFAULT NULL::integer,
  p_state_filter text DEFAULT 'all'::text,
  p_query        text DEFAULT ''::text,
  p_limit        integer DEFAULT 20,
  p_offset       integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid        uuid := (SELECT auth.uid());
  v_lim        integer := least(25, greatest(1, coalesce(p_limit, 20)));
  v_off        integer := greatest(0, coalesce(p_offset, 0));
  v_q          text := pg_catalog.btrim(coalesce(p_query, ''));
  v_use_fts    boolean := (v_q <> '' AND pg_catalog.char_length(v_q) >= 3 AND v_q ~ '^[A-Za-z0-9\s''"-]+$');
  v_total      integer := 0;
  v_rows       jsonb;
BEGIN
  IF v_uid IS NULL OR NOT private.has_job_access(p_exam_id) THEN
    RAISE EXCEPTION 'not_enrolled_in_job' USING ERRCODE = '42501';
  END IF;

  PERFORM private.check_rate_limit(v_uid::text, 'bank_search', 60, 45);

  IF EXISTS (
    SELECT 1 FROM public.quiz_sessions qs
     WHERE qs.user_id = v_uid
       AND qs.exam_id = p_exam_id
       AND qs.mode IN ('mock_full', 'mock_mini')
       AND qs.status  = 'active'
       AND qs.submitted_at IS NULL
       AND (qs.expires_at IS NULL OR qs.expires_at > pg_catalog.now())
  ) THEN
    RAISE EXCEPTION 'bank_locked_during_active_mock: finish or submit your active Mock Test first'
      USING ERRCODE = '42501';
  END IF;

  WITH filtered AS (
    SELECT
      m.id AS mcq_id,
      s.id AS subject_id,
      s.name AS subject_name,
      m.subject_seq,
      m.question,
      m.question_urdu,
      private.render_mcq_options(
        private.build_option_layout(m.option_a, m.option_b, m.option_c, m.option_d, m.option_e),
        m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
      ) AS options,
      CASE WHEN coalesce(ump.state, 'unseen') <> 'unseen' THEN m.correct_option ELSE NULL END AS correct_option,
      CASE WHEN coalesce(ump.state, 'unseen') <> 'unseen' THEN m.explanation_why_md ELSE NULL END AS explanation_why_md,
      CASE WHEN coalesce(ump.state, 'unseen') <> 'unseen' THEN m.explanation_extra_md ELSE NULL END AS explanation_extra_md,
      coalesce(ump.state, 'unseen') AS state,
      coalesce(ump.bookmarked, false) AS bookmarked,
      coalesce(ump.user_note, '') AS user_note,
      count(*) OVER ()::integer AS full_count
    FROM public.mcqs m
    JOIN public.subjects s ON s.id = m.subject_id AND s.exam_id = m.exam_id
    LEFT JOIN public.user_mcq_progress ump ON ump.user_id = v_uid AND ump.mcq_id = m.id
    WHERE m.exam_id   = p_exam_id
      AND m.status    = 'verified'
      AND m.is_canary = false
      AND (p_subject_id IS NULL OR m.subject_id = p_subject_id)
      AND (
        p_state_filter = 'all'
        OR (p_state_filter = 'unseen'     AND coalesce(ump.state, 'unseen') = 'unseen')
        OR (p_state_filter = 'wrong'      AND ump.state IN ('wrong', 'recovering'))
        OR (p_state_filter = 'mastered'   AND ump.state = 'mastered')
        OR (p_state_filter = 'bookmarked' AND ump.bookmarked = true)
      )
      AND (
        v_q = ''
        OR (v_use_fts AND m.search_tsv @@ pg_catalog.websearch_to_tsquery('english', v_q))
        OR (NOT v_use_fts AND m.question ILIKE ('%' || v_q || '%'))
      )
    ORDER BY s.display_order ASC, m.subject_seq ASC
    LIMIT v_lim OFFSET v_off
  )
  SELECT
    coalesce(max(f.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(f) - 'full_count'), '[]'::jsonb)
  INTO v_total, v_rows
  FROM filtered f;

  RETURN pg_catalog.jsonb_build_object(
    'total',  v_total,
    'limit',  v_lim,
    'offset', v_off,
    'items',  v_rows
  );
END;
$$;
