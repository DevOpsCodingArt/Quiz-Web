-- ============================================================================
-- 0001_extensions_and_types.sql
-- Purpose: Core PostgreSQL extensions, non-exposed `private` schema, enums,
--          and timezone/timestamp utility triggers (Asia/Karachi PKT).
-- Target:  Supabase PostgreSQL 15+
-- ============================================================================

begin;

-- 1. Extensions (Supabase installs extensions in `extensions` or `public`)
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- 2. Non-exposed `private` schema
-- IMPORTANT: Never add `private` to PostgREST "Exposed schemas" in Supabase settings.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to postgres, service_role;

-- 3. Domain Enums (idempotent creation)
do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'app_role') then
    create type public.app_role as enum ('candidate', 'moderator', 'support', 'superadmin');
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'account_status') then
    create type public.account_status as enum ('active', 'suspended', 'deleted');
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'theme_pref') then
    create type public.theme_pref as enum ('system', 'kaghaz', 'lalten');
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'mcq_status') then
    create type public.mcq_status as enum ('verified', 'needs_review', 'archived');
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'mcq_mastery_state') then
    create type public.mcq_mastery_state as enum ('unseen', 'correct1', 'wrong', 'recovering', 'mastered');
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'session_mode') then
    create type public.session_mode as enum ('prepare', 'mock_full', 'mock_mini');
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'session_status') then
    create type public.session_status as enum ('active', 'completed', 'expired', 'abandoned');
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'answer_confidence') then
    create type public.answer_confidence as enum ('sure', 'guess');
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'report_reason') then
    create type public.report_reason as enum (
      'wrong_answer',
      'typo',
      'duplicate',
      'unclear',
      'no_explanation',
      'other'
    );
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'report_status') then
    create type public.report_status as enum ('open', 'resolved', 'dismissed');
  end if;

  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'entitlement_plan') then
    create type public.entitlement_plan as enum ('job_pass', 'all_access', 'manual_grant');
  end if;
end
$$;

-- 4. Shared Trigger & Timezone Helpers (`private` schema, blank `search_path`)

-- Generic `updated_at` auto-touch trigger function
create or replace function private.tg_set_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

-- Returns today's calendar date in the user's IANA timezone (defaults to Asia/Karachi PKT).
-- Prevents study streaks and daily caps from breaking at 05:00 AM PKT (UTC midnight).
create or replace function private.local_today(p_tz text default 'Asia/Karachi')
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text := coalesce(nullif(pg_catalog.btrim(p_tz), ''), 'Asia/Karachi');
begin
  return (pg_catalog.now() at time zone v_tz)::date;
exception
  when others then
    return (pg_catalog.now() at time zone 'Asia/Karachi')::date;
end;
$$;

commit;
