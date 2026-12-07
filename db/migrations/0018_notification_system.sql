-- ============================================================================
-- 0018_notification_system.sql
-- Purpose: Complete Superadmin Notification & Product Update System:
--          1. Additive upgrades to `public.user_notifications` & `public.profiles`
--             (`notification_prefs`, priority, expiry, dismissal, click telemetry)
--          2. Control-room campaign master `private.notification_campaigns`
--             (idempotency, targeting audit, direct vs broadcast dispatch)
--          3. O(1) cohort/global broadcasts `public.broadcast_notices` +
--             lazy per-user state `public.broadcast_receipts`
--          4. Realtime Broadcast RLS (`realtime.messages`) + exception-safe pings
--          5. Unified Candidate & Superadmin RPCs (`private.is_superadmin()` +
--             immutable `private.admin_audit_log` + optional `job_announcements` sync)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Profile Notification Preferences
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists notification_prefs jsonb not null default '{
    "announcements": true,
    "product_updates": true,
    "exam_alerts": true,
    "due_reviews": true
  }'::jsonb;

-- ----------------------------------------------------------------------------
-- 2. Master Campaign Ledger (`private` schema, RLS enabled)
-- ----------------------------------------------------------------------------
create table if not exists private.notification_campaigns (
  id                    bigserial primary key,
  idempotency_key       uuid unique,
  created_by            uuid not null references public.profiles(id) on delete restrict,
  delivery_mode         text not null check (delivery_mode in ('direct', 'broadcast')),
  audience_type         text not null check (
    audience_type in (
      'single', 'selected_users', 'all', 'exam', 'paid', 'free', 'inactive_7d', 'role'
    )
  ),
  target_user_ids       uuid[] not null default '{}',
  target_exam_id        integer references public.exams(id) on delete set null,
  target_role           public.app_role,
  kind                  text not null check (
    kind in (
      'personal', 'product_update', 'exam_alert', 'announcement', 'maintenance', 'system'
    )
  ),
  priority              text not null default 'normal' check (
    priority in ('normal', 'important', 'urgent')
  ),
  title                 text not null check (char_length(btrim(title)) between 2 and 160),
  body                  text not null default '' check (char_length(body) <= 2000),
  action_url            text not null default '',
  action_label          text not null default '' check (char_length(action_label) <= 40),
  is_pinned_banner      boolean not null default false,
  show_to_new_signups   boolean not null default true,
  job_announcement_id   bigint references public.job_announcements(id) on delete set null,
  estimated_recipients  integer not null default 0 check (estimated_recipients >= 0),
  status                text not null default 'sent' check (
    status in ('sent', 'paused', 'archived')
  ),
  starts_at             timestamptz not null default now(),
  expires_at            timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint campaigns_schedule_chk check (expires_at is null or expires_at > starts_at)
);

create index if not exists idx_notif_campaigns_created
  on private.notification_campaigns(created_at desc);

create index if not exists idx_notif_campaigns_status_created
  on private.notification_campaigns(status, created_at desc);

alter table private.notification_campaigns enable row level security;
revoke all on private.notification_campaigns from public, anon, authenticated;

drop trigger if exists notification_campaigns_set_updated_at on private.notification_campaigns;
create trigger notification_campaigns_set_updated_at
  before update on private.notification_campaigns
  for each row execute function private.tg_set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Upgrade `public.user_notifications` (Direct / Trigger Alerts)
-- ----------------------------------------------------------------------------
alter table public.user_notifications
  drop constraint if exists user_notifications_kind_check;

alter table public.user_notifications
  add constraint user_notifications_kind_check check (
    kind in (
      'key_regraded',
      'report_resolved',
      'due_review',
      'announcement',
      'entitlement',
      'system',
      'personal',
      'product_update',
      'exam_alert',
      'maintenance'
    )
  );

alter table public.user_notifications
  add column if not exists campaign_id bigint references private.notification_campaigns(id) on delete set null,
  add column if not exists priority text not null default 'normal',
  add column if not exists action_label text not null default '',
  add column if not exists is_dismissed boolean not null default false,
  add column if not exists read_at timestamptz,
  add column if not exists clicked_at timestamptz,
  add column if not exists visible_from timestamptz not null default now(),
  add column if not exists expires_at timestamptz;

alter table public.user_notifications
  drop constraint if exists user_notifications_priority_chk;

alter table public.user_notifications
  add constraint user_notifications_priority_chk check (
    priority in ('normal', 'important', 'urgent')
  );

create index if not exists idx_notifications_user_active
  on public.user_notifications(user_id, created_at desc)
  where is_dismissed = false;

create index if not exists idx_notifications_campaign
  on public.user_notifications(campaign_id)
  where campaign_id is not null;

