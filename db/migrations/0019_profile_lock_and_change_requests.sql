-- ============================================================================
-- 0019_profile_lock_and_change_requests.sql
-- Purpose: 1. Always deliver ALL notifications (remove `notification_prefs`
--             opt-out filtering; pinned banners dismiss on `Mark as read`).
--          2. Lock ALL candidate identity columns on `public.profiles`
--             (`full_name`, `username`, `phone`, `city`, `avatar_url`, `email`)
--             at the PostgreSQL privilege layer.
--          3. Add `public.profile_change_requests` workflow: candidates
--             request identity updates -> Superadmin reviews/approves/rejects
--             with automatic Auth email sync, audit log, & user notification.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Notification Delivery Rules: Every User Receives All Notifications
-- ----------------------------------------------------------------------------
create or replace function private.user_matches_broadcast(
  p_user_id     uuid,
  p_role        public.app_role,
  p_prefs       jsonb,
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

-- Pinned top banner shows unread pinned notices (marking read clears the banner cleanly)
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

  select p.id, p.role, p.status, p.notification_prefs, p.created_at, p.last_active_date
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
            v_prof.notification_prefs,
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

revoke all on function public.update_my_notification_prefs(jsonb) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Lock ALL Candidate Identity Columns on `public.profiles`
--    (`authenticated` can ONLY update theme, urdu pref, active_exam_id, timezone)
-- ----------------------------------------------------------------------------
revoke update on public.profiles from public, anon, authenticated;
grant update (
  timezone,
  preferred_theme,
  show_urdu_default,
  active_exam_id
) on public.profiles to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Profile Identity Change Requests Table (`public.profile_change_requests`)
-- ----------------------------------------------------------------------------
create table if not exists public.profile_change_requests (
  id                  bigserial primary key,
  user_id             uuid not null references public.profiles(id) on delete cascade,
  requested_full_name text check (requested_full_name is null or char_length(requested_full_name) between 1 and 120),
  requested_username  text check (requested_username is null or (char_length(requested_username) between 3 and 32 and requested_username ~ '^[a-z0-9_]+$')),
  requested_email     text check (requested_email is null or requested_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  requested_phone     text check (requested_phone is null or char_length(requested_phone) <= 24),
  requested_city      text check (requested_city is null or char_length(requested_city) between 1 and 80),
  reason              text not null check (char_length(btrim(reason)) between 3 and 500),
  status              text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note          text not null default '' check (char_length(admin_note) <= 500),
  reviewed_by         uuid references public.profiles(id) on delete set null,
  reviewed_at         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create unique index if not exists uq_profile_change_one_pending
  on public.profile_change_requests(user_id)
  where status = 'pending';

create index if not exists idx_profile_change_req_status
  on public.profile_change_requests(status, created_at desc);

create index if not exists idx_profile_change_req_user
  on public.profile_change_requests(user_id, created_at desc);

alter table public.profile_change_requests enable row level security;
revoke all on public.profile_change_requests from public, anon, authenticated;
grant select on public.profile_change_requests to authenticated;

drop policy if exists own_profile_change_req_read on public.profile_change_requests;
create policy own_profile_change_req_read on public.profile_change_requests
  for select to authenticated
  using (user_id = (select auth.uid()));

drop trigger if exists profile_change_requests_set_updated_at on public.profile_change_requests;
create trigger profile_change_requests_set_updated_at
  before update on public.profile_change_requests
  for each row execute function private.tg_set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Candidate RPC: Submit Profile Change Request
-- ----------------------------------------------------------------------------
create or replace function public.request_profile_change(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_prof       record;
  v_full_name  text;
  v_username   text;
  v_email      text;
  v_phone      text;
  v_city       text;
  v_reason     text := pg_catalog.btrim(coalesce(p_payload ->> 'reason', ''));
  v_req        public.profile_change_requests%rowtype;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_prof from public.profiles p where p.id = v_uid and p.status = 'active';
  if not found then
    raise exception 'account_not_active' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.profile_change_requests r
     where r.user_id = v_uid and r.status = 'pending'
  ) then
    raise exception 'pending_profile_change_request_exists' using errcode = '23505';
  end if;

  if pg_catalog.char_length(v_reason) < 3 or pg_catalog.char_length(v_reason) > 500 then
    raise exception 'reason_must_be_3_to_500_chars' using errcode = '22023';
  end if;

  v_full_name := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'full_name', '')), '');
  if v_full_name is not distinct from v_prof.full_name then
    v_full_name := null;
  elsif pg_catalog.char_length(v_full_name) > 120 then
    raise exception 'full_name_too_long' using errcode = '22023';
  end if;

  v_username := nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_payload ->> 'username', ''))), '');
  if v_username is not distinct from v_prof.username then
    v_username := null;
  else
    if v_username !~ '^[a-z0-9_]{3,32}$' then
      raise exception 'invalid_username_format' using errcode = '22023';
    end if;
    if exists (select 1 from public.profiles p where p.username = v_username and p.id <> v_uid) then
      raise exception 'username_already_taken' using errcode = '23505';
    end if;
  end if;

  v_email := nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_payload ->> 'email', ''))), '');
  if v_email is not distinct from pg_catalog.lower(coalesce(v_prof.email, '')) then
    v_email := null;
  else
    if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'invalid_email_format' using errcode = '22023';
    end if;
    if exists (select 1 from public.profiles p where pg_catalog.lower(p.email) = v_email and p.id <> v_uid)
       or exists (select 1 from auth.users u where pg_catalog.lower(u.email) = v_email and u.id <> v_uid) then
      raise exception 'email_already_in_use' using errcode = '23505';
    end if;
  end if;

  if p_payload ? 'phone' then
    v_phone := pg_catalog.btrim(coalesce(p_payload ->> 'phone', ''));
    if v_phone = coalesce(v_prof.phone, '') then
      v_phone := null;
    elsif pg_catalog.char_length(v_phone) > 24 then
      raise exception 'phone_too_long' using errcode = '22023';
    end if;
  else
    v_phone := null;
  end if;

  v_city := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'city', '')), '');
  if v_city is not distinct from v_prof.city then
    v_city := null;
  elsif pg_catalog.char_length(v_city) > 80 then
    raise exception 'city_too_long' using errcode = '22023';
  end if;

  if v_full_name is null
     and v_username is null
     and v_email is null
     and v_phone is null
     and v_city is null then
    raise exception 'no_identity_changes_specified' using errcode = '22023';
  end if;

  insert into public.profile_change_requests (
    user_id,
    requested_full_name,
    requested_username,
    requested_email,
    requested_phone,
    requested_city,
    reason
  )
  values (
    v_uid,
    v_full_name,
    v_username,
    v_email,
    v_phone,
    v_city,
    v_reason
  )
  returning * into v_req;

  perform private.record_user_event(
    v_uid,
    'profile_update',
    null,
    '/profile',
    pg_catalog.jsonb_build_object('change_request_id', v_req.id)
  );

  return pg_catalog.to_jsonb(v_req);
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Superadmin RPCs: Review, Approve & Sync / Reject Profile Change Requests
-- ----------------------------------------------------------------------------
create or replace function public.admin_list_profile_change_requests(
  p_status text default 'pending',
  p_limit  integer default 30,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lim     integer := least(100, greatest(1, coalesce(p_limit, 30)));
  v_off     integer := greatest(0, coalesce(p_offset, 0));
  v_status  text := nullif(pg_catalog.btrim(coalesce(p_status, '')), '');
  v_pending integer := 0;
  v_total   integer := 0;
  v_rows    jsonb := '[]'::jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select count(*)::integer into v_pending
    from public.profile_change_requests
   where status = 'pending';

  with items as (
    select
      r.id,
      r.user_id,
      p.username           as current_username,
      p.full_name          as current_full_name,
      p.email              as current_email,
      p.phone              as current_phone,
      p.city               as current_city,
      p.role               as user_role,
      r.requested_full_name,
      r.requested_username,
      r.requested_email,
      r.requested_phone,
      r.requested_city,
      r.reason,
      r.status,
      r.admin_note,
      r.reviewed_by,
      ap.username          as reviewed_by_username,
      r.reviewed_at,
      r.created_at,
      count(*) over ()::integer as full_count
    from public.profile_change_requests r
    join public.profiles p on p.id = r.user_id
    left join public.profiles ap on ap.id = r.reviewed_by
    where (v_status is null or r.status = v_status)
    order by (r.status = 'pending') desc, r.created_at desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(i.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) - 'full_count' order by (i.status = 'pending') desc, i.created_at desc), '[]'::jsonb)
  into v_total, v_rows
  from items i;

  return pg_catalog.jsonb_build_object(
    'pending_count', v_pending,
    'total',         v_total,
    'limit',         v_lim,
    'offset',        v_off,
    'requests',      v_rows
  );
