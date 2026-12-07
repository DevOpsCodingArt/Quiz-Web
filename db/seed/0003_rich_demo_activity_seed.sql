-- ============================================================================
-- 0003_rich_demo_activity_seed.sql
-- Purpose: Rich realistic demo data for deep end-to-end UI/UX testing across
--          Candidate (Readiness Seal, Mock Trend, Kashi Heatmap, Wrong/Due Pool,
--          Bookmarks/Notes, Notifications, Announcements) and Superadmin
--          (KPIs, Cohort Funnel, Readiness Histogram, User-360, Reports, Psychometrics).
-- Safe to run on dev/staging database.
-- ============================================================================

do $$
declare
  v_admin    uuid;
  v_cand     uuid;
  v_ayesha   uuid;
  v_bilal    uuid;
  v_fatima   uuid;
  v_usman    uuid;
  v_today    date := (now() at time zone 'Asia/Karachi')::date;
  v_sid      uuid;
  v_rec      record;
  v_mcq      record;
  v_idx      integer;
  v_pick     char(1);
  v_is_ok    boolean;
  v_corr     integer;
  v_wrong    integer;
  v_skip     integer;
  v_raw      numeric(6,2);
  v_ded      numeric(6,2);
  v_final    numeric(6,2);
  v_pct      numeric(5,2);
  v_day_off  integer;
  v_ans_cnt  integer;
  v_m_ids    bigint[];
