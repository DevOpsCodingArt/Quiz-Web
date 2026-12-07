-- ============================================================================
-- 0017_user_activity_ip.sql
-- Purpose: Store client IP address (`ip_address`) automatically on every
--          `private.user_activity_log` event from PostgREST `request.headers`
--          (`cf-connecting-ip` / `x-forwarded-for` / `x-real-ip`) with zero
--          extra API routes or client code.
-- ============================================================================

begin;

alter table private.user_activity_log
  add column if not exists ip_address text not null default '';

create or replace function private.request_client_ip()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_raw text;
  v_hdr jsonb;
  v_ip  text;
begin
  v_raw := nullif(pg_catalog.current_setting('request.headers', true), '');
  if v_raw is null then
    return '';
  end if;

  v_hdr := v_raw::jsonb;
  v_ip := coalesce(
    nullif(pg_catalog.btrim(v_hdr ->> 'cf-connecting-ip'), ''),
    nullif(pg_catalog.btrim(pg_catalog.split_part(coalesce(v_hdr ->> 'x-forwarded-for', ''), ',', 1)), ''),
    nullif(pg_catalog.btrim(v_hdr ->> 'x-real-ip'), ''),
    ''
  );
  return pg_catalog.substr(coalesce(v_ip, ''), 1, 64);
exception
  when others then
    return '';
end;
$$;

