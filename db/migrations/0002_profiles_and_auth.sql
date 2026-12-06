-- ============================================================================
-- 0002_profiles_and_auth.sql
-- Purpose: User profiles (1:1 with `auth.users`), resilient auto-provisioning
--          trigger on signup/OAuth, and Supabase Custom Access Token Hook for
--          edge UI routing (`proxy.ts`) + MFA assurance flags.
-- ============================================================================

begin;

-- 1. Profiles Table
-- Note: `active_exam_id` FK to `public.exams(id)` is added in 0003 once `exams` exists,
--       and enrollment validation trigger is added in 0004 once `user_exam_enrollments` exists.
create table if not exists public.profiles (
  id                  uuid primary key references auth.users(id) on delete cascade,
  username            text unique not null
                      check (char_length(username) between 3 and 32 and username ~ '^[a-z0-9_]+$'),
  email               text not null default '',
  full_name           text not null default '' check (char_length(full_name) <= 120),
  avatar_url          text not null default '',
  phone               text check (phone is null or char_length(phone) <= 24),
  city                text not null default 'Lahore' check (char_length(city) <= 80),
  role                public.app_role not null default 'candidate',
  status              public.account_status not null default 'active',
  timezone            text not null default 'Asia/Karachi' check (char_length(timezone) <= 64),
  preferred_theme     public.theme_pref not null default 'system',
  show_urdu_default   boolean not null default false,
  active_exam_id      integer,
  streak_days         integer not null default 0 check (streak_days >= 0),
  longest_streak_days integer not null default 0 check (longest_streak_days >= 0),
  last_active_date    date,
  deletion_requested_at timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists idx_profiles_role_status on public.profiles(role, status);
create index if not exists idx_profiles_last_active on public.profiles(last_active_date desc nulls last);
create index if not exists idx_profiles_email_trgm  on public.profiles using gin (email gin_trgm_ops);
create index if not exists idx_profiles_name_trgm   on public.profiles using gin (full_name gin_trgm_ops);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.tg_set_updated_at();

-- 2. Deterministic Unique Username Generator (for Google OAuth / Email signups)
create or replace function private.generate_unique_username(p_seed text, p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base text;
  v_candidate text;
  v_suffix text;
begin
  v_base := pg_catalog.lower(pg_catalog.regexp_replace(coalesce(p_seed, ''), '[^a-zA-Z0-9_]+', '', 'g'));
  if pg_catalog.char_length(v_base) < 3 then
    v_base := 'user_' || pg_catalog.substr(pg_catalog.replace(p_user_id::text, '-', ''), 1, 8);
  end if;
  v_base := pg_catalog.substr(v_base, 1, 22);
  v_candidate := v_base;

  if not exists (select 1 from public.profiles p where p.username = v_candidate) then
    return v_candidate;
  end if;

  v_suffix := pg_catalog.substr(pg_catalog.replace(p_user_id::text, '-', ''), 1, 6);
  v_candidate := v_base || '_' || v_suffix;
  return v_candidate;
end;
$$;

-- 3. Auto-Provisioning Trigger on `auth.users`
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email_local text;
  v_raw_username text;
  v_username text;
  v_full_name text;
  v_avatar text;
begin
  v_email_local := pg_catalog.split_part(coalesce(new.email, ''), '@', 1);
  v_raw_username := coalesce(
    new.raw_user_meta_data ->> 'username',
    new.raw_user_meta_data ->> 'preferred_username',
    v_email_local
  );
  v_username := private.generate_unique_username(v_raw_username, new.id);

  v_full_name := pg_catalog.substr(
    pg_catalog.btrim(coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      v_email_local,
      ''
    )),
    1,
    120
  );

  v_avatar := coalesce(
    new.raw_user_meta_data ->> 'avatar_url',
    new.raw_user_meta_data ->> 'picture',
    ''
  );

  insert into public.profiles (id, username, email, full_name, avatar_url)
  values (new.id, v_username, coalesce(new.email, ''), v_full_name, v_avatar)
  on conflict (id) do update
    set email      = excluded.email,
        updated_at = pg_catalog.now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- Keep `profiles.email` synced if the user changes their email via Supabase Auth
create or replace function private.handle_auth_user_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    update public.profiles
       set email      = coalesce(new.email, ''),
           updated_at = pg_catalog.now()
     where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update of email on auth.users
  for each row execute function private.handle_auth_user_updated();

-- 4. Supabase Custom Access Token Hook (UI routing hint ONLY — never trusted for DB security!)
-- Register in Supabase Dashboard -> Authentication -> Hooks -> Custom Access Token.
-- Injects `app_role` and `account_status` into JWT so Next.js 16 `src/proxy.ts` can
-- return 404 on `/admin/*` at the network boundary without extra DB round-trips.
-- All actual data authorization in Postgres STILL checks `public.profiles` live + `aal2`.
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_claims jsonb;
  v_user_id uuid;
  v_role public.app_role;
  v_status public.account_status;
begin
  v_user_id := (event ->> 'user_id')::uuid;
  v_claims  := coalesce(event -> 'claims', '{}'::jsonb);

  select p.role, p.status
    into v_role, v_status
    from public.profiles p
   where p.id = v_user_id;

  v_claims := pg_catalog.jsonb_set(v_claims, '{app_role}', pg_catalog.to_jsonb(coalesce(v_role::text, 'candidate')));
  v_claims := pg_catalog.jsonb_set(v_claims, '{account_status}', pg_catalog.to_jsonb(coalesce(v_status::text, 'active')));

  return pg_catalog.jsonb_set(event, '{claims}', v_claims);
end;
$$;

revoke all on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    execute 'grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin';
  end if;
end
$$;

commit;
