-- ============================================================================
-- 0016_enrich_user_activity_events.sql
-- Purpose: Automatically record bookmark, study-note, data-export, and job-reset
--          actions in `private.user_activity_log`, and expose `login_stats` +
--          `recent_user_activity` inside `public.admin_get_user_360`.
-- ============================================================================

begin;

create or replace function public.toggle_mcq_bookmark(
  p_mcq_id     bigint,
  p_bookmarked boolean default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_mcq   record;
  v_final boolean;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select m.id, m.exam_id, m.subject_id into v_mcq from public.mcqs m where m.id = p_mcq_id;
  if not found or not private.has_job_access(v_mcq.exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  insert into public.user_mcq_progress (user_id, mcq_id, exam_id, subject_id, bookmarked)
  values (v_uid, p_mcq_id, v_mcq.exam_id, v_mcq.subject_id, coalesce(p_bookmarked, true))
  on conflict (user_id, mcq_id) do update
    set bookmarked = coalesce(p_bookmarked, not public.user_mcq_progress.bookmarked),
        updated_at = pg_catalog.now()
  returning bookmarked into v_final;

  update public.user_exam_stats
     set bookmarked_count = (
           select count(*)::integer from public.user_mcq_progress ump
            where ump.user_id = v_uid and ump.exam_id = v_mcq.exam_id and ump.bookmarked = true
         ),
         updated_at = pg_catalog.now()
   where user_id = v_uid and exam_id = v_mcq.exam_id;

  if v_final then
    perform private.record_user_event(
      v_uid, 'bookmark', v_mcq.exam_id, '',
      pg_catalog.jsonb_build_object('mcq_id', p_mcq_id)
    );
  end if;

  return v_final;
end;
$$;

create or replace function public.save_mcq_note(
  p_mcq_id bigint,
  p_note   text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_mcq  record;
  v_trim text := pg_catalog.substr(coalesce(p_note, ''), 1, 2000);
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select m.id, m.exam_id, m.subject_id into v_mcq from public.mcqs m where m.id = p_mcq_id;
  if not found or not private.has_job_access(v_mcq.exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  insert into public.user_mcq_progress (user_id, mcq_id, exam_id, subject_id, user_note)
  values (v_uid, p_mcq_id, v_mcq.exam_id, v_mcq.subject_id, v_trim)
  on conflict (user_id, mcq_id) do update
    set user_note  = v_trim,
        updated_at = pg_catalog.now();

  if pg_catalog.btrim(v_trim) <> '' then
    perform private.record_user_event(
      v_uid, 'save_note', v_mcq.exam_id, '',
      pg_catalog.jsonb_build_object('mcq_id', p_mcq_id)
    );
  end if;
end;
$$;

create or replace function public.reset_my_job_progress(
  p_exam_id      integer,
  p_confirm_slug text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_slug text;
begin
  if v_uid is null or not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  select x.slug into v_slug from public.exams x where x.id = p_exam_id;
  if v_slug is distinct from pg_catalog.btrim(coalesce(p_confirm_slug, '')) then
    raise exception 'confirmation_slug_mismatch' using errcode = '22023';
  end if;

  delete from public.quiz_sessions       where user_id = v_uid and exam_id = p_exam_id;
  delete from public.quiz_attempts       where user_id = v_uid and exam_id = p_exam_id;
  delete from public.user_mcq_progress   where user_id = v_uid and exam_id = p_exam_id;
  delete from public.user_daily_activity where user_id = v_uid and exam_id = p_exam_id;

  perform private.recompute_user_exam_stats(v_uid, p_exam_id);
  perform private.record_user_event(
    v_uid, 'job_reset', p_exam_id, '/profile',
    pg_catalog.jsonb_build_object('slug', v_slug)
  );
end;
$$;

create or replace function public.export_my_data()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  perform private.check_rate_limit(v_uid::text, 'export_data', 3600, 3);
  perform private.record_user_event(v_uid, 'data_export', null, '/profile', '{}'::jsonb);

  return pg_catalog.jsonb_build_object(
    'exported_at', pg_catalog.now(),
    'profile',     (select pg_catalog.to_jsonb(p) from public.profiles p where p.id = v_uid),
    'enrollments', coalesce((select pg_catalog.jsonb_agg(e) from public.user_exam_enrollments e where e.user_id = v_uid), '[]'::jsonb),
    'stats',       coalesce((select pg_catalog.jsonb_agg(s) from public.user_exam_stats s where s.user_id = v_uid), '[]'::jsonb),
    'attempts',    coalesce((select pg_catalog.jsonb_agg(a) from public.quiz_attempts a where a.user_id = v_uid), '[]'::jsonb),
    'notes',       coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('mcq_id', ump.mcq_id, 'exam_id', ump.exam_id, 'bookmarked', ump.bookmarked, 'note', ump.user_note))
        from public.user_mcq_progress ump
       where ump.user_id = v_uid and (ump.bookmarked = true or ump.user_note <> '')
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.admin_get_user_360(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_super boolean := private.is_superadmin();
  v_prof     record;
begin
  if not private.is_support_or_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_prof from public.profiles p where p.id = p_user_id;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;

  perform private.log_admin_action('view_user_360', p_user_id);

  return pg_catalog.jsonb_build_object(
    'profile', pg_catalog.jsonb_build_object(
      'id',                    v_prof.id,
      'username',              v_prof.username,
      'full_name',             v_prof.full_name,
      'email',                 case when v_is_super then v_prof.email else private.mask_email(v_prof.email) end,
      'phone',                 case when v_is_super then v_prof.phone else private.mask_phone(v_prof.phone) end,
      'city',                  v_prof.city,
      'role',                  v_prof.role,
      'status',                v_prof.status,
      'timezone',              v_prof.timezone,
      'preferred_theme',       v_prof.preferred_theme,
      'active_exam_id',        v_prof.active_exam_id,
      'streak_days',           v_prof.streak_days,
      'longest_streak_days',   v_prof.longest_streak_days,
      'last_active_date',      v_prof.last_active_date,
      'deletion_requested_at', v_prof.deletion_requested_at,
      'created_at',            v_prof.created_at
    ),
    'login_stats', pg_catalog.jsonb_build_object(
      'logins_7d',     coalesce((select count(*)::integer from private.user_activity_log ual where ual.user_id = p_user_id and ual.event_type = 'login' and ual.created_at >= pg_catalog.now() - interval '7 days'), 0),
      'logins_30d',    coalesce((select count(*)::integer from private.user_activity_log ual where ual.user_id = p_user_id and ual.event_type = 'login' and ual.created_at >= pg_catalog.now() - interval '30 days'), 0),
      'total_events',  coalesce((select count(*)::integer from private.user_activity_log ual where ual.user_id = p_user_id), 0),
      'last_login_at', (select max(ual.created_at) from private.user_activity_log ual where ual.user_id = p_user_id and ual.event_type = 'login')
    ),
    'recent_user_activity', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id',         ual.id,
          'event_type', ual.event_type,
          'exam_id',    ual.exam_id,
          'path',       ual.path,
          'metadata',   ual.metadata,
          'created_at', ual.created_at
        )
        order by ual.created_at desc
      )
      from (
        select * from private.user_activity_log
         where user_id = p_user_id
         order by created_at desc
         limit 30
      ) ual
    ), '[]'::jsonb),
    'enrollments', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'exam_id',          x.id,
          'slug',             x.slug,
          'title',            x.title,
          'short_title',      x.short_title,
          'roll_number',      x.roll_prefix || '-' || pg_catalog.lpad(e.roll_seq::text, 5, '0'),
          'status',           e.status,
          'target_score',     e.target_score,
          'test_date',        coalesce(e.test_date, x.official_test_date),
          'enrolled_at',      e.enrolled_at,
          'last_active_at',   e.last_active_at,
          'readiness_score',  coalesce(ues.readiness_score, 0),
          'seen_count',       coalesce(ues.seen_count, 0),
          'wrong_pool_count', coalesce(ues.wrong_pool_count, 0),
          'mastered_count',   coalesce(ues.mastered_count, 0),
          'answers_total',    coalesce(ues.answers_total, 0),
          'mocks_full',       coalesce(ues.mocks_full_completed, 0),
          'last_mock_pct',    ues.last_mock_pct
        )
        order by (e.status = 'active') desc, e.last_active_at desc
      )
      from public.user_exam_enrollments e
      join public.exams x on x.id = e.exam_id
      left join public.user_exam_stats ues on ues.user_id = e.user_id and ues.exam_id = e.exam_id
      where e.user_id = p_user_id
    ), '[]'::jsonb),
    'entitlements', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(ent) order by ent.created_at desc)
        from public.entitlements ent
       where ent.user_id = p_user_id
    ), '[]'::jsonb),
    'reports_filed', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'report_id',  mr.id,
          'mcq_id',     mr.mcq_id,
          'exam_id',    mr.exam_id,
          'reason',     mr.reason,
          'details',    mr.details,
          'status',     mr.status,
          'created_at', mr.created_at
        )
        order by mr.created_at desc
      )
      from (
        select * from public.mcq_reports where reporter_id = p_user_id order by created_at desc limit 25
      ) mr
    ), '[]'::jsonb),
    'recent_audit_trail', case
      when v_is_super then coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id',         al.id,
            'actor_id',   al.actor_id,
            'actor_name', ap.username,
            'action',     al.action,
            'exam_id',    al.exam_id,
            'reason',     al.reason,
            'created_at', al.created_at
          )
          order by al.created_at desc
        )
        from (
          select * from private.admin_audit_log where target_user_id = p_user_id order by created_at desc limit 30
        ) al
        left join public.profiles ap on ap.id = al.actor_id
      ), '[]'::jsonb)
      else '[]'::jsonb
    end
  );
end;
$$;

commit;