-- ----------------------------------------------------------------------------
-- 4. O(1) Cohort & Global Broadcasts + Lazy Receipts
-- ----------------------------------------------------------------------------
create table if not exists public.broadcast_notices (
  id                  bigserial primary key,
  campaign_id         bigint not null unique references private.notification_campaigns(id) on delete cascade,
  audience_type       text not null check (
    audience_type in ('all', 'exam', 'paid', 'free', 'inactive_7d', 'role')
  ),
  exam_id             integer references public.exams(id) on delete cascade,
  target_role         public.app_role,
  kind                text not null check (
    kind in ('product_update', 'exam_alert', 'announcement', 'maintenance', 'system')
  ),
  priority            text not null default 'normal' check (
    priority in ('normal', 'important', 'urgent')
  ),
  title               text not null,
  body                text not null default '',
  action_url          text not null default '',
  action_label        text not null default '',
  is_pinned_banner    boolean not null default false,
  show_to_new_signups boolean not null default true,
  is_active           boolean not null default true,
  starts_at           timestamptz not null default now(),
  expires_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint broadcast_schedule_chk check (expires_at is null or expires_at > starts_at)
);

create index if not exists idx_broadcast_active_schedule
  on public.broadcast_notices(is_active, starts_at desc)
  where is_active = true;

alter table public.broadcast_notices enable row level security;
revoke all on public.broadcast_notices from public, anon, authenticated;

drop trigger if exists broadcast_notices_set_updated_at on public.broadcast_notices;
create trigger broadcast_notices_set_updated_at
  before update on public.broadcast_notices
  for each row execute function private.tg_set_updated_at();

create table if not exists public.broadcast_receipts (
  broadcast_id bigint not null references public.broadcast_notices(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  is_read      boolean not null default false,
  is_dismissed boolean not null default false,
  read_at      timestamptz,
  clicked_at   timestamptz,
  dismissed_at timestamptz,
  primary key (broadcast_id, user_id)
);

create index if not exists idx_broadcast_receipts_user
  on public.broadcast_receipts(user_id, is_dismissed, is_read);

alter table public.broadcast_receipts enable row level security;
revoke all on public.broadcast_receipts from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Realtime Broadcast RLS Policy (`realtime.messages`, exception-safe)
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1
      from information_schema.tables
     where table_schema = 'realtime'
       and table_name = 'messages'
  ) then
    execute 'drop policy if exists user_receive_notification_broadcast on realtime.messages';
    execute $pol$
      create policy user_receive_notification_broadcast
        on realtime.messages
        for select
        to authenticated
        using (
          realtime.messages.extension = 'broadcast'
          and (
            (select realtime.topic()) = ('notif:user:' || (select auth.uid())::text)
            or (select realtime.topic()) = 'notif:all'
          )
        )
    $pol$;
  end if;
exception
  when insufficient_privilege or undefined_object or undefined_function then
    null;
end
$$;

