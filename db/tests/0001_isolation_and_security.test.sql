-- ============================================================================
-- db/tests/0001_isolation_and_security.test.sql
-- Purpose: 15-Case pgTAP Verification Suite (`SUPABASE_ISOLATION_SUPERADMIN_SPEC.md` §8)
--          Run via: `supabase test db` (auto-rolls back at the end of transaction).
-- ============================================================================

begin;

create extension if not exists pgtap;
select plan(15);

-- ============================================================================
-- Fixture Setup (runs as superuser inside test transaction, rolled back at end)
-- ============================================================================
do $$
declare
  v_user_a     uuid := '11111111-1111-4111-8111-111111111111';
  v_user_b     uuid := '22222222-2222-4222-8222-222222222222';
  v_moderator  uuid := '33333333-3333-4333-8333-333333333333';
  v_superadmin uuid := '44444444-4444-4444-8444-444444444444';
  v_agency_id  integer;
  v_job1_id    integer;
  v_job2_id    integer;
  v_subj1_id   integer;
  v_subj2_id   integer;
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values
    (v_user_a,     'ahmed@example.com',     '{"full_name":"Ahmed Candidate"}'::jsonb),
    (v_user_b,     'sana@example.com',      '{"full_name":"Sana Candidate"}'::jsonb),
    (v_moderator,  'mod@example.com',       '{"full_name":"Content Mod"}'::jsonb),
    (v_superadmin, 'founder@example.com',   '{"full_name":"Founder Admin"}'::jsonb);

  update public.profiles set role = 'moderator'  where id = v_moderator;
  update public.profiles set role = 'superadmin' where id = v_superadmin;

  insert into public.agencies (slug, name, short_name, theme_accent)
  values ('test-ag', 'Test Agency', 'TAG', 'lapis')
  returning id into v_agency_id;

  insert into public.exams (agency_id, slug, roll_prefix, title, short_title, mock_total_questions, mock_duration_minutes, negative_marking_penalty)
  values (v_agency_id, 'test-job-1', 'TJ1', 'Test Job One', 'Job 1', 10, 15, 0.25)
  returning id into v_job1_id;

  insert into public.exams (agency_id, slug, roll_prefix, title, short_title, mock_total_questions, mock_duration_minutes, negative_marking_penalty)
  values (v_agency_id, 'test-job-2', 'TJ2', 'Test Job Two', 'Job 2', 10, 15, 0.00)
  returning id into v_job2_id;

  insert into public.subjects (exam_id, name, slug, weight_pct, mock_allocation)
  values (v_job1_id, 'Job 1 Subject', 'j1-subj', 100, 10)
  returning id into v_subj1_id;

  insert into public.subjects (exam_id, name, slug, weight_pct, mock_allocation)
  values (v_job2_id, 'Job 2 Subject', 'j2-subj', 100, 10)
  returning id into v_subj2_id;

  insert into public.mcqs (
    exam_id, subject_id, subject_seq, content_hash,
    question, option_a, option_b, option_c, option_d,
    correct_option, correct_answer, explanation_why_md
  )
  values
    (v_job1_id, v_subj1_id, 1, 'hash_job1_mcq_0001',
     'First Governor-General of Pakistan?', 'Liaquat Ali Khan', 'Khawaja Nazimuddin', 'Quaid-e-Azam', 'Iskander Mirza',
     'C', 'Quaid-e-Azam', 'Sworn in on 15 Aug 1947.'),
    (v_job2_id, v_subj2_id, 1, 'hash_job2_mcq_0001',
     'Default HTTPS port?', '80', '443', '22', '8080',
     'B', '443', 'TLS encrypted HTTP uses TCP port 443.');

  -- Grant paid entitlement to User A so User A can enroll in BOTH Job 1 and Job 2 for Test #15
  insert into public.entitlements (user_id, plan, status, valid_from, valid_until, provider)
  values (v_user_a, 'all_access', 'active', now() - interval '1 hour', now() + interval '30 days', 'manual');

  insert into public.user_exam_enrollments (user_id, exam_id) values
    (v_user_a, v_job1_id),
    (v_user_a, v_job2_id),
    (v_user_b, v_job1_id);
end
$$;

-- ============================================================================
-- Test 4: Service-role / DB-level FK blocks inserting a Job 2 MCQ into a Job 1 session
-- ============================================================================
do $$
declare
  v_j1 integer := (select id from public.exams where slug = 'test-job-1');
  v_j2 integer := (select id from public.exams where slug = 'test-job-2');
  v_s1 uuid    := gen_random_uuid();
