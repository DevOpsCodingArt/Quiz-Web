-- Migration 0030: Fix get_session_review payload mismatch that crashed Prepare Summary & Mock Result pages
-- Restores filter_counts, insights.wrong_after_changing_answer, and per-item marks_delta
-- while preserving strict private.has_job_access() enforcement from Migration 0026.

BEGIN;

CREATE OR REPLACE FUNCTION public.get_session_review(
  p_session_id uuid,
  p_filter     text DEFAULT 'all'::text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid        uuid := (SELECT auth.uid());
  v_sess       record;
  v_attempt    record;
  v_by_subj    jsonb;
  v_items      jsonb;
  v_cnt_all    integer := 0;
  v_cnt_wrong  integer := 0;
  v_cnt_skip   integer := 0;
  v_cnt_corr   integer := 0;
  v_cnt_marked integer := 0;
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

  SELECT
    count(*)::integer,
    count(*) FILTER (WHERE si.is_correct = false)::integer,
    count(*) FILTER (WHERE si.selected_option IS NULL)::integer,
    count(*) FILTER (WHERE si.is_correct = true)::integer,
    count(*) FILTER (WHERE si.is_marked = true)::integer,
    count(*) FILTER (WHERE si.is_correct = false AND si.answer_changes > 0)::integer
  INTO
    v_cnt_all, v_cnt_wrong, v_cnt_skip, v_cnt_corr, v_cnt_marked, v_changed_wr
  FROM public.session_items si
  WHERE si.session_id = p_session_id;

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
        'marks_delta',           CASE
                                   WHEN si.selected_option IS NULL THEN 0.00
                                   WHEN si.is_correct = true       THEN v_sess.marks_per_correct
                                   WHEN v_sess.negative_marking    THEN -v_sess.penalty_per_wrong
                                   ELSE 0.00
                                 END,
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
    'session_id',       v_sess.id,
    'exam_id',          v_sess.exam_id,
    'mode',             v_sess.mode,
    'status',           v_sess.status,
    'title',            v_sess.title,
    'submitted_at',     v_sess.submitted_at,
    'changed_to_wrong', v_changed_wr,
    'attempt',          CASE WHEN v_attempt.id IS NOT NULL THEN pg_catalog.to_jsonb(v_attempt) ELSE NULL END,
    'filter_counts',    pg_catalog.jsonb_build_object(
                          'all',     v_cnt_all,
                          'wrong',   v_cnt_wrong,
                          'skipped', v_cnt_skip,
                          'correct', v_cnt_corr,
                          'marked',  v_cnt_marked
                        ),
    'insights',         pg_catalog.jsonb_build_object(
                          'wrong_after_changing_answer', v_changed_wr
                        ),
    'by_subject',       v_by_subj,
    'items',            v_items
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_session_review(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_session_review(uuid, text) TO authenticated;

COMMIT;
