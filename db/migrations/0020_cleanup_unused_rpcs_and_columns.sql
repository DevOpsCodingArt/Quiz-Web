-- ============================================================================
-- 0020_cleanup_unused_rpcs_and_columns.sql
-- Purpose: Remove unreferenced candidate/notification RPCs (`dismiss_notification`,
--          `update_my_notification_prefs`, `reset_my_job_progress`,
--          `export_my_data`, `request_account_deletion`) and drop unused profile
--          columns (`notification_prefs`, `deletion_requested_at`) safely.
-- ============================================================================

begin;

-- 1. Redefine broadcast matcher cleanly without `p_prefs`
create or replace function private.user_matches_broadcast(
  p_user_id     uuid,
  p_role        public.app_role,
  p_created_at  timestamptz,
  p_last_active date,
  p_notice      public.broadcast_notices
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := private.local_today('Asia/Karachi');
begin
  if not p_notice.is_active then
    return false;
  end if;

  if p_notice.starts_at > pg_catalog.now() then
    return false;
  end if;

  if p_notice.expires_at is not null and p_notice.expires_at <= pg_catalog.now() then
    return false;
  end if;

  if not p_notice.show_to_new_signups and p_notice.created_at < (p_created_at - interval '1 hour') then
    return false;
  end if;

  if p_notice.audience_type = 'all' then
    return true;
  elsif p_notice.audience_type = 'exam' then
    return exists (
      select 1
        from public.user_exam_enrollments e
       where e.user_id = p_user_id
         and e.exam_id = p_notice.exam_id
         and e.status = 'active'
    );
  elsif p_notice.audience_type = 'paid' then
    return exists (
      select 1
        from public.entitlements ent
       where ent.user_id = p_user_id
         and ent.status = 'active'
         and pg_catalog.now() between ent.valid_from and ent.valid_until
    );
  elsif p_notice.audience_type = 'free' then
    return p_role = 'candidate' and not exists (
      select 1
        from public.entitlements ent
       where ent.user_id = p_user_id
         and ent.status = 'active'
         and pg_catalog.now() between ent.valid_from and ent.valid_until
    );
  elsif p_notice.audience_type = 'inactive_7d' then
    return p_role = 'candidate' and (p_last_active is null or p_last_active < (v_today - 7));
  elsif p_notice.audience_type = 'role' then
    return p_role = p_notice.target_role;
  end if;

  return false;
end;
$$;

-- 2. Update `get_my_notifications` and `mark_all_notifications_read` without `notification_prefs`
create or replace function public.get_my_notifications(
  p_limit  integer default 20,
  p_offset integer default 0,
  p_filter text default 'all'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid         uuid := (select auth.uid());
  v_prof        record;
  v_lim         integer := least(50, greatest(1, coalesce(p_limit, 20)));
  v_off         integer := greatest(0, coalesce(p_offset, 0));
  v_filter      text := coalesce(nullif(pg_catalog.btrim(p_filter), ''), 'all');
  v_unread      integer := 0;
  v_total       integer := 0;
  v_pinned      jsonb := '[]'::jsonb;
  v_items       jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select p.id, p.role, p.status, p.created_at, p.last_active_date
    into v_prof
    from public.profiles p
   where p.id = v_uid;

  if not found or v_prof.status <> 'active' then
    return pg_catalog.jsonb_build_object(
      'unread_count',   0,
      'total',          0,
      'has_more',       false,
      'pinned_banners', '[]'::jsonb,
      'items',          '[]'::jsonb
    );
  end if;

  with unified as (
    select
      ('d:' || un.id::text) as uid,
      'direct'::text        as source,
      un.id                 as raw_id,
      un.exam_id,
      x.short_title         as exam_short_title,
      x.slug                as exam_slug,
      un.kind,
      un.priority,
      un.title,
      un.body,
      un.action_url,
      un.action_label,
      (coalesce(nc.is_pinned_banner, false) or un.priority = 'urgent') as is_pinned_banner,
      un.is_read,
      un.read_at,
      coalesce(un.visible_from, un.created_at) as created_at
    from public.user_notifications un
    left join public.exams x on x.id = un.exam_id
    left join private.notification_campaigns nc on nc.id = un.campaign_id
    where un.user_id = v_uid
      and un.is_dismissed = false
      and un.visible_from <= pg_catalog.now()
      and (un.expires_at is null or un.expires_at > pg_catalog.now())
      and (nc.id is null or nc.status = 'sent')

    union all

    select
      ('b:' || bn.id::text) as uid,
      'broadcast'::text     as source,
      bn.id                 as raw_id,
      bn.exam_id,
      x.short_title         as exam_short_title,
      x.slug                as exam_slug,
      bn.kind,
      bn.priority,
      bn.title,
      bn.body,
      bn.action_url,
      bn.action_label,
      bn.is_pinned_banner,
      coalesce(br.is_read, false) as is_read,
      br.read_at,
      bn.starts_at          as created_at
    from public.broadcast_notices bn
    left join public.broadcast_receipts br
      on br.broadcast_id = bn.id
     and br.user_id = v_uid
    left join public.exams x on x.id = bn.exam_id
    where coalesce(br.is_dismissed, false) = false
      and private.user_matches_broadcast(
            v_uid,
            v_prof.role,
            v_prof.created_at,
            v_prof.last_active_date,
            bn
          )
  ),
  filtered as (
    select u.*
      from unified u
     where (
       v_filter = 'all'
       or (v_filter = 'unread'   and u.is_read = false)
       or (v_filter = 'updates'  and u.kind in ('product_update', 'announcement', 'maintenance'))
       or (v_filter = 'exams'    and u.kind in ('exam_alert', 'key_regraded', 'report_resolved', 'due_review', 'entitlement'))
       or (v_filter = 'personal' and u.kind in ('personal', 'system'))
     )
  ),
  paged as (
    select
      f.*,
      count(*) over ()::integer as full_count
    from filtered f
    order by f.created_at desc, f.raw_id desc
    limit v_lim offset v_off
  )
  select
    coalesce((select count(*)::integer from unified u where u.is_read = false), 0),
    coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'uid',              u.uid,
          'source',           u.source,
          'raw_id',           u.raw_id,
          'exam_id',          u.exam_id,
          'exam_short_title', u.exam_short_title,
          'exam_slug',        u.exam_slug,
          'kind',             u.kind,
          'priority',         u.priority,
          'title',            u.title,
          'body',             u.body,
          'action_url',       u.action_url,
          'action_label',     u.action_label,
          'is_read',          u.is_read,
          'created_at',       u.created_at
        )
        order by
          (u.priority = 'urgent') desc,
          (u.priority = 'important') desc,
          u.created_at desc
      )
      from (
        select * from unified
         where is_pinned_banner = true
           and is_read = false
         order by (priority = 'urgent') desc, (priority = 'important') desc, created_at desc
         limit 3
      ) u
    ), '[]'::jsonb),
    coalesce(max(p.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(p) - 'full_count' order by p.created_at desc, p.raw_id desc), '[]'::jsonb)
  into v_unread, v_pinned, v_total, v_items
  from paged p;

  return pg_catalog.jsonb_build_object(
    'unread_count',   v_unread,
    'total',          v_total,
    'has_more',       (v_off + v_lim) < v_total,
    'pinned_banners', v_pinned,
    'items',          v_items
  );