create or replace function private.record_user_event(
  p_user_id    uuid,
  p_event_type text,
  p_exam_id    integer default null,
  p_path       text default '',
  p_metadata   jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ip text;
begin
  if p_user_id is null then
    return;
  end if;

  v_ip := coalesce(
    nullif(pg_catalog.btrim(coalesce(p_metadata ->> 'ip', '')), ''),
    private.request_client_ip(),
    ''
  );

  insert into private.user_activity_log (user_id, exam_id, event_type, path, ip_address, metadata)
  values (
    p_user_id,
    p_exam_id,
    p_event_type,
    pg_catalog.substr(coalesce(p_path, ''), 1, 240),
    pg_catalog.substr(v_ip, 1, 64),
    coalesce(p_metadata, '{}'::jsonb) - 'ip'
  );
end;
$$;

create or replace function public.admin_list_user_activity(
  p_user_id    uuid default null,
  p_event_type text default null,
  p_query      text default '',
  p_limit      integer default 50,
  p_offset     integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lim   integer := least(200, greatest(1, coalesce(p_limit, 50)));
  v_off   integer := greatest(0, coalesce(p_offset, 0));
  v_q     text := pg_catalog.btrim(coalesce(p_query, ''));
  v_total integer := 0;
  v_rows  jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with ev as (
    select
      ual.id,
      ual.user_id,
      p.username,
      p.full_name,
      p.email,
      p.city,
      p.role,
      ual.exam_id,
      x.short_title as job_short_title,
      ual.event_type,
      ual.path,
      ual.ip_address,
      ual.metadata,
      ual.created_at,
      count(*) over ()::integer as full_count
    from private.user_activity_log ual
    join public.profiles p on p.id = ual.user_id
    left join public.exams x on x.id = ual.exam_id
    where (p_user_id is null or ual.user_id = p_user_id)
      and (p_event_type is null or p_event_type = '' or ual.event_type = p_event_type)
      and (
        v_q = ''
        or p.username ilike ('%' || v_q || '%')
        or p.full_name ilike ('%' || v_q || '%')
        or p.email ilike ('%' || v_q || '%')
        or ual.event_type ilike ('%' || v_q || '%')
        or ual.ip_address ilike ('%' || v_q || '%')
      )
    order by ual.created_at desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(ev.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(ev) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from ev;

  return pg_catalog.jsonb_build_object(
    'total',  v_total,
    'events', v_rows
  );
end;
$$;

create or replace function public.admin_get_user_engagement_summary(
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lim  integer := least(200, greatest(1, coalesce(p_limit, 50)));
  v_rows jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with base as (
    select
      p.id as user_id,
      p.username,
      p.full_name,
      p.email,
      p.city,
      p.status,
      p.streak_days,
      p.last_active_date,
      coalesce((
        select count(*)::integer from private.user_activity_log ual
         where ual.user_id = p.id and ual.event_type = 'login'
           and ual.created_at >= pg_catalog.now() - interval '7 days'
      ), 0) as logins_7d,
      coalesce((
        select count(*)::integer from private.user_activity_log ual
         where ual.user_id = p.id and ual.event_type = 'login'
           and ual.created_at >= pg_catalog.now() - interval '30 days'
      ), 0) as logins_30d,
      (
        select max(ual.created_at) from private.user_activity_log ual
         where ual.user_id = p.id and ual.event_type = 'login'
      ) as last_login_at,
      coalesce((
        select ual.ip_address from private.user_activity_log ual
         where ual.user_id = p.id and ual.ip_address <> ''
         order by ual.created_at desc
         limit 1
      ), '') as last_ip,
      (
        select max(ual.created_at) from private.user_activity_log ual
         where ual.user_id = p.id
      ) as last_event_at,
      coalesce((
        select count(*)::integer from private.user_activity_log ual
         where ual.user_id = p.id
           and ual.created_at >= pg_catalog.now() - interval '30 days'
      ), 0) as events_30d,
      coalesce((
        select count(distinct uda.day)::integer from public.user_daily_activity uda
         where uda.user_id = p.id
           and uda.day >= (private.local_today('Asia/Karachi') - 29)
           and uda.answers_count > 0
      ), 0) as active_days_30d,
      coalesce((
        select sum(ues.answers_total)::integer from public.user_exam_stats ues
         where ues.user_id = p.id
      ), 0) as answers_total,
      coalesce((
        select sum(ues.mocks_full_completed + ues.mocks_mini_completed)::integer from public.user_exam_stats ues
         where ues.user_id = p.id
      ), 0) as mocks_completed,
      coalesce((
        select round(sum(ues.study_seconds) / 60.0)::integer from public.user_exam_stats ues
         where ues.user_id = p.id
      ), 0) as study_minutes,
      exists (
        select 1 from public.entitlements ent
         where ent.user_id = p.id
           and ent.status = 'active'
           and pg_catalog.now() between ent.valid_from and ent.valid_until
      ) as has_paid_plan
    from public.profiles p
    where p.role = 'candidate'
  ),
  scored as (
    select
      b.*,
      least(
        100,
        (
          least(25, b.logins_7d * 5) +
          least(30, b.active_days_30d * 2) +
          least(25, b.mocks_completed * 8) +
          least(20, (b.answers_total / 5))
        )
      )::integer as interest_score
    from base b
  )
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.to_jsonb(s) || pg_catalog.jsonb_build_object(
        'interest_band',
        case
          when s.interest_score >= 70 then 'Hot Lead'
          when s.interest_score >= 45 then 'Engaged'
          when s.interest_score >= 20 then 'Exploring'
          else 'Cold'
        end
      )
      order by s.interest_score desc, s.last_login_at desc nulls last
    ),
    '[]'::jsonb
  )
  into v_rows
  from (
    select * from scored
    order by interest_score desc, last_login_at desc nulls last
    limit v_lim
  ) s;

  return pg_catalog.jsonb_build_object('candidates', v_rows);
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
      'last_login_at', (select max(ual.created_at) from private.user_activity_log ual where ual.user_id = p_user_id and ual.event_type = 'login'),
      'last_ip',       coalesce((select ual.ip_address from private.user_activity_log ual where ual.user_id = p_user_id and ual.ip_address <> '' order by ual.created_at desc limit 1), '')
    ),
    'recent_user_activity', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id',         ual.id,
          'event_type', ual.event_type,
          'exam_id',    ual.exam_id,
          'path',       ual.path,
          'ip_address', ual.ip_address,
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
