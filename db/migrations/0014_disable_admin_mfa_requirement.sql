-- ============================================================================
-- 0014_disable_admin_mfa_requirement.sql
-- Purpose: Allow superadmin/support Control Room access with standard
--          email+password authentication (aal1) while keeping live DB role,
--          active-status checks, proxy 404 cloaking, and immutable audit logs.
-- ============================================================================

begin;

create or replace function private.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() = 'superadmin', false);
$$;

create or replace function private.is_support_or_superadmin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() in ('support', 'superadmin'), false);
$$;

create or replace function private.is_content_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() in ('moderator', 'superadmin'), false);
$$;

create or replace function public.admin_whoami()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_role public.app_role := private.my_role();
  v_aal  text := coalesce((select auth.jwt() ->> 'aal'), 'aal1');
begin
  if v_uid is null or v_role is null or v_role = 'candidate' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return pg_catalog.jsonb_build_object(
    'user_id',          v_uid,
    'role',             v_role,
    'aal',              v_aal,
    'mfa_verified',     (v_aal = 'aal2'),
    'requires_mfa',     false,
    'can_view_users',   private.is_support_or_superadmin(),
    'can_edit_content', private.is_content_staff(),
    'is_superadmin',    private.is_superadmin()
  );
end;
$$;

commit;