end;
$$;

create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_prof record;
  v_now  timestamptz := pg_catalog.now();
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select p.id, p.role, p.created_at, p.last_active_date
    into v_prof
    from public.profiles p
   where p.id = v_uid;

  update public.user_notifications
     set is_read = true,
         read_at = coalesce(read_at, v_now)
   where user_id = v_uid
     and is_read = false;

  if v_prof.id is not null then
    insert into public.broadcast_receipts (broadcast_id, user_id, is_read, read_at)
    select bn.id, v_uid, true, v_now
      from public.broadcast_notices bn
     where private.user_matches_broadcast(
             v_uid,
             v_prof.role,
             v_prof.created_at,
             v_prof.last_active_date,
             bn
           )
    on conflict (broadcast_id, user_id) do update
      set is_read = true,
          read_at = coalesce(public.broadcast_receipts.read_at, v_now);
  end if;

  return 0;
end;
$$;

-- 3. Update `admin_get_user_360` without `deletion_requested_at`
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
      'id',                  v_prof.id,
      'username',            v_prof.username,
      'full_name',           v_prof.full_name,
      'email',               case when v_is_super then v_prof.email else private.mask_email(v_prof.email) end,
      'phone',               case when v_is_super then v_prof.phone else private.mask_phone(v_prof.phone) end,
      'city',                v_prof.city,
      'role',                v_prof.role,
      'status',              v_prof.status,
      'timezone',            v_prof.timezone,
      'preferred_theme',     v_prof.preferred_theme,
      'active_exam_id',      v_prof.active_exam_id,
      'streak_days',         v_prof.streak_days,
      'longest_streak_days', v_prof.longest_streak_days,
      'last_active_date',    v_prof.last_active_date,
      'created_at',          v_prof.created_at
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
    'recent_notifications', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id',           un.id,
          'campaign_id',  un.campaign_id,
          'kind',         un.kind,
          'priority',     un.priority,
          'title',        un.title,
          'body',         un.body,
          'action_url',   un.action_url,
          'is_read',      un.is_read,
          'is_dismissed', un.is_dismissed,
          'read_at',      un.read_at,
          'clicked_at',   un.clicked_at,
          'created_at',   un.created_at
        )
        order by un.created_at desc
      )
      from (
        select * from public.user_notifications
         where user_id = p_user_id
         order by created_at desc
         limit 15
      ) un
    ), '[]'::jsonb),
    'profile_change_requests', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id',                  pcr.id,
          'requested_full_name', pcr.requested_full_name,
          'requested_username',  pcr.requested_username,
          'requested_email',     case when v_is_super then pcr.requested_email else private.mask_email(pcr.requested_email) end,
          'requested_phone',     case when v_is_super then pcr.requested_phone else private.mask_phone(pcr.requested_phone) end,
          'requested_city',      pcr.requested_city,
          'reason',              pcr.reason,
          'status',              pcr.status,
          'admin_note',          pcr.admin_note,
          'reviewed_at',         pcr.reviewed_at,
          'created_at',          pcr.created_at
        )
        order by pcr.created_at desc
      )
      from (
        select * from public.profile_change_requests
         where user_id = p_user_id
         order by created_at desc
         limit 10
      ) pcr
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

-- 4. Drop obsolete 6-arg matcher & unused candidate/notification RPCs
drop function if exists private.user_matches_broadcast(uuid, public.app_role, jsonb, timestamptz, date, public.broadcast_notices);
drop function if exists public.dismiss_notification(text, bigint);
drop function if exists public.update_my_notification_prefs(jsonb);
drop function if exists public.reset_my_job_progress(integer, text);
drop function if exists public.export_my_data();
drop function if exists public.request_account_deletion();

-- 5. Drop unused profile columns
alter table public.profiles drop column if exists notification_prefs;
alter table public.profiles drop column if exists deletion_requested_at;

commit;