end;
$$;

create or replace function public.admin_resolve_profile_change_request(
  p_request_id bigint,
  p_decision   text,
  p_admin_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_req        public.profile_change_requests%rowtype;
  v_prof       public.profiles%rowtype;
  v_note       text := pg_catalog.substr(pg_catalog.btrim(coalesce(p_admin_note, '')), 1, 500);
  v_notif_tit  text;
  v_notif_body text;
  v_notif_id   bigint;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'invalid_decision' using errcode = '22023';
  end if;

  select * into v_req
    from public.profile_change_requests r
   where r.id = p_request_id
   for update;

  if not found then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'request_already_resolved' using errcode = '22023';
  end if;

  select * into v_prof
    from public.profiles p
   where p.id = v_req.user_id
   for update;

  if p_decision = 'approved' then
    if v_req.requested_username is not null and exists (
      select 1 from public.profiles p where p.username = v_req.requested_username and p.id <> v_req.user_id
    ) then
      raise exception 'username_already_taken' using errcode = '23505';
    end if;

    if v_req.requested_email is not null and (
      exists (select 1 from public.profiles p where pg_catalog.lower(p.email) = pg_catalog.lower(v_req.requested_email) and p.id <> v_req.user_id)
      or exists (select 1 from auth.users u where pg_catalog.lower(u.email) = pg_catalog.lower(v_req.requested_email) and u.id <> v_req.user_id)
    ) then
      raise exception 'email_already_in_use' using errcode = '23505';
    end if;

    update public.profiles
       set full_name = coalesce(v_req.requested_full_name, full_name),
           username  = coalesce(v_req.requested_username, username),
           email     = coalesce(v_req.requested_email, email),
           phone     = case
                         when v_req.requested_phone is not null then nullif(v_req.requested_phone, '')
                         else phone
                       end,
           city      = coalesce(v_req.requested_city, city)
     where id = v_req.user_id;

    if v_req.requested_email is not null then
      update auth.users
         set email      = pg_catalog.lower(v_req.requested_email),
             updated_at = pg_catalog.now()
       where id = v_req.user_id;

      update auth.identities
         set identity_data = pg_catalog.jsonb_set(
               coalesce(identity_data, '{}'::jsonb),
               '{email}',
               pg_catalog.to_jsonb(pg_catalog.lower(v_req.requested_email))
             ),
             updated_at = pg_catalog.now()
       where user_id = v_req.user_id
         and provider = 'email';
    end if;

    v_notif_tit := 'Profile change request approved';
    v_notif_body := coalesce(
      nullif(v_note, ''),
      'Your requested identity details have been verified and updated by the administrator.'
    );
  else
    v_notif_tit := 'Profile change request declined';
    v_notif_body := coalesce(
      nullif(v_note, ''),
      'Your requested profile update could not be approved. Please verify details or contact support.'
    );
  end if;

  update public.profile_change_requests
     set status      = p_decision,
         admin_note  = v_note,
         reviewed_by = v_uid,
         reviewed_at = pg_catalog.now()
   where id = p_request_id;

  insert into public.user_notifications (
    user_id, kind, priority, title, body, action_url, action_label
  )
  values (
    v_req.user_id,
    'personal',
    case when p_decision = 'approved' then 'important' else 'normal' end,
    v_notif_tit,
    v_notif_body,
    '/profile',
    'View Profile →'
  )
  returning id into v_notif_id;

  perform private.emit_notification_ping(
    'notif:user:' || v_req.user_id::text,
    'new_notification',
    pg_catalog.jsonb_build_object('notification_id', v_notif_id, 'title', v_notif_tit)
  );

  perform private.log_admin_action(
    'resolve_profile_change_request',
    v_req.user_id,
    null,
    null,
    coalesce(nullif(v_note, ''), v_req.reason),
    pg_catalog.jsonb_build_object(
      'request_id',          p_request_id,
      'decision',            p_decision,
      'requested_full_name', v_req.requested_full_name,
      'requested_username',  v_req.requested_username,
      'requested_email',     v_req.requested_email,
      'requested_phone',     v_req.requested_phone,
      'requested_city',      v_req.requested_city
    )
  );

  return pg_catalog.jsonb_build_object(
    'request_id', p_request_id,
    'decision',   p_decision,
    'user_id',    v_req.user_id
  );
end;
$$;

-- Extend `admin_get_user_360` with `profile_change_requests`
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

-- ----------------------------------------------------------------------------
-- 6. Function Privilege Grants
-- ----------------------------------------------------------------------------
revoke all on function public.request_profile_change(jsonb) from public, anon;
grant execute on function public.request_profile_change(jsonb) to authenticated;

revoke all on function public.admin_list_profile_change_requests(text, integer, integer) from public, anon;
revoke all on function public.admin_resolve_profile_change_request(bigint, text, text) from public, anon;
grant execute on function public.admin_list_profile_change_requests(text, integer, integer) to authenticated;
grant execute on function public.admin_resolve_profile_change_request(bigint, text, text) to authenticated;

commit;