-- ----------------------------------------------------------------------------
-- 6. Private Validation, Eligibility & Realtime Ping Helpers
-- ----------------------------------------------------------------------------
create or replace function private.is_valid_notification_url(p_url text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when pg_catalog.btrim(coalesce(p_url, '')) = '' then true
    when pg_catalog.left(pg_catalog.btrim(p_url), 2) = '//' then false
    when pg_catalog.btrim(p_url) = '/' then true
    when pg_catalog.btrim(p_url) ~ '^/[a-zA-Z0-9._~:/?#[\]@!$&''()*+,;=%-]+$' then true
    when pg_catalog.btrim(p_url) ~ '^https://[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(/.*)?$' then true
    else false
  end;
$$;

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
  v_allow_pref boolean := true;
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

  -- Check user notification preferences (urgent & maintenance alerts always bypass)
  if p_notice.priority <> 'urgent' and p_notice.kind <> 'maintenance' then
    if p_notice.kind = 'product_update' then
      v_allow_pref := coalesce((p_prefs ->> 'product_updates')::boolean, true);
    elsif p_notice.kind = 'exam_alert' then
      v_allow_pref := coalesce((p_prefs ->> 'exam_alerts')::boolean, true);
    elsif p_notice.kind = 'announcement' then
      v_allow_pref := coalesce((p_prefs ->> 'announcements')::boolean, true);
    end if;

    if not v_allow_pref then
      return false;
    end if;
  end if;

  -- Audience segment match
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

create or replace function private.emit_notification_ping(
  p_topic   text,
  p_event   text,
  p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    coalesce(p_payload, '{}'::jsonb),
    p_event,
    p_topic,
    true
  );
exception
  when others then
    -- Never abort a committed notification transaction if Realtime is unavailable
    null;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Candidate Notification RPCs
-- ----------------------------------------------------------------------------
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
    -- Direct notifications (`user_notifications`)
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

    -- Eligible cohort / global broadcasts (`broadcast_notices`)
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

create or replace function public.mark_notification_read(
  p_source  text,
  p_id      bigint,
  p_clicked boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_now   timestamptz := pg_catalog.now();
  v_cnt   integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if p_source = 'direct' then
    update public.user_notifications
       set is_read    = true,
           read_at    = coalesce(read_at, v_now),
           clicked_at = case when coalesce(p_clicked, false) then coalesce(clicked_at, v_now) else clicked_at end
     where id = p_id
       and user_id = v_uid;
  elsif p_source = 'broadcast' then
    if exists (select 1 from public.broadcast_notices bn where bn.id = p_id and bn.is_active = true) then
      insert into public.broadcast_receipts (broadcast_id, user_id, is_read, read_at, clicked_at)
      values (
        p_id,
        v_uid,
        true,
        v_now,
        case when coalesce(p_clicked, false) then v_now else null end
      )
      on conflict (broadcast_id, user_id) do update
        set is_read    = true,
            read_at    = coalesce(public.broadcast_receipts.read_at, v_now),
            clicked_at = case
              when coalesce(p_clicked, false) then coalesce(public.broadcast_receipts.clicked_at, v_now)
              else public.broadcast_receipts.clicked_at
            end;
    end if;
  else
    raise exception 'invalid_notification_source' using errcode = '22023';
  end if;

  v_cnt := coalesce((public.get_my_notifications(1, 0, 'unread') ->> 'total')::integer, 0);
  return pg_catalog.jsonb_build_object('ok', true, 'unread_count', v_cnt);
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

  select p.id, p.role, p.notification_prefs, p.created_at, p.last_active_date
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
             v_prof.notification_prefs,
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

create or replace function public.dismiss_notification(
  p_source text,
  p_id     bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_now timestamptz := pg_catalog.now();
  v_cnt integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if p_source = 'direct' then
    update public.user_notifications
       set is_dismissed = true,
           is_read      = true,
           read_at      = coalesce(read_at, v_now)
     where id = p_id
       and user_id = v_uid;
  elsif p_source = 'broadcast' then
    if exists (select 1 from public.broadcast_notices bn where bn.id = p_id) then
      insert into public.broadcast_receipts (
        broadcast_id, user_id, is_read, is_dismissed, read_at, dismissed_at
      )
      values (p_id, v_uid, true, true, v_now, v_now)
      on conflict (broadcast_id, user_id) do update
        set is_dismissed = true,
            is_read      = true,
            read_at      = coalesce(public.broadcast_receipts.read_at, v_now),
            dismissed_at = coalesce(public.broadcast_receipts.dismissed_at, v_now);
    end if;
  else
    raise exception 'invalid_notification_source' using errcode = '22023';
  end if;

  v_cnt := coalesce((public.get_my_notifications(1, 0, 'unread') ->> 'total')::integer, 0);
  return pg_catalog.jsonb_build_object('ok', true, 'unread_count', v_cnt);
end;
$$;

create or replace function public.update_my_notification_prefs(p_prefs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_clean jsonb;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  v_clean := pg_catalog.jsonb_build_object(
    'announcements',   coalesce((p_prefs ->> 'announcements')::boolean, true),
    'product_updates', coalesce((p_prefs ->> 'product_updates')::boolean, true),
    'exam_alerts',     coalesce((p_prefs ->> 'exam_alerts')::boolean, true),
    'due_reviews',     coalesce((p_prefs ->> 'due_reviews')::boolean, true)
  );

  update public.profiles
     set notification_prefs = v_clean
   where id = v_uid;

  return v_clean;
end;
$$;

-- ----------------------------------------------------------------------------
-- 8. Superadmin Notification RPCs (`private.is_superadmin()` + Audit Logged)
-- ----------------------------------------------------------------------------
create or replace function public.admin_search_notification_recipients(
  p_query text default '',
  p_limit integer default 15
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lim integer := least(50, greatest(1, coalesce(p_limit, 15)));
  v_raw text := pg_catalog.btrim(coalesce(p_query, ''));
  v_esc text := pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_raw, '\', '\\'), '%', '\%'), '_', '\_');
  v_rows jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',        p.id,
        'username',  p.username,
        'full_name', p.full_name,
        'email',     p.email,
        'city',      p.city,
        'role',      p.role,
        'status',    p.status
      )
      order by p.last_active_date desc nulls last, p.created_at desc
    ),
    '[]'::jsonb
  )
  into v_rows
  from (
    select p.id, p.username, p.full_name, p.email, p.city, p.role, p.status, p.last_active_date, p.created_at
      from public.profiles p
     where p.status = 'active'
       and (
         v_esc = ''
         or p.username  ilike ('%' || v_esc || '%') escape '\'
         or p.full_name ilike ('%' || v_esc || '%') escape '\'
         or p.email     ilike ('%' || v_esc || '%') escape '\'
         or p.city      ilike ('%' || v_esc || '%') escape '\'
       )
     order by p.last_active_date desc nulls last, p.created_at desc
     limit v_lim
  ) p;

  return v_rows;
end;
$$;

create or replace function public.admin_preview_notification_audience(
  p_audience_type   text,
  p_target_user_ids uuid[] default '{}',
  p_exam_id         integer default null,
  p_target_role     public.app_role default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today  date := private.local_today('Asia/Karachi');
  v_count  integer := 0;
  v_sample jsonb := '[]'::jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_audience_type not in ('single', 'selected_users', 'all', 'exam', 'paid', 'free', 'inactive_7d', 'role') then
    raise exception 'invalid_audience_type' using errcode = '22023';
  end if;

  with matched as (
    select p.id, p.username, p.full_name, p.email, p.role
      from public.profiles p
     where p.status = 'active'
       and (
         (p_audience_type in ('single', 'selected_users') and p.id = any(coalesce(p_target_user_ids, '{}'::uuid[])))
         or (p_audience_type = 'all')
         or (p_audience_type = 'exam' and p_exam_id is not null and exists (
           select 1 from public.user_exam_enrollments e
            where e.user_id = p.id and e.exam_id = p_exam_id and e.status = 'active'
         ))
         or (p_audience_type = 'paid' and exists (
           select 1 from public.entitlements ent
            where ent.user_id = p.id
              and ent.status = 'active'
              and pg_catalog.now() between ent.valid_from and ent.valid_until
         ))
         or (p_audience_type = 'free' and p.role = 'candidate' and not exists (
           select 1 from public.entitlements ent
            where ent.user_id = p.id
              and ent.status = 'active'
              and pg_catalog.now() between ent.valid_from and ent.valid_until
         ))
         or (p_audience_type = 'inactive_7d' and p.role = 'candidate' and (
           p.last_active_date is null or p.last_active_date < (v_today - 7)
         ))
         or (p_audience_type = 'role' and p_target_role is not null and p.role = p_target_role)
       )
  )
  select
    (select count(*)::integer from matched),
    coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id',        m.id,
          'username',  m.username,
          'full_name', m.full_name,
          'email',     m.email,
          'role',      m.role
        )
      )
      from (select * from matched order by username asc limit 5) m
    ), '[]'::jsonb)
  into v_count, v_sample;

  return pg_catalog.jsonb_build_object(
    'estimated_count',   v_count,
    'sample_recipients', v_sample
  );
