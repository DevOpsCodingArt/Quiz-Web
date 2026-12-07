-- ============================================================================
-- 0011_ui_support_rpcs.sql
-- Purpose: Staff read-helper RPCs required by `/admin/jobs/[slug]` and
--          `/admin/mcqs` because `public.mcqs` / `public.mcq_revisions` have
--          `REVOKE ALL` and `exams`/`subjects` RLS filters `is_published=true`.
-- ============================================================================

begin;

-- 1. List all agencies, exams (published + draft), and subjects (active + inactive) for staff CMS
create or replace function public.staff_list_exams_and_subjects()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_content_staff() then
    raise exception 'forbidden: content staff required' using errcode = '42501';
  end if;

  return pg_catalog.jsonb_build_object(
    'agencies', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(a) order by a.display_order asc, a.id asc)
        from public.agencies a
    ), '[]'::jsonb),
    'exams', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(x) || pg_catalog.jsonb_build_object(
          'agency_short', ag.short_name,
          'agency_name',  ag.name,
          'theme_accent', ag.theme_accent,
          'subjects', coalesce((
            select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) order by s.display_order asc, s.id asc)
              from public.subjects s
             where s.exam_id = x.id
          ), '[]'::jsonb)
        )
        order by x.display_order asc, x.id asc
      )
      from public.exams x
      join public.agencies ag on ag.id = x.agency_id
    ), '[]'::jsonb)
  );
end;
$$;

-- 2. Paginated staff MCQ browser across all statuses (`verified`, `needs_review`, `archived`)
create or replace function public.staff_list_mcqs(
  p_exam_id     integer,
  p_subject_id  integer default null,
  p_status      public.mcq_status default null,
  p_missing_why boolean default false,
  p_query       text default '',
  p_limit       integer default 30,
  p_offset      integer default 0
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
  v_q     text := pg_catalog.btrim(coalesce(p_query, ''));
  v_total integer := 0;
  v_rows  jsonb;
begin
  if not private.is_content_staff() then
    raise exception 'forbidden: content staff required' using errcode = '42501';
  end if;

  with items as (
    select
      m.id as mcq_id,
      m.exam_id,
      m.subject_id,
      s.name as subject_name,
      m.subject_seq,
      m.question,
      m.correct_option,
      m.correct_answer,
      (pg_catalog.btrim(m.explanation_why_md) <> '') as has_why,
      (pg_catalog.btrim(m.explanation_extra_md) <> '') as has_extra,
      m.is_public_sample,
      m.is_canary,
      m.status,
      m.updated_at,
      count(*) over ()::integer as full_count
    from public.mcqs m
    join public.subjects s on s.id = m.subject_id and s.exam_id = m.exam_id
    where m.exam_id = p_exam_id
      and (p_subject_id is null or m.subject_id = p_subject_id)
      and (p_status is null or m.status = p_status)
      and (not coalesce(p_missing_why, false) or pg_catalog.btrim(m.explanation_why_md) = '')
      and (
        v_q = ''
        or m.search_tsv @@ pg_catalog.websearch_to_tsquery('english', v_q)
        or m.question ilike ('%' || v_q || '%')
      )
    order by s.display_order asc, m.subject_seq asc
    limit v_lim offset v_off
  )
  select
    coalesce(max(i.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from items i;

  return pg_catalog.jsonb_build_object(
    'total',  v_total,
    'limit',  v_lim,
    'offset', v_off,
    'items',  v_rows
  );
end;
$$;

-- 3. Full MCQ detail + chronological revision history for `McqEditorDrawer`
create or replace function public.staff_get_mcq_detail(p_mcq_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_mcq       jsonb;
  v_revisions jsonb;
begin
  if not private.is_content_staff() then
    raise exception 'forbidden: content staff required' using errcode = '42501';
  end if;

  select pg_catalog.to_jsonb(m) || pg_catalog.jsonb_build_object('subject_name', s.name)
    into v_mcq
    from public.mcqs m
    join public.subjects s on s.id = m.subject_id and s.exam_id = m.exam_id
   where m.id = p_mcq_id;

  if v_mcq is null then
    raise exception 'mcq_not_found' using errcode = 'P0002';
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id',              r.id,
        'change_type',     r.change_type,
        'editor_id',       r.editor_id,
        'editor_username', p.username,
        'reason',          r.reason,
        'regraded_users',  r.regraded_users,
        'before_snapshot', r.before_snapshot,
        'after_snapshot',  r.after_snapshot,
        'created_at',      r.created_at
      )
      order by r.created_at desc
    ),
    '[]'::jsonb
  )
  into v_revisions
  from public.mcq_revisions r
  left join public.profiles p on p.id = r.editor_id
  where r.mcq_id = p_mcq_id;

  return pg_catalog.jsonb_build_object(
    'mcq',       v_mcq,
    'revisions', v_revisions
  );
end;
$$;

revoke all on function public.staff_list_exams_and_subjects() from public, anon;
revoke all on function public.staff_list_mcqs(integer, integer, public.mcq_status, boolean, text, integer, integer) from public, anon;
revoke all on function public.staff_get_mcq_detail(bigint) from public, anon;

grant execute on function public.staff_list_exams_and_subjects() to authenticated;
grant execute on function public.staff_list_mcqs(integer, integer, public.mcq_status, boolean, text, integer, integer) to authenticated;
grant execute on function public.staff_get_mcq_detail(bigint) to authenticated;

commit;
