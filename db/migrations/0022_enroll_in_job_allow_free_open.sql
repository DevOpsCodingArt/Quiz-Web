-- ============================================================================
-- 0022_enroll_in_job_allow_free_open.sql
-- Purpose: Allow candidates to enroll in Free Open Access jobs (access_price_pkr = 0)
--          regardless of free_plan_job_limit on paid-tier trial tracks.
-- ============================================================================

begin;

create or replace function public.enroll_in_job(
  p_exam_id      integer,
  p_test_date    date default null,
  p_target_score integer default 80
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_exam       record;
  v_enroll     record;
  v_active_cnt integer;
begin
  if v_uid is null or not private.is_active_account() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select x.id, x.slug, x.title, x.short_title, x.roll_prefix, x.is_published,
         coalesce(x.access_price_pkr, 0) as access_price_pkr
    into v_exam
    from public.exams x
   where x.id = p_exam_id
     and x.is_published = true;

  if not found then
    raise exception 'job_not_found_or_unpublished' using errcode = 'P0002';
  end if;

  -- Free Open Access jobs (access_price_pkr = 0) never trigger the 1-active-job cap.
  if v_exam.access_price_pkr > 0 then
    select count(*)::integer
      into v_active_cnt
      from public.user_exam_enrollments e
      join public.exams ex on ex.id = e.exam_id
     where e.user_id = v_uid
       and e.status  = 'active'
       and e.exam_id <> p_exam_id
       and coalesce(ex.access_price_pkr, 0) > 0;

    if v_active_cnt >= 1 and not exists (
      select 1 from public.entitlements ent
       where ent.user_id = v_uid
         and ent.status  = 'active'
         and pg_catalog.now() between ent.valid_from and ent.valid_until
    ) then
      raise exception 'free_plan_job_limit: archive your current job or upgrade to enroll in multiple active jobs'
        using errcode = 'P0001';
    end if;
  end if;

  insert into public.user_exam_enrollments (user_id, exam_id, test_date, target_score, status, last_active_at)
  values (
    v_uid,
    p_exam_id,
    p_test_date,
    least(100, greatest(33, coalesce(p_target_score, 80))),
    'active',
    pg_catalog.now()
  )
  on conflict (user_id, exam_id) do update
    set status         = 'active',
        test_date      = coalesce(excluded.test_date, public.user_exam_enrollments.test_date),
        target_score   = coalesce(excluded.target_score, public.user_exam_enrollments.target_score),
        last_active_at = pg_catalog.now(),
        updated_at     = pg_catalog.now()
  returning * into v_enroll;

  update public.profiles
     set active_exam_id = p_exam_id
   where id = v_uid;

  return pg_catalog.jsonb_build_object(
    'exam_id',      v_exam.id,
    'slug',         v_exam.slug,
    'title',        v_exam.title,
    'roll_number',  v_exam.roll_prefix || '-' || pg_catalog.lpad(v_enroll.roll_seq::text, 5, '0'),
    'status',       v_enroll.status,
    'target_score', v_enroll.target_score,
    'test_date',    v_enroll.test_date
  );
end;
$$;

commit;