end;
$$;

create or replace function public.admin_send_notification(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid               uuid := (select auth.uid());
  v_idem_key          uuid := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'idempotency_key', '')), '')::uuid;
  v_existing          record;
  v_audience_type     text := coalesce(p_payload ->> 'audience_type', 'all');
  v_kind              text := coalesce(p_payload ->> 'kind', 'announcement');
  v_priority          text := coalesce(p_payload ->> 'priority', 'normal');
  v_title             text := pg_catalog.btrim(coalesce(p_payload ->> 'title', ''));
  v_body              text := pg_catalog.btrim(coalesce(p_payload ->> 'body', ''));
  v_action_url        text := pg_catalog.btrim(coalesce(p_payload ->> 'action_url', ''));
  v_action_label      text := pg_catalog.substr(pg_catalog.btrim(coalesce(p_payload ->> 'action_label', '')), 1, 40);
  v_exam_id           integer := (p_payload ->> 'exam_id')::integer;
  v_target_role       public.app_role := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'target_role', '')), '')::public.app_role;
  v_is_pinned         boolean := coalesce((p_payload ->> 'is_pinned_banner')::boolean, false);
  v_show_new_signups  boolean := coalesce((p_payload ->> 'show_to_new_signups')::boolean, true);
  v_pub_job_ann       boolean := coalesce((p_payload ->> 'publish_to_job_announcements')::boolean, false);
  v_job_ann_kind      text := coalesce(nullif(pg_catalog.btrim(coalesce(p_payload ->> 'job_announcement_kind', '')), ''), 'update');
  v_starts_at         timestamptz := coalesce(nullif(pg_catalog.btrim(coalesce(p_payload ->> 'starts_at', '')), '')::timestamptz, pg_catalog.now());
  v_expires_at        timestamptz := nullif(pg_catalog.btrim(coalesce(p_payload ->> 'expires_at', '')), '')::timestamptz;
  v_raw_ids           uuid[] := '{}';
  v_valid_ids         uuid[] := '{}';
  v_delivery_mode     text;
  v_est_count         integer := 0;
  v_job_ann_id        bigint := null;
  v_campaign_id       bigint;
  v_broadcast_id      bigint := null;
  v_recipient_id      uuid;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Idempotent retry short-circuit
  if v_idem_key is not null then
    select c.id, c.delivery_mode, c.estimated_recipients, c.job_announcement_id
      into v_existing
      from private.notification_campaigns c
     where c.idempotency_key = v_idem_key;
    if found then
      return pg_catalog.jsonb_build_object(
        'campaign_id',          v_existing.id,
        'delivery_mode',        v_existing.delivery_mode,
        'estimated_recipients', v_existing.estimated_recipients,
        'job_announcement_id',  v_existing.job_announcement_id,
        'deduplicated',         true
      );
    end if;
  end if;

  if pg_catalog.char_length(v_title) < 2 or pg_catalog.char_length(v_title) > 160 then
    raise exception 'invalid_title_length' using errcode = '22023';
  end if;

  if pg_catalog.char_length(v_body) > 2000 then
    raise exception 'body_too_long' using errcode = '22023';
  end if;

  if not private.is_valid_notification_url(v_action_url) then
    raise exception 'invalid_action_url' using errcode = '22023';
  end if;

  if v_audience_type not in ('single', 'selected_users', 'all', 'exam', 'paid', 'free', 'inactive_7d', 'role') then
    raise exception 'invalid_audience_type' using errcode = '22023';
  end if;

  if v_kind not in ('personal', 'product_update', 'exam_alert', 'announcement', 'maintenance', 'system') then
    raise exception 'invalid_notification_kind' using errcode = '22023';
  end if;

  if v_priority not in ('normal', 'important', 'urgent') then
    raise exception 'invalid_priority' using errcode = '22023';
  end if;

  if v_expires_at is not null and v_expires_at <= v_starts_at then
    raise exception 'invalid_schedule_window' using errcode = '22023';
  end if;

  if v_audience_type in ('single', 'selected_users') then
    select coalesce(pg_catalog.array_agg(distinct u_id::uuid), '{}'::uuid[])
      into v_raw_ids
      from pg_catalog.jsonb_array_elements_text(coalesce(p_payload -> 'target_user_ids', '[]'::jsonb)) as u_id;

    if v_audience_type = 'single' and coalesce(pg_catalog.array_length(v_raw_ids, 1), 0) <> 1 then
      raise exception 'single_recipient_required' using errcode = '22023';
    end if;

    if coalesce(pg_catalog.array_length(v_raw_ids, 1), 0) < 1 or coalesce(pg_catalog.array_length(v_raw_ids, 1), 0) > 500 then
      raise exception 'recipient_batch_must_be_1_to_500' using errcode = '22023';
    end if;

    select coalesce(pg_catalog.array_agg(p.id), '{}'::uuid[])
      into v_valid_ids
      from public.profiles p
     where p.id = any(v_raw_ids)
       and p.status = 'active';

    v_est_count := coalesce(pg_catalog.array_length(v_valid_ids, 1), 0);
    if v_est_count = 0 then
      raise exception 'no_active_recipients_matched' using errcode = 'P0002';
    end if;

    v_delivery_mode := 'direct';
  else
    if v_audience_type = 'exam' then
      if v_exam_id is null or not exists (select 1 from public.exams x where x.id = v_exam_id) then
        raise exception 'valid_exam_id_required' using errcode = '22023';
      end if;
    end if;

    if v_audience_type = 'role' and v_target_role is null then
      raise exception 'target_role_required' using errcode = '22023';
    end if;

    if v_kind = 'personal' then
      v_kind := 'announcement';
    end if;

    v_est_count := coalesce(
      (public.admin_preview_notification_audience(v_audience_type, '{}'::uuid[], v_exam_id, v_target_role) ->> 'estimated_count')::integer,
      0
    );
    v_delivery_mode := 'broadcast';
  end if;

  -- Optional atomic publish to Job Hub `public.job_announcements`
  if v_pub_job_ann and v_exam_id is not null then
    if v_job_ann_kind not in ('test_date', 'syllabus', 'admit_card', 'result', 'update') then
      v_job_ann_kind := 'update';
    end if;

    insert into public.job_announcements (
      exam_id, kind, title, body_md, official_url, is_published, published_at, created_by
    )
    values (
      v_exam_id,
      v_job_ann_kind,
      v_title,
      v_body,
      case when v_action_url like 'https://%' then v_action_url else '' end,
      (v_starts_at <= pg_catalog.now()),
      v_starts_at,
      v_uid
    )
    returning id into v_job_ann_id;
  end if;

  insert into private.notification_campaigns (
    idempotency_key, created_by, delivery_mode, audience_type, target_user_ids,
    target_exam_id, target_role, kind, priority, title, body, action_url, action_label,
    is_pinned_banner, show_to_new_signups, job_announcement_id, estimated_recipients,
    status, starts_at, expires_at
  )
  values (
    v_idem_key, v_uid, v_delivery_mode, v_audience_type, v_valid_ids,
    v_exam_id, v_target_role, v_kind, v_priority, v_title, v_body, v_action_url, v_action_label,
    v_is_pinned, v_show_new_signups, v_job_ann_id, v_est_count,
    'sent', v_starts_at, v_expires_at
  )
  returning id into v_campaign_id;

  if v_delivery_mode = 'direct' then
    insert into public.user_notifications (
      user_id, exam_id, campaign_id, kind, priority, title, body,
      action_url, action_label, visible_from, expires_at
    )
    select
      u_id, v_exam_id, v_campaign_id, v_kind, v_priority, v_title, v_body,
      v_action_url, v_action_label, v_starts_at, v_expires_at
    from unnest(v_valid_ids) as u_id;

    -- Emit per-user Realtime broadcast ping when scheduled immediately
    if v_starts_at <= pg_catalog.now() then
      foreach v_recipient_id in array v_valid_ids loop
        perform private.emit_notification_ping(
          'notif:user:' || v_recipient_id::text,
          'new_notification',
          pg_catalog.jsonb_build_object(
            'campaign_id', v_campaign_id,
            'kind',        v_kind,
            'priority',    v_priority,
            'title',       v_title
          )
        );
      end loop;
    end if;
  else
    insert into public.broadcast_notices (
      campaign_id, audience_type, exam_id, target_role, kind, priority,
      title, body, action_url, action_label, is_pinned_banner,
      show_to_new_signups, is_active, starts_at, expires_at
    )
    values (
      v_campaign_id, v_audience_type, v_exam_id, v_target_role, v_kind, v_priority,
      v_title, v_body, v_action_url, v_action_label, v_is_pinned,
      v_show_new_signups, true, v_starts_at, v_expires_at
    )
    returning id into v_broadcast_id;

    if v_starts_at <= pg_catalog.now() then
      perform private.emit_notification_ping(
        'notif:all',
        'new_broadcast',
        pg_catalog.jsonb_build_object(
          'campaign_id',  v_campaign_id,
          'broadcast_id', v_broadcast_id,
          'audience',     v_audience_type,
          'exam_id',      v_exam_id,
          'kind',         v_kind,
          'priority',     v_priority
        )
      );
    end if;
  end if;

  perform private.log_admin_action(
    'send_notification',
    case when v_audience_type = 'single' then v_valid_ids[1] else null end,
    v_exam_id,
    null,
    v_title,
    pg_catalog.jsonb_build_object(
      'campaign_id',          v_campaign_id,
      'delivery_mode',        v_delivery_mode,
      'audience_type',        v_audience_type,
      'kind',                 v_kind,
      'priority',             v_priority,
      'estimated_recipients', v_est_count,
      'is_pinned_banner',     v_is_pinned,
      'job_announcement_id',  v_job_ann_id
    )
  );

  return pg_catalog.jsonb_build_object(
    'campaign_id',          v_campaign_id,
    'broadcast_id',         v_broadcast_id,
    'delivery_mode',        v_delivery_mode,
    'estimated_recipients', v_est_count,
    'job_announcement_id',  v_job_ann_id,
    'deduplicated',         false
  );