begin
  select id into v_admin  from public.profiles where email = 'superadmin@tayyari.pk';
  select id into v_cand   from public.profiles where email = 'candidate@tayyari.pk';
  select id into v_ayesha from public.profiles where email = 'ayesha.khan@tayyari.pk';
  select id into v_bilal  from public.profiles where email = 'bilal.ahmed@tayyari.pk';
  select id into v_fatima from public.profiles where email = 'fatima.zahra@tayyari.pk';
  select id into v_usman  from public.profiles where email = 'usman.tariq@tayyari.pk';

  -- 1. Paid Entitlements (Ayesha: PPSC Job Pass PKR 1,500; Bilal: All-Access PKR 2,900)
  if v_ayesha is not null and not exists (select 1 from public.entitlements where user_id = v_ayesha) then
    insert into public.entitlements (user_id, exam_id, plan, status, valid_from, valid_until, amount_pkr, provider, granted_by, notes)
    values (v_ayesha, 1, 'job_pass', 'active', now() - interval '12 days', now() + interval '78 days', 1500, 'safepay', v_admin, 'PPSC IO 90-day Job Pass');
  end if;

  if v_bilal is not null and not exists (select 1 from public.entitlements where user_id = v_bilal) then
    insert into public.entitlements (user_id, exam_id, plan, status, valid_from, valid_until, amount_pkr, provider, granted_by, notes)
    values (v_bilal, null, 'all_access', 'active', now() - interval '8 days', now() + interval '172 days', 2900, 'payfast', v_admin, 'All-Access 6-month pass');
  end if;

  -- 2. Official Job Announcements
  if not exists (select 1 from public.job_announcements where exam_id = 1) then
    insert into public.job_announcements (exam_id, kind, title, body_md, official_url, is_published, published_at)
    values
      (1, 'test_date', 'PPSC Intelligence Officer (BS-16) Tentative Written Test Schedule', 'Written screening paper (100 MCQs, 90 minutes, -0.25 negative marking) expected next month across Lahore, Rawalpindi, Multan, and Faisalabad centers.', 'https://www.ppsc.gop.pk', true, now() - interval '3 days'),
      (1, 'syllabus', 'Confirmed 10-Subject One-Paper Breakdown', 'Includes General Knowledge, Pakistan Studies, Current Affairs, Islamic Studies, Geography, Basic Math, English, Urdu, Everyday Science, and Computer Studies.', 'https://www.ppsc.gop.pk', true, now() - interval '9 days');
  end if;

  if not exists (select 1 from public.job_announcements where exam_id = 2) then
    insert into public.job_announcements (exam_id, kind, title, body_md, official_url, is_published, published_at)
    values
      (2, 'admit_card', 'PSCA PCO 2026 Roll Number Slips Notice', 'Shortlisted applicants should verify their CNIC and center timing on the official PSCA recruitment portal 7 days prior to written test.', 'https://psca.gop.pk', true, now() - interval '2 days'),
      (2, 'update', 'Zero Negative Marking Confirmed for PCO Written Paper', 'Attempt all 100 questions carefully — unanswered OMR bubbles receive 0 marks and wrong picks carry no penalty.', 'https://psca.gop.pk', true, now() - interval '6 days');
  end if;

  -- 3. Unread Notifications for primary candidate@tayyari.pk
  if v_cand is not null and not exists (select 1 from public.user_notifications where user_id = v_cand) then
    insert into public.user_notifications (user_id, exam_id, kind, title, body, action_url, is_read, created_at)
    values
      (v_cand, 1, 'due_review', '4 mistakes are due for spaced review today', 'Clear your Wrong Recovery Pool in Prepare Mode to lock them into 2x Mastered.', '/jobs/ppsc-intelligence-officer-bs16/prepare?pool=wrong&count=10', false, now() - interval '2 hours'),
      (v_cand, 1, 'announcement', 'PPSC IO Written Test Schedule Update', 'New syllabus & exam center briefing posted on your Job Hub.', '/jobs/ppsc-intelligence-officer-bs16/home', false, now() - interval '1 day');
  end if;

  -- 4. Seed Mock & Prepare Sessions + Attempts across candidates (idempotent check by title tag)
  -- Helper loop: seed 3 progressive mocks for candidate@tayyari.pk + 1-2 mocks for each demo user
  for v_rec in
    select * from (values
      (v_cand,   1, 'mock_full'::public.session_mode, 'Full Mock Nº 1',       12, 11, 6, 3, 0.25),
      (v_cand,   1, 'mock_mini'::public.session_mode, 'Mini Mock (20) Nº 2',   6, 14, 4, 2, 0.25),
      (v_cand,   1, 'mock_mini'::public.session_mode, 'Mini Mock (20) Nº 3',   2, 16, 3, 1, 0.25),
      (v_ayesha, 1, 'mock_full'::public.session_mode, 'Full Mock Nº 1',       14, 15, 4, 1, 0.25),
      (v_ayesha, 1, 'mock_full'::public.session_mode, 'Full Mock Nº 2',        7, 17, 2, 1, 0.25),
      (v_ayesha, 1, 'mock_full'::public.session_mode, 'Full Mock Nº 3',        1, 18, 1, 1, 0.25),
      (v_bilal,  1, 'mock_full'::public.session_mode, 'Full Mock Nº 1',        9, 12, 6, 2, 0.25),
      (v_bilal,  2, 'mock_full'::public.session_mode, 'Full Mock Nº 1',        4, 10, 3, 1, 0.00),
      (v_fatima, 2, 'mock_full'::public.session_mode, 'Full Mock Nº 1',        5, 11, 2, 1, 0.00),
      (v_usman,  1, 'mock_full'::public.session_mode, 'Full Mock Nº 1',        3,  8, 9, 3, 0.25)
    ) as t(uid, eid, mode, title, days_ago, target_corr, target_wrong, target_skip, pen)
    where t.uid is not null
  loop
    if exists (
      select 1 from public.quiz_sessions qs
       where qs.user_id = v_rec.uid and qs.exam_id = v_rec.eid and qs.title = v_rec.title
    ) then
      continue;
    end if;

    v_sid := gen_random_uuid();
    select array_agg(m.id order by m.id asc) into v_m_ids
      from public.mcqs m
     where m.exam_id = v_rec.eid and m.status = 'verified' and m.is_canary = false;

    if v_m_ids is null or cardinality(v_m_ids) = 0 then
      continue;
    end if;

    insert into public.quiz_sessions (
      id, user_id, exam_id, mode, status, title, config,
      total_questions, marks_per_correct, negative_marking, penalty_per_wrong,
      time_limit_seconds, active_seconds, started_at, last_saved_at, submitted_at
    )
    values (
      v_sid, v_rec.uid, v_rec.eid, v_rec.mode, 'completed', v_rec.title,
      jsonb_build_object('demo_seed', true),
      cardinality(v_m_ids), 1.00, (v_rec.pen > 0), v_rec.pen,
      1080, 740,
      now() - make_interval(days => v_rec.days_ago, mins => 20),
      now() - make_interval(days => v_rec.days_ago, mins => 2),
      now() - make_interval(days => v_rec.days_ago)
    );

    v_idx := 0;
    v_corr := 0;
    v_wrong := 0;
    v_skip := 0;

    for v_mcq in
      select m.id, m.subject_id, m.correct_option
        from public.mcqs m
       where m.id = any(v_m_ids)
       order by m.subject_id asc, m.id asc
    loop
      v_idx := v_idx + 1;
      if v_idx <= v_rec.target_corr then
        v_pick := v_mcq.correct_option;
        v_is_ok := true;
        v_corr := v_corr + 1;
      elsif v_idx <= (v_rec.target_corr + v_rec.target_wrong) then
        v_pick := case when v_mcq.correct_option = 'A' then 'B' else 'A' end;
        v_is_ok := false;
        v_wrong := v_wrong + 1;
      else
        v_pick := null;
        v_is_ok := null;
        v_skip := v_skip + 1;
      end if;

      insert into public.session_items (
        session_id, user_id, exam_id, seq_no, mcq_id, subject_id, option_layout,
        selected_option, first_selected_option, answer_changes, is_correct,
        confidence, is_marked, time_spent_ms, answered_at
      )
      values (
        v_sid, v_rec.uid, v_rec.eid, v_idx, v_mcq.id, v_mcq.subject_id,
        array['A','B','C','D']::char(1)[],
        v_pick,
        case when v_is_ok = false and (v_idx % 3 = 0) then v_mcq.correct_option else v_pick end,
        case when v_is_ok = false and (v_idx % 3 = 0) then 1 else 0 end,
        v_is_ok,
        case when v_is_ok = true and (v_idx % 5 = 0) then 'guess'::public.answer_confidence else 'sure'::public.answer_confidence end,
        (v_idx % 4 = 0),
        18000 + (v_idx * 1700),
        case when v_pick is not null then now() - make_interval(days => v_rec.days_ago) else null end
      );

      if v_pick is not null then
        perform private.apply_answer_to_progress(
          v_rec.uid, v_rec.eid, v_mcq.subject_id, v_mcq.id,
          v_is_ok, 'sure'::public.answer_confidence, true, 24000,
          now() - make_interval(days => v_rec.days_ago)
        );
      end if;
    end loop;

    v_raw   := round(v_corr * 1.00, 2);
    v_ded   := case when v_rec.pen > 0 then round(v_wrong * v_rec.pen, 2) else 0.00 end;
    v_final := round(v_raw - v_ded, 2);
    v_pct   := round(100.0 * v_final / greatest(1.00, cardinality(v_m_ids)), 2);

    insert into public.quiz_attempts (
      session_id, user_id, exam_id, mode, title,
      total_questions, attempted, correct, wrong, skipped,
      marks_per_correct, negative_marking, penalty_per_wrong,
      raw_score, negative_deduction, final_score, max_score, percentage,
      duration_seconds, was_auto_submitted, newly_mastered, added_to_wrong, created_at
    )
    values (
      v_sid, v_rec.uid, v_rec.eid, v_rec.mode, v_rec.title,
      cardinality(v_m_ids), (v_corr + v_wrong), v_corr, v_wrong, v_skip,
      1.00, (v_rec.pen > 0), v_rec.pen,
      v_raw, v_ded, v_final, cardinality(v_m_ids), v_pct,
      740 + (v_rec.days_ago * 19), false, greatest(1, v_corr / 3), v_wrong,
      now() - make_interval(days => v_rec.days_ago)
    )
    on conflict (session_id) do nothing;
  end loop;

  -- 5. Give candidate@tayyari.pk Bookmarks, Personal Notes, and Due Review timestamps
  if v_cand is not null then
    update public.user_mcq_progress
       set bookmarked = true,
           user_note  = 'Key PPSC past-paper date — revise before test day.'
     where user_id = v_cand
       and exam_id = 1
       and mcq_id in (select id from public.mcqs where exam_id = 1 order by id asc limit 3);

    update public.user_mcq_progress
       set next_review_at = now() - interval '6 hours'
     where user_id = v_cand
       and exam_id = 1
       and state in ('wrong', 'recovering');
  end if;

  -- 6. Seed 35-day Kashi Tile Activity Heatmap for candidate@tayyari.pk & Ayesha & Bilal
  for v_day_off in 0..40 loop
    if v_cand is not null and (v_day_off <= 6 or v_day_off % 2 = 0) then
      v_ans_cnt := case when v_day_off % 3 = 0 then 34 when v_day_off % 2 = 0 then 22 else 14 end;
      insert into public.user_daily_activity (user_id, exam_id, day, answers_count, correct_count, prepare_answers, mocks_completed, study_seconds)
      values (v_cand, 1, v_today - v_day_off, v_ans_cnt, round(v_ans_cnt * 0.76)::integer, v_ans_cnt, case when v_day_off in (2, 6, 12) then 1 else 0 end, v_ans_cnt * 38)
      on conflict (user_id, exam_id, day) do update
        set answers_count = greatest(public.user_daily_activity.answers_count, excluded.answers_count),
            correct_count = greatest(public.user_daily_activity.correct_count, excluded.correct_count),
            study_seconds = greatest(public.user_daily_activity.study_seconds, excluded.study_seconds);
    end if;

    if v_ayesha is not null and (v_day_off <= 13 or v_day_off % 2 = 1) then
      v_ans_cnt := case when v_day_off % 2 = 0 then 38 else 26 end;
      insert into public.user_daily_activity (user_id, exam_id, day, answers_count, correct_count, prepare_answers, mocks_completed, study_seconds)
      values (v_ayesha, 1, v_today - v_day_off, v_ans_cnt, round(v_ans_cnt * 0.84)::integer, v_ans_cnt, case when v_day_off in (1, 7, 14) then 1 else 0 end, v_ans_cnt * 32)
      on conflict (user_id, exam_id, day) do nothing;
    end if;

    if v_bilal is not null and v_day_off <= 14 then
      v_ans_cnt := 24;
      insert into public.user_daily_activity (user_id, exam_id, day, answers_count, correct_count, prepare_answers, mocks_completed, study_seconds)
      values (v_bilal, 1, v_today - v_day_off, v_ans_cnt, 16, v_ans_cnt, case when v_day_off = 9 then 1 else 0 end, 840)
      on conflict (user_id, exam_id, day) do nothing;
    end if;
  end loop;

  -- Keep today's prepare_answers for candidate@tayyari.pk low (8) so user still has 22 free Prepare MCQs left today!
  if v_cand is not null then
    update public.user_daily_activity
       set prepare_answers = 8
     where user_id = v_cand and exam_id = 1 and day = v_today;
  end if;

  -- 7. Seed 4 Realistic Open MCQ Reports for /admin/mcqs/reports
  if not exists (select 1 from public.mcq_reports where status = 'open') then
    select array_agg(id order by id asc) into v_m_ids from public.mcqs where exam_id = 1;
    if v_m_ids is not null and cardinality(v_m_ids) >= 5 then
      insert into public.mcq_reports (mcq_id, exam_id, reporter_id, reason, details, is_auto_flagged, status, created_at)
      values
        (v_m_ids[2], 1, coalesce(v_ayesha, v_cand), 'wrong_answer', 'Please double-check PPSC 2023 official answer key — option wording looks close.', false, 'open', now() - interval '14 hours'),
        (v_m_ids[4], 1, coalesce(v_bilal, v_cand), 'no_explanation', 'Could you add a short mnemonic or year reference in Extra Info?', false, 'open', now() - interval '9 hours'),
        (v_m_ids[5], 1, coalesce(v_usman, v_cand), 'typo', 'Minor capitalization typo in option C.', false, 'open', now() - interval '5 hours'),
        (v_m_ids[3], 1, coalesce(v_admin, v_cand), 'wrong_answer', 'Auto-flagged by psychometrics check: high distractor selection rate on Option A.', true, 'open', now() - interval '2 hours');
    end if;
  end if;

  -- 8. Recompute exact rollups (`user_exam_stats` & `user_subject_stats`) for every enrolled pair
  for v_rec in select user_id, exam_id from public.user_exam_enrollments loop
    perform private.recompute_user_exam_stats(v_rec.user_id, v_rec.exam_id);
  end loop;
end $$;

-- 9. Refresh Materialized Views so Item Psychometrics & Job Daily are live immediately
refresh materialized view private.mv_job_daily;
refresh materialized view private.mv_item_psychometrics;
