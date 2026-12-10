-- ============================================================================
-- db/migrations/0025_enable_pg_cron_and_move_trgm.sql
-- Purpose:
--   1. Move pg_trgm out of public schema into extensions schema (clears
--      Supabase Security Advisor lint 0014_extension_in_public).
--   2. Enable pg_cron and schedule automated maintenance jobs:
--      - private.expire_stale_sessions() every 5 minutes
--      - private.refresh_analytics_and_flag_items() every 15 minutes
-- ============================================================================

create schema if not exists extensions;

do $$
begin
  if exists (
    select 1
      from pg_extension e
      join pg_namespace n on n.oid = e.extnamespace
     where e.extname = 'pg_trgm'
       and n.nspname = 'public'
  ) then
    alter extension pg_trgm set schema extensions;
  end if;
end $$;

create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'tayyari_expire_stale_sessions') then
    perform cron.schedule(
      'tayyari_expire_stale_sessions',
      '*/5 * * * *',
      'select private.expire_stale_sessions();'
    );
  end if;

  if not exists (select 1 from cron.job where jobname = 'tayyari_refresh_analytics') then
    perform cron.schedule(
      'tayyari_refresh_analytics',
      '*/15 * * * *',
      'select private.refresh_analytics_and_flag_items();'
    );
  end if;
end $$;