end;
$$;

create or replace function public.admin_list_notification_campaigns(
  p_audience_type text default null,
  p_kind          text default null,
  p_status        text default null,
  p_limit         integer default 30,
  p_offset        integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lim   integer := least(100, greatest(1, coalesce(p_limit, 30)));
  v_off   integer := greatest(0, coalesce(p_offset, 0));
  v_total integer := 0;
  v_rows  jsonb := '[]'::jsonb;
  v_kpis  jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select pg_catalog.jsonb_build_object(
    'total_campaigns',     coalesce((select count(*)::integer from private.notification_campaigns), 0),
    'broadcast_campaigns', coalesce((select count(*)::integer from private.notification_campaigns where delivery_mode = 'broadcast'), 0),
    'direct_messages',     coalesce((select count(*)::integer from public.user_notifications where campaign_id is not null), 0),
    'active_pinned',       coalesce((
      select count(*)::integer
        from public.broadcast_notices bn
       where bn.is_active = true
         and bn.is_pinned_banner = true
         and (bn.expires_at is null or bn.expires_at > pg_catalog.now())
    ), 0)
  )
  into v_kpis;

  with campaigns as (
    select
      c.id,
      c.delivery_mode,
      c.audience_type,
      c.target_exam_id,
      x.short_title as exam_short_title,
      c.target_role,
      c.kind,
      c.priority,
      c.title,
      c.body,
      c.action_url,
      c.action_label,
      c.is_pinned_banner,
      c.show_to_new_signups,
      c.job_announcement_id,
      c.estimated_recipients,
      case
        when c.status <> 'sent' then c.status
        when c.starts_at > pg_catalog.now() then 'scheduled'
        when c.expires_at is not null and c.expires_at <= pg_catalog.now() then 'expired'
        else 'sent'
      end as effective_status,
      c.status,
      c.starts_at,
      c.expires_at,
      c.created_at,
      c.updated_at,
      ap.username as sender_username,
      coalesce((
        select pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object('id', tp.id, 'username', tp.username, 'full_name', tp.full_name)
        )
        from public.profiles tp
        where tp.id = any(c.target_user_ids)
      ), '[]'::jsonb) as target_users,
      case
        when c.delivery_mode = 'direct' then
          coalesce((select count(*)::integer from public.user_notifications un where un.campaign_id = c.id), 0)
        else
          c.estimated_recipients
      end as sent_count,
      case
        when c.delivery_mode = 'direct' then
          coalesce((select count(*)::integer from public.user_notifications un where un.campaign_id = c.id and un.is_read = true), 0)
        else
          coalesce((select count(*)::integer from public.broadcast_receipts br where br.broadcast_id = bn.id and br.is_read = true), 0)
      end as read_count,
      case
        when c.delivery_mode = 'direct' then
          coalesce((select count(*)::integer from public.user_notifications un where un.campaign_id = c.id and un.clicked_at is not null), 0)
        else
          coalesce((select count(*)::integer from public.broadcast_receipts br where br.broadcast_id = bn.id and br.clicked_at is not null), 0)
      end as clicked_count,
      case
        when c.delivery_mode = 'direct' then
          coalesce((select count(*)::integer from public.user_notifications un where un.campaign_id = c.id and un.is_dismissed = true), 0)
        else
          coalesce((select count(*)::integer from public.broadcast_receipts br where br.broadcast_id = bn.id and br.is_dismissed = true), 0)
      end as dismissed_count,
      count(*) over ()::integer as full_count
    from private.notification_campaigns c
    left join public.profiles ap on ap.id = c.created_by
    left join public.exams x on x.id = c.target_exam_id
    left join public.broadcast_notices bn on bn.campaign_id = c.id
    where (p_audience_type is null or c.audience_type = p_audience_type)
      and (p_kind is null or c.kind = p_kind)
      and (
        p_status is null
        or (
          case
            when c.status <> 'sent' then c.status
            when c.starts_at > pg_catalog.now() then 'scheduled'
            when c.expires_at is not null and c.expires_at <= pg_catalog.now() then 'expired'
            else 'sent'
          end
        ) = p_status
      )
    order by c.created_at desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(cp.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(cp) - 'full_count' order by cp.created_at desc), '[]'::jsonb)
  into v_total, v_rows
  from campaigns cp;

  return pg_catalog.jsonb_build_object(
    'kpis',      v_kpis,
    'total',     v_total,
    'limit',     v_lim,
    'offset',    v_off,
    'campaigns', v_rows
  );