begin
  insert into public.quiz_sessions (id, user_id, exam_id, mode, title, total_questions)
  values (v_s1, '11111111-1111-4111-8111-111111111111', v_j1, 'prepare', 'Test J1', 1);

  perform set_config('test.j1_session', v_s1::text, true);
end
$$;

select throws_ok(
  format(
    $$insert into public.session_items (session_id, user_id, exam_id, seq_no, mcq_id, subject_id, option_layout)
      select %L::uuid, '11111111-1111-4111-8111-111111111111',
             (select id from public.exams where slug = 'test-job-1'),
             1, m.id, m.subject_id, array['A','B','C','D']::char(1)[]
        from public.mcqs m
       where m.exam_id = (select id from public.exams where slug = 'test-job-2')
       limit 1$$,
    current_setting('test.j1_session')
  ),
  '23503',
  null,
  'Test 4: Composite FK physically blocks inserting a Job 2 MCQ into a Job 1 session'
);

-- ============================================================================
-- Test 5: Composite FK blocks `user_mcq_progress` with mismatched `exam_id`
-- ============================================================================
select throws_ok(
  $$insert into public.user_mcq_progress (user_id, mcq_id, exam_id, subject_id)
    select '11111111-1111-4111-8111-111111111111', m.id,
           (select id from public.exams where slug = 'test-job-1'),
           m.subject_id
      from public.mcqs m
     where m.exam_id = (select id from public.exams where slug = 'test-job-2')
     limit 1$$,
  '23503',
  null,
  'Test 5: Composite FK blocks user_mcq_progress with mismatched exam_id'
);

-- ============================================================================
-- Switch to `anon` role for Test 7
-- ============================================================================
set local role anon;
select set_config('request.jwt.claims', '{}', true);

select throws_ok(
  $$select * from public.user_mcq_progress$$,
  '42501',
  null,
  'Test 7: anon role is completely denied SELECT on user_mcq_progress'
);

-- ============================================================================
-- Switch to User B (`authenticated`) to create a private session, then switch to User A
-- ============================================================================
reset role;
set local role authenticated;
select set_config(
  'request.jwt.claims',
  '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated","aal":"aal1"}',
  true
);

do $$
declare
  v_res jsonb;
begin
  v_res := public.create_prepare_session(
    (select id from public.exams where slug = 'test-job-1'),
    '{"pool":"unseen","count":1}'::jsonb
  );
  perform set_config('test.user_b_session', v_res ->> 'session_id', true);
end
$$;

-- Switch to User A (`authenticated`)
select set_config(
  'request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","aal":"aal1"}',
  true
);

-- Test 1: User A `select * from user_exam_stats` sees ONLY User A's rows (0 rows from User B)
select is(
  (select count(*)::integer from public.user_exam_stats where user_id <> '11111111-1111-4111-8111-111111111111'),
  0,
  'Test 1: RLS ensures User A only sees User A rows in user_exam_stats'
);

-- Test 3: User A calling `check_prepare_answer` on User B's session is rejected (`42501`)
select throws_ok(
  format(
    $$select public.check_prepare_answer(%L::uuid, 1, 'C', 1500, 'sure')$$,
    current_setting('test.user_b_session')
  ),
  '42501',
  null,
  'Test 3: User A cannot answer questions in User B session'
);

-- Test 6: `authenticated` direct `select * from public.mcqs` is denied
select throws_ok(
  $$select * from public.mcqs$$,
  '42501',
  null,
  'Test 6: Direct client SELECT on public.mcqs answer key table is denied'
);

-- Test 8: User cannot update own `profiles.role = 'superadmin'` (column-level grant)
select throws_ok(
  $$update public.profiles set role = 'superadmin' where id = '11111111-1111-4111-8111-111111111111'$$,
  '42501',
  null,
  'Test 8: Candidate cannot self-escalate profiles.role'
);

-- Test 12: `get_session_review` on an unsubmitted Mock raises `42501`
do $$
declare
  v_mock jsonb;
begin
  v_mock := public.create_mock_session(
    (select id from public.exams where slug = 'test-job-1'),
    'full'
  );
  perform set_config('test.user_a_mock', v_mock ->> 'session_id', true);
end
$$;