end;
$$;

create or replace function public.admin_update_notification_campaign(
  p_campaign_id bigint,
  p_patch       jsonb,
  p_reason      text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cur            record;
  v_new_title      text;
  v_new_body       text;
  v_new_priority   text;
  v_new_action_url text;
  v_new_action_lbl text;
  v_new_status     text;
  v_new_pinned     boolean;
  v_new_expires_at timestamptz;
  v_rec_txt        text;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_cur
    from private.notification_campaigns c
   where c.id = p_campaign_id
   for update;

  if not found then
    raise exception 'campaign_not_found' using errcode = 'P0002';
  end if;

  v_new_title := case
    when p_patch ? 'title' then pg_catalog.btrim(coalesce(p_patch ->> 'title', ''))
    else v_cur.title
  end;
  v_new_body := case
    when p_patch ? 'body' then pg_catalog.btrim(coalesce(p_patch ->> 'body', ''))
    else v_cur.body
  end;
  v_new_priority := case
    when p_patch ? 'priority' then coalesce(p_patch ->> 'priority', v_cur.priority)
    else v_cur.priority
  end;
  v_new_action_url := case
    when p_patch ? 'action_url' then pg_catalog.btrim(coalesce(p_patch ->> 'action_url', ''))
    else v_cur.action_url
  end;
  v_new_action_lbl := case
    when p_patch ? 'action_label' then pg_catalog.substr(pg_catalog.btrim(coalesce(p_patch ->> 'action_label', '')), 1, 40)
    else v_cur.action_label
  end;
  v_new_status := case
    when p_patch ? 'status' then coalesce(p_patch ->> 'status', v_cur.status)
    else v_cur.status
  end;
  v_new_pinned := case
    when p_patch ? 'is_pinned_banner' then coalesce((p_patch ->> 'is_pinned_banner')::boolean, v_cur.is_pinned_banner)
    else v_cur.is_pinned_banner
  end;
  v_new_expires_at := case
    when p_patch ? 'expires_at' then nullif(pg_catalog.btrim(coalesce(p_patch ->> 'expires_at', '')), '')::timestamptz
    else v_cur.expires_at
  end;

  if pg_catalog.char_length(v_new_title) < 2 or pg_catalog.char_length(v_new_title) > 160 then
    raise exception 'invalid_title_length' using errcode = '22023';
  end if;
  if pg_catalog.char_length(v_new_body) > 2000 then
    raise exception 'body_too_long' using errcode = '22023';
  end if;
  if not private.is_valid_notification_url(v_new_action_url) then
    raise exception 'invalid_action_url' using errcode = '22023';
  end if;
  if v_new_priority not in ('normal', 'important', 'urgent') then
    raise exception 'invalid_priority' using errcode = '22023';
  end if;
  if v_new_status not in ('sent', 'paused', 'archived') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  if v_new_expires_at is not null and v_new_expires_at <= v_cur.starts_at then
    raise exception 'invalid_schedule_window' using errcode = '22023';
  end if;

  update private.notification_campaigns
     set title            = v_new_title,
         body             = v_new_body,
         priority         = v_new_priority,
         action_url       = v_new_action_url,
         action_label     = v_new_action_lbl,
         status           = v_new_status,
         is_pinned_banner = v_new_pinned,
         expires_at       = v_new_expires_at
   where id = p_campaign_id;

  if v_cur.delivery_mode = 'broadcast' then
    update public.broadcast_notices
       set title            = v_new_title,
           body             = v_new_body,
           priority         = v_new_priority,
           action_url       = v_new_action_url,
           action_label     = v_new_action_lbl,
           is_pinned_banner = v_new_pinned,
           is_active        = (v_new_status = 'sent'),
           expires_at       = v_new_expires_at
     where campaign_id = p_campaign_id;

    perform private.emit_notification_ping(
      'notif:all',
      'campaign_updated',
      pg_catalog.jsonb_build_object('campaign_id', p_campaign_id, 'status', v_new_status)
    );
  else
    update public.user_notifications
       set title        = v_new_title,
           body         = v_new_body,
           priority     = v_new_priority,
           action_url   = v_new_action_url,
           action_label = v_new_action_lbl,
           expires_at   = v_new_expires_at
     where campaign_id = p_campaign_id;

    -- Notify online direct recipients of any update, pause, or archive
    for v_rec_txt in select unnest(v_cur.target_user_ids)::text loop
      perform private.emit_notification_ping(
        'notif:user:' || v_rec_txt,
        'campaign_updated',
        pg_catalog.jsonb_build_object('campaign_id', p_campaign_id, 'status', v_new_status)
      );
    end loop;
  end if;

  if v_cur.job_announcement_id is not null then
    update public.job_announcements
       set title        = v_new_title,
           body_md      = v_new_body,
           official_url = case when v_new_action_url like 'https://%' then v_new_action_url else official_url end,
           is_published = (v_new_status = 'sent')
     where id = v_cur.job_announcement_id;
  end if;

  perform private.log_admin_action(
    case when v_new_status = 'archived' then 'archive_notification' else 'update_notification' end,
    case when v_cur.audience_type = 'single' then v_cur.target_user_ids[1] else null end,
    v_cur.target_exam_id,
    null,
    coalesce(nullif(pg_catalog.btrim(p_reason), ''), v_new_title),
    pg_catalog.jsonb_build_object(
      'campaign_id',      p_campaign_id,
      'new_status',       v_new_status,
      'is_pinned_banner', v_new_pinned
    )
  );

  return pg_catalog.jsonb_build_object(
    'campaign_id', p_campaign_id,
    'status',      v_new_status,
    'title',       v_new_title
  );
end;
$$;

-- ----------------------------------------------------------------------------
-- 9. Extend `admin_get_user_360` with `recent_notifications`
-- ----------------------------------------------------------------------------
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
-- 10. Explicit Function Privilege Grants
-- ----------------------------------------------------------------------------
revoke all on function public.get_my_notifications(integer, integer, text) from public, anon;
revoke all on function public.mark_notification_read(text, bigint, boolean) from public, anon;
revoke all on function public.mark_all_notifications_read() from public, anon;
revoke all on function public.dismiss_notification(text, bigint) from public, anon;
revoke all on function public.update_my_notification_prefs(jsonb) from public, anon;

grant execute on function public.get_my_notifications(integer, integer, text) to authenticated;
grant execute on function public.mark_notification_read(text, bigint, boolean) to authenticated;
grant execute on function public.mark_all_notifications_read() to authenticated;
grant execute on function public.dismiss_notification(text, bigint) to authenticated;
grant execute on function public.update_my_notification_prefs(jsonb) to authenticated;

revoke all on function public.admin_search_notification_recipients(text, integer) from public, anon;
revoke all on function public.admin_preview_notification_audience(text, uuid[], integer, public.app_role) from public, anon;
revoke all on function public.admin_send_notification(jsonb) from public, anon;
revoke all on function public.admin_list_notification_campaigns(text, text, text, integer, integer) from public, anon;
revoke all on function public.admin_update_notification_campaign(bigint, jsonb, text) from public, anon;

grant execute on function public.admin_search_notification_recipients(text, integer) to authenticated;
grant execute on function public.admin_preview_notification_audience(text, uuid[], integer, public.app_role) to authenticated;
grant execute on function public.admin_send_notification(jsonb) to authenticated;
grant execute on function public.admin_list_notification_campaigns(text, text, text, integer, integer) to authenticated;
grant execute on function public.admin_update_notification_campaign(bigint, jsonb, text) to authenticated;

commit;