select throws_ok(
  format($$select public.get_session_review(%L::uuid, 'all')$$, current_setting('test.user_a_mock')),
  '42501',
  null,
  'Test 12: get_session_review blocks answer reveal while Mock is unsubmitted'
);

-- Test 15: Answering in Job 1 leaves Job 2 stats completely untouched (`0` answers)
do $$
declare
  v_prep jsonb;
begin
  v_prep := public.create_prepare_session(
    (select id from public.exams where slug = 'test-job-1'),
    '{"pool":"unseen","count":1}'::jsonb
  );
  perform public.check_prepare_answer((v_prep ->> 'session_id')::uuid, 1, 'C', 2200, 'sure');
end
$$;

select is(
  (select answers_total from public.user_exam_stats
    where user_id = '11111111-1111-4111-8111-111111111111'
      and exam_id = (select id from public.exams where slug = 'test-job-2')),
  0,
  'Test 15: Answering in Job 1 leaves Job 2 stats strictly at 0'
);

-- ============================================================================
-- Switch to User B (only enrolled in Job 1) for Tests 2 & 13
-- ============================================================================
select set_config(
  'request.jwt.claims',
  '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated","aal":"aal1"}',
  true
);

-- Test 2: User B calling `get_job_progress` on Job 2 (not enrolled) fails with `42501`
select throws_ok(
  $$select public.get_job_progress((select id from public.exams where slug = 'test-job-2'))$$,
  '42501',
  null,
  'Test 2: Calling get_job_progress on an unenrolled job raises 42501'
);

-- Test 13: Setting `active_exam_id` to an unenrolled job raises `23514`
select throws_ok(
  $$update public.profiles
       set active_exam_id = (select id from public.exams where slug = 'test-job-2')
     where id = '22222222-2222-4222-8222-222222222222'$$,
  '23514',
  null,
  'Test 13: Setting active_exam_id to an unenrolled job is rejected by trigger'
);

-- ============================================================================
-- Switch to `moderator` for Test 9
-- ============================================================================
select set_config(
  'request.jwt.claims',
  '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated","aal":"aal2"}',
  true
);

select throws_ok(
  $$select public.admin_get_user_job_progress(
      '11111111-1111-4111-8111-111111111111',
      (select id from public.exams where slug = 'test-job-1')
    )$$,
  '42501',
  null,
  'Test 9: Content moderator is forbidden from viewing user progress'
);

-- ============================================================================
-- Switch to `superadmin` WITHOUT MFA (`aal1`) for Test 10
-- ============================================================================
select set_config(
  'request.jwt.claims',
  '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated","aal":"aal1"}',
  true
);

select throws_ok(
  $$select public.admin_get_user_job_progress(
      '11111111-1111-4111-8111-111111111111',
      (select id from public.exams where slug = 'test-job-1')
    )$$,
  '42501',
  null,
  'Test 10: Superadmin at aal1 (without TOTP MFA) is denied access to admin RPCs'
);

-- ============================================================================
-- Switch to `superadmin` WITH MFA (`aal2`) for Test 11
-- ============================================================================
select set_config(
  'request.jwt.claims',
  '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated","aal":"aal2"}',
  true
);

do $$
declare
  v_prog jsonb;
begin
  v_prog := public.admin_get_user_job_progress(
    '11111111-1111-4111-8111-111111111111',
    (select id from public.exams where slug = 'test-job-1')
  );
  if (v_prog -> 'accuracy' ->> 'answers_total')::integer <> 1 then
    raise exception 'unexpected answers_total in superadmin User-360 view';
  end if;
end
$$;

reset role;

select is(
  (select count(*)::integer from private.admin_audit_log
    where actor_id       = '44444444-4444-4444-8444-444444444444'
      and target_user_id = '11111111-1111-4111-8111-111111111111'
      and action         = 'view_user_job_progress'),
  1,
  'Test 11: Superadmin with MFA (aal2) receives User-360 progress AND writes an immutable audit log entry'
);

-- ============================================================================
-- Test 14: Hard-deleting an MCQ that has history is blocked (`ON DELETE RESTRICT`)
-- ============================================================================
select throws_ok(
  $$delete from public.mcqs
     where exam_id = (select id from public.exams where slug = 'test-job-1')$$,
  '23503',
  null,
  'Test 14: ON DELETE RESTRICT prevents deleting MCQs with candidate history (must archive instead)'
);

select * from finish();
rollback;
