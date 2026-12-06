-- >>> 0001_extensions_and_types.sql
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


-- >>> 0002_profiles_and_auth.sql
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

-- 4. Supabase Custom Access Token Hook (UI routing hint ONLY â€” never trusted for DB security!)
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


-- >>> 0003_catalog_and_content.sql
-- ============================================================================
-- 0003_catalog_and_content.sql
-- Purpose: Agencies, Job Tracks (`exams`), Syllabus Subjects (`subjects`),
--          MCQs (`mcqs`), Revision History (`mcq_revisions`), Concept Guides,
--          Job Announcements, and capped SEO Public Sample View.
-- Isolation: Composite UNIQUE & FOREIGN KEY constraints guarantee that every
--            subject and MCQ is bound strictly to one job (`exam_id`).
-- ============================================================================

begin;

-- 1. Testing Agencies (PPSC, PSCA, FPSC, NTS, KPPSC, SPSC, BPSC)
create table if not exists public.agencies (
  id            serial primary key,
  slug          text unique not null check (slug ~ '^[a-z0-9-]+$'),
  name          text not null,
  short_name    text not null,
  theme_accent  text not null default 'lapis'
                check (theme_accent in ('lapis', 'firoza', 'sabz', 'turmeric')),
  website_url   text not null default '',
  display_order integer not null default 1,
  created_at    timestamptz not null default now()
);

-- 2. Job Tracks (`exams` internally; rendered as "Jobs" in UI)
create table if not exists public.exams (
  id                       serial primary key,
  agency_id                integer not null references public.agencies(id) on delete restrict,
  slug                     text unique not null check (slug ~ '^[a-z0-9-]+$'),
  roll_prefix              text not null default 'JOB'
                           check (roll_prefix ~ '^[A-Z0-9-]+$' and char_length(roll_prefix) <= 16),
  title                    text not null,
  short_title              text not null,
  bps_scale                text not null default '',
  department               text not null default '',
  category                 text not null default 'General',
  description              text not null default '',
  syllabus_summary_md      text not null default '',
  cutoff_guidance_md       text not null default '',
  mock_total_questions     integer not null default 100 check (mock_total_questions between 10 and 300),
  mock_duration_minutes    integer not null default 90  check (mock_duration_minutes between 10 and 300),
  marks_per_correct        numeric(4,2) not null default 1.00 check (marks_per_correct > 0),
  negative_marking_penalty numeric(4,2) not null default 0.25 check (negative_marking_penalty between 0 and 2),
  passing_percentage       numeric(5,2) not null default 40.00 check (passing_percentage between 0 and 100),
  free_daily_mcq_limit     integer not null default 30 check (free_daily_mcq_limit >= 0),
  free_mock_limit          integer not null default 1  check (free_mock_limit >= 0),
  has_urdu                 boolean not null default false,
  total_mcqs               integer not null default 0 check (total_mcqs >= 0),
  official_test_date       date,
  is_published             boolean not null default true,
  display_order            integer not null default 1,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

create index if not exists idx_exams_published_order on public.exams(is_published, display_order, id);
create index if not exists idx_exams_agency          on public.exams(agency_id);

drop trigger if exists exams_set_updated_at on public.exams;
create trigger exams_set_updated_at
  before update on public.exams
  for each row execute function private.tg_set_updated_at();

-- Wire `profiles.active_exam_id` FK now that `public.exams` exists
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'fk_profiles_active_exam'
       and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint fk_profiles_active_exam
      foreign key (active_exam_id) references public.exams(id) on delete set null;
  end if;
end
$$;

-- 3. Job-Scoped Syllabus Subjects
-- Composite `unique (id, exam_id)` allows downstream tables (`mcqs`, `user_subject_stats`)
-- to prove at the DB constraint level that a subject belongs to the exact same job.
create table if not exists public.subjects (
  id                    serial primary key,
  exam_id               integer not null references public.exams(id) on delete restrict,
  name                  text not null,
  slug                  text not null check (slug ~ '^[a-z0-9-]+$'),
  syllabus_weight_label text not null default '',        -- e.g. '20%' or '15â€“20 MCQs'
  weight_pct            numeric(5,2) not null default 0  check (weight_pct between 0 and 100),
  mock_allocation       integer not null default 0       check (mock_allocation >= 0),
  question_count        integer not null default 0       check (question_count >= 0),
  display_order         integer not null default 1,
  is_active             boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (exam_id, name),
  unique (exam_id, slug),
  unique (id, exam_id)
);

create index if not exists idx_subjects_exam_order on public.subjects(exam_id, display_order);

drop trigger if exists subjects_set_updated_at on public.subjects;
create trigger subjects_set_updated_at
  before update on public.subjects
  for each row execute function private.tg_set_updated_at();

-- 4. MCQs (Strict Job <-> Subject <-> MCQ Isolation + Full-Text & Trigram Indexes)
-- Note: Direct client `SELECT` on `public.mcqs` is REVOKED in 0006 so answer keys
--       and full banks can never be scraped via PostgREST.
create table if not exists public.mcqs (
  id                   bigserial primary key,
  exam_id              integer not null references public.exams(id) on delete restrict,
  subject_id           integer not null,
  subject_seq          integer not null check (subject_seq >= 1),
  external_source_id   integer,                          -- e.g. legacy TestPoint ID
  content_hash         text not null check (char_length(content_hash) >= 16),
  question             text not null check (btrim(question) <> ''),
  question_urdu        text not null default '',
  option_a             text not null check (btrim(option_a) <> ''),
  option_b             text not null check (btrim(option_b) <> ''),
  option_c             text not null default '',
  option_d             text not null default '',
  option_e             text not null default '',
  correct_option       char(1) not null check (correct_option in ('A', 'B', 'C', 'D', 'E')),
  correct_answer       text not null check (btrim(correct_answer) <> ''),
  explanation_why_md   text not null default '',         -- Primary "Why" reason shown under MCQ
  explanation_extra_md text not null default '',         -- Additional facts, mnemonics, distractors
  source_label         text not null default '',         -- Past paper year / book reference
  source_url           text not null default '',
  occurrence_count     integer not null default 1 check (occurrence_count >= 1),
  is_public_sample     boolean not null default false,   -- Explicit opt-in for SEO `/jobs/[slug]` preview
  is_canary            boolean not null default false,   -- Anti-scraper watermark item (Spec Â§7 #16)
  status               public.mcq_status not null default 'verified',
  search_tsv           tsvector generated always as (
    setweight(to_tsvector('english', coalesce(question, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(correct_answer, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(explanation_why_md, '') || ' ' || coalesce(explanation_extra_md, '')), 'C')
  ) stored,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  -- Ensure `correct_option` points to a non-empty option and matches `correct_answer`
  constraint mcqs_correct_option_nonempty_chk check (
    (correct_option = 'A' and btrim(option_a) <> '' and correct_answer = option_a) or
    (correct_option = 'B' and btrim(option_b) <> '' and correct_answer = option_b) or
    (correct_option = 'C' and btrim(option_c) <> '' and correct_answer = option_c) or
    (correct_option = 'D' and btrim(option_d) <> '' and correct_answer = option_d) or
    (correct_option = 'E' and btrim(option_e) <> '' and correct_answer = option_e)
  ),
  -- Composite keys enabling downstream DB-enforced Job & Subject isolation
  unique (id, exam_id),
  unique (id, subject_id, exam_id),
  unique (exam_id, external_source_id),
  unique (exam_id, content_hash),
  foreign key (subject_id, exam_id) references public.subjects(id, exam_id) on delete restrict
);

create index if not exists idx_mcqs_exam_subj_seq
  on public.mcqs(exam_id, subject_id, subject_seq)
  where status = 'verified' and is_canary = false;

create index if not exists idx_mcqs_exam_verified
  on public.mcqs(exam_id, id)
  where status = 'verified';

create index if not exists idx_mcqs_public_sample
  on public.mcqs(exam_id, subject_seq)
  where status = 'verified' and is_public_sample = true;

create index if not exists idx_mcqs_search_tsv    on public.mcqs using gin(search_tsv);
create index if not exists idx_mcqs_question_trgm on public.mcqs using gin(question gin_trgm_ops);

drop trigger if exists mcqs_set_updated_at on public.mcqs;
create trigger mcqs_set_updated_at
  before update on public.mcqs
  for each row execute function private.tg_set_updated_at();

-- Auto-sync `subjects.question_count` and `exams.total_mcqs` whenever verified MCQs change
create or replace function private.recount_exam_and_subject_mcqs(p_exam_id integer, p_subject_id integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_subject_id is not null then
    update public.subjects s
       set question_count = (
             select count(*)::integer
               from public.mcqs m
              where m.exam_id = p_exam_id
                and m.subject_id = p_subject_id
                and m.status = 'verified'
           ),
           updated_at = pg_catalog.now()
     where s.id = p_subject_id
       and s.exam_id = p_exam_id;
  end if;

  if p_exam_id is not null then
    update public.exams e
       set total_mcqs = (
             select count(*)::integer
               from public.mcqs m
              where m.exam_id = p_exam_id
                and m.status = 'verified'
           ),
           updated_at = pg_catalog.now()
     where e.id = p_exam_id;
  end if;
end;
$$;

create or replace function private.tg_sync_mcq_counts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.recount_exam_and_subject_mcqs(new.exam_id, new.subject_id);
  elsif tg_op = 'DELETE' then
    perform private.recount_exam_and_subject_mcqs(old.exam_id, old.subject_id);
  elsif tg_op = 'UPDATE' then
    if (new.status is distinct from old.status)
       or (new.subject_id is distinct from old.subject_id)
       or (new.exam_id is distinct from old.exam_id) then
      perform private.recount_exam_and_subject_mcqs(old.exam_id, old.subject_id);
      if (new.exam_id, new.subject_id) is distinct from (old.exam_id, old.subject_id) then
        perform private.recount_exam_and_subject_mcqs(new.exam_id, new.subject_id);
      end if;
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists mcqs_sync_counts on public.mcqs;
create trigger mcqs_sync_counts
  after insert or update or delete on public.mcqs
  for each row execute function private.tg_sync_mcq_counts();

-- 5. MCQ Revision History (Audit + Rollback + Answer-Key Re-grade Ledger)
create table if not exists public.mcq_revisions (
  id              bigserial primary key,
  mcq_id          bigint not null references public.mcqs(id) on delete restrict,
  exam_id         integer not null references public.exams(id) on delete restrict,
  editor_id       uuid references public.profiles(id) on delete set null,
  change_type     text not null check (change_type in ('create', 'edit', 'key_fix', 'archive', 'restore')),
  before_snapshot jsonb not null default '{}'::jsonb,
  after_snapshot  jsonb not null default '{}'::jsonb,
  reason          text not null default '',
  regraded_users  integer not null default 0,
  created_at      timestamptz not null default now(),
  foreign key (mcq_id, exam_id) references public.mcqs(id, exam_id) on delete restrict
);

create index if not exists idx_mcq_revisions_mcq on public.mcq_revisions(mcq_id, created_at desc);

-- 6. Concept & Syllabus Guides (Markdown with TOC)
create table if not exists public.concept_guides (
  id            serial primary key,
  exam_id       integer references public.exams(id) on delete set null, -- NULL = shared cross-job guide
  subject_id    integer,
  slug          text unique not null check (slug ~ '^[a-z0-9-]+$'),
  title         text not null,
  summary       text not null default '',
  category      text not null default 'Syllabus',
  content_md    text not null,
  read_minutes  integer not null default 10 check (read_minutes >= 1),
  is_published  boolean not null default true,
  display_order integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint guides_subject_exam_chk check (subject_id is null or exam_id is not null),
  foreign key (subject_id, exam_id) references public.subjects(id, exam_id) on delete set null
);

create index if not exists idx_guides_exam_order on public.concept_guides(exam_id, is_published, display_order);

drop trigger if exists guides_set_updated_at on public.concept_guides;
create trigger guides_set_updated_at
  before update on public.concept_guides
  for each row execute function private.tg_set_updated_at();

-- 7. Job Announcements Feed (Test dates, roll number slips, syllabus updates, results)
create table if not exists public.job_announcements (
  id            bigserial primary key,
  exam_id       integer not null references public.exams(id) on delete cascade,
  kind          text not null default 'update'
                check (kind in ('test_date', 'syllabus', 'admit_card', 'result', 'update')),
  title         text not null,
  body_md       text not null default '',
  official_url  text not null default '',
  is_published  boolean not null default true,
  published_at  timestamptz not null default now(),
  created_by    uuid references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);

create index if not exists idx_job_announcements_exam
  on public.job_announcements(exam_id, is_published, published_at desc);

commit;


-- >>> 0004_enrollments_and_entitlements.sql
-- ============================================================================
-- 0004_enrollments_and_entitlements.sql
-- Purpose: Per-job candidate enrollments ("My Jobs"), Admit-Card Roll Numbers,
--          `active_exam_id` enrollment enforcement, Paid Entitlements & Payment
--          Webhook Ledger (Safepay/PayFast), User Notifications, and DB-backed
--          Rate Limit Buckets.
-- ============================================================================

begin;

-- 1. User Job Enrollments ("My Jobs")
-- Every per-job progress, session, attempt, and rollup table references
-- `(user_id, exam_id)` here â€” you CANNOT accumulate progress in an unenrolled job.
create table if not exists public.user_exam_enrollments (
  user_id          uuid not null references public.profiles(id) on delete cascade,
  exam_id          integer not null references public.exams(id) on delete restrict,
  roll_seq         integer not null,              -- Per-job sequence -> renders e.g. `PPSC-IO-00427`
  test_date        date,                          -- User's personal or official exam date
  target_score     integer not null default 80 check (target_score between 33 and 100),
  daily_goal_mcqs  integer not null default 30 check (daily_goal_mcqs between 5 and 500),
  status           text not null default 'active' check (status in ('active', 'archived')),
  -- Stores "Remember these settings" from Prepare Setup (`pool`, `mix_ratio`, `count`, `time_mode`, `pause_on_reveal`)
  prepare_defaults jsonb not null default '{
    "pool": "mix",
    "mix_ratio": 0.70,
    "include_bookmarked": false,
    "count": 20,
    "time_mode": "exam",
    "pause_on_reveal": true
  }'::jsonb,
  enrolled_at      timestamptz not null default now(),
  last_active_at   timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  primary key (user_id, exam_id),
  unique (exam_id, roll_seq)
);

create index if not exists idx_enrollments_user_status
  on public.user_exam_enrollments(user_id, status, last_active_at desc);

create index if not exists idx_enrollments_exam_status
  on public.user_exam_enrollments(exam_id, status);

drop trigger if exists enrollments_set_updated_at on public.user_exam_enrollments;
create trigger enrollments_set_updated_at
  before update on public.user_exam_enrollments
  for each row execute function private.tg_set_updated_at();

-- Per-job monotonic roll number assignment (`PPSC-IO-00001`, `PPSC-IO-00002`, ...)
-- Uses an advisory transaction lock keyed by `exam_id` so concurrent signups never collide.
create or replace function private.tg_assign_enrollment_roll_seq()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.roll_seq is null or new.roll_seq <= 0 then
    perform pg_catalog.pg_advisory_xact_lock(70419, new.exam_id);
    select coalesce(max(e.roll_seq), 0) + 1
      into new.roll_seq
      from public.user_exam_enrollments e
     where e.exam_id = new.exam_id;
  end if;
  return new;
end;
$$;

drop trigger if exists enrollments_assign_roll_seq on public.user_exam_enrollments;
create trigger enrollments_assign_roll_seq
  before insert on public.user_exam_enrollments
  for each row execute function private.tg_assign_enrollment_roll_seq();

-- Enforce that `profiles.active_exam_id` MUST be an active enrolled job of that user
create or replace function private.tg_check_active_exam()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.active_exam_id is not null and not exists (
    select 1
      from public.user_exam_enrollments e
     where e.user_id = new.id
       and e.exam_id = new.active_exam_id
       and e.status = 'active'
  ) then
    raise exception 'active job must be one of your active enrolled jobs'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_active_exam_chk on public.profiles;
create trigger profiles_active_exam_chk
  before insert or update of active_exam_id on public.profiles
  for each row execute function private.tg_check_active_exam();

-- 2. Entitlements & Payment Webhook Events (Job Pass & All-Access)
create table if not exists public.entitlements (
  id                bigserial primary key,
  user_id           uuid not null references public.profiles(id) on delete cascade,
  exam_id           integer references public.exams(id) on delete restrict, -- NULL = `all_access` across all jobs
  plan              public.entitlement_plan not null,
  status            text not null default 'active' check (status in ('active', 'expired', 'revoked', 'refunded')),
  valid_from        timestamptz not null default now(),
  valid_until       timestamptz not null,
  amount_pkr        integer not null default 0 check (amount_pkr >= 0),
  provider          text not null default 'manual' check (provider in ('safepay', 'payfast', 'manual')),
  provider_txn_id   text,
  granted_by        uuid references public.profiles(id) on delete set null,
  notes             text not null default '',
  created_at        timestamptz not null default now(),
  constraint entitlements_plan_exam_chk check (
    (plan = 'job_pass' and exam_id is not null) or
    (plan in ('all_access', 'manual_grant'))
  ),
  constraint entitlements_valid_range_chk check (valid_until > valid_from),
  unique (provider, provider_txn_id)
);

create index if not exists idx_entitlements_user_valid
  on public.entitlements(user_id, status, valid_until desc);

-- Idempotent Webhook Inbox (prevents double-granting when Safepay/PayFast retries webhooks)
create table if not exists private.payment_webhook_events (
  id              bigserial primary key,
  provider        text not null,
  event_id        text not null,
  event_type      text not null,
  payload         jsonb not null,
  processed_at    timestamptz not null default now(),
  unique (provider, event_id)
);

-- 3. User Notifications Center (Re-grade alerts, report resolutions, due reviews)
create table if not exists public.user_notifications (
  id          bigserial primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  exam_id     integer references public.exams(id) on delete cascade,
  kind        text not null check (kind in ('key_regraded', 'report_resolved', 'due_review', 'announcement', 'entitlement', 'system')),
  title       text not null,
  body        text not null default '',
  action_url  text not null default '',
  is_read     boolean not null default false,
  created_at  timestamptz not null default now()
);

create index if not exists idx_notifications_user_unread
  on public.user_notifications(user_id, is_read, created_at desc);

-- 4. Lightweight DB Rate-Limit Buckets (Defense-in-depth alongside Edge/Upstash Redis)
-- Protects `create_prepare_session`, `check_prepare_answer`, `search_job_bank_paginated`, and `submit_mcq_report`
-- even if someone calls Supabase PostgREST RPCs directly with a valid user JWT!
create table if not exists private.rate_limit_buckets (
  actor_key    text not null,
  action_name  text not null,
  window_start timestamptz not null,
  hit_count    integer not null default 1,
  primary key (actor_key, action_name, window_start)
);

commit;


-- >>> 0005_sessions_progress_and_rollups.sql
-- ============================================================================
-- 0005_sessions_progress_and_rollups.sql
-- Purpose: Active & Completed Sessions (`quiz_sessions`), Normalized Question
--          Items (`session_items` with composite FKs blocking cross-job leaks),
--          Completed Attempt Summaries (`quiz_attempts`), 5-State MCQ Mastery
--          (`user_mcq_progress`), Fast <50ms Rollup Tables (`user_exam_stats`,
--          `user_subject_stats`, `user_daily_activity`), and `mcq_reports`.
-- ============================================================================

begin;

-- 1. Quiz Sessions (`prepare`, `mock_full`, `mock_mini`)
create table if not exists public.quiz_sessions (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null,
  exam_id             integer not null,
  mode                public.session_mode not null,
  status              public.session_status not null default 'active',
  title               text not null,
  -- Stores exact configuration: `{pool, mix_ratio, include_bookmarked, subject_ids, count, time_mode, pause_on_reveal, reveal_at_end}`
  config              jsonb not null default '{}'::jsonb,
  total_questions     integer not null check (total_questions between 1 and 300),
  marks_per_correct   numeric(4,2) not null default 1.00,
  negative_marking    boolean not null default false,
  penalty_per_wrong   numeric(4,2) not null default 0.00 check (penalty_per_wrong >= 0),
  time_limit_seconds  integer check (time_limit_seconds is null or time_limit_seconds > 0),
  active_seconds      integer not null default 0 check (active_seconds >= 0),
  current_seq_no      integer not null default 1 check (current_seq_no >= 1),
  started_at          timestamptz not null default now(),
  last_saved_at       timestamptz not null default now(),
  expires_at          timestamptz,
  submitted_at        timestamptz,
  -- Composite key so `session_items` can enforce same `(session_id, user_id, exam_id)`
  unique (id, user_id, exam_id),
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);

create index if not exists idx_quiz_sessions_user_exam_status
  on public.quiz_sessions(user_id, exam_id, status, started_at desc);

create index if not exists idx_quiz_sessions_active_expiry
  on public.quiz_sessions(status, expires_at)
  where status = 'active' and expires_at is not null;

-- 2. Normalized Session Items (Replaces `BIGINT[]` arrays & separate attempt items)
-- Triple-locked via composite foreign keys:
--   a) `(session_id, user_id, exam_id)` must match `quiz_sessions`
--   b) `(mcq_id, subject_id, exam_id)` must match `mcqs`
-- Therefore a PSCA question can NEVER be inserted into a PPSC session, even by `service_role`!
create table if not exists public.session_items (
  session_id        uuid not null,
  user_id           uuid not null,
  exam_id           integer not null,
  seq_no            integer not null check (seq_no >= 1),
  mcq_id            bigint not null,
  subject_id        integer not null,
  -- Canonical option letters in display order, e.g. `{C,A,D,B}`
  option_layout     char(1)[] not null check (cardinality(option_layout) between 2 and 5),
  selected_option   char(1) check (selected_option is null or selected_option in ('A', 'B', 'C', 'D', 'E')),
  first_selected_option char(1) check (first_selected_option is null or first_selected_option in ('A', 'B', 'C', 'D', 'E')),
  answer_changes    integer not null default 0 check (answer_changes >= 0),
  is_correct        boolean,
  is_marked         boolean not null default false,
  confidence        public.answer_confidence,
  time_spent_ms     integer not null default 0 check (time_spent_ms >= 0),
  answered_at       timestamptz,
  primary key (session_id, seq_no),
  unique (session_id, mcq_id),
  constraint session_items_selected_in_layout_chk check (
    selected_option is null or selected_option = any(option_layout)
  ),
  foreign key (session_id, user_id, exam_id)
    references public.quiz_sessions(id, user_id, exam_id) on delete cascade,
  foreign key (mcq_id, subject_id, exam_id)
    references public.mcqs(id, subject_id, exam_id) on delete restrict
);

create index if not exists idx_session_items_user_exam_answered
  on public.session_items(user_id, exam_id, answered_at desc)
  where selected_option is not null and answered_at is not null;

create index if not exists idx_session_items_mcq_psychometrics
  on public.session_items(mcq_id, selected_option, is_correct)
  where selected_option is not null;

-- 3. Completed Quiz & Mock Attempt Summaries
create table if not exists public.quiz_attempts (
  id                  bigserial primary key,
  session_id          uuid unique not null,
  user_id             uuid not null,
  exam_id             integer not null,
  mode                public.session_mode not null,
  title               text not null,
  total_questions     integer not null check (total_questions >= 1),
  attempted           integer not null check (attempted >= 0),
  correct             integer not null check (correct >= 0),
  wrong               integer not null check (wrong >= 0),
  skipped             integer not null check (skipped >= 0),
  marks_per_correct   numeric(4,2) not null default 1.00,
  negative_marking    boolean not null,
  penalty_per_wrong   numeric(4,2) not null default 0.00,
  raw_score           numeric(6,2) not null,
  negative_deduction  numeric(6,2) not null default 0.00,
  final_score         numeric(6,2) not null,
  max_score           numeric(6,2) not null,
  percentage          numeric(5,2) not null,
  duration_seconds    integer not null default 0 check (duration_seconds >= 0),
  was_auto_submitted  boolean not null default false,
  newly_mastered      integer not null default 0,
  added_to_wrong      integer not null default 0,
  created_at          timestamptz not null default now(),
  foreign key (session_id, user_id, exam_id)
    references public.quiz_sessions(id, user_id, exam_id) on delete cascade,
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);

create index if not exists idx_attempts_user_exam_created
  on public.quiz_attempts(user_id, exam_id, created_at desc);

create index if not exists idx_attempts_exam_mode_pct
  on public.quiz_attempts(exam_id, mode, percentage desc);

-- 4. Per-User Ã— Per-Job MCQ Mastery & Spaced Repetition (`user_mcq_progress`)
-- Implements the 5-state machine (`unseen` -> `correct1` / `wrong` -> `recovering` -> `mastered`)
-- and spaced repetition intervals (`1d -> 3d -> 7d -> 14d`).
create table if not exists public.user_mcq_progress (
  user_id             uuid not null,
  mcq_id              bigint not null,
  exam_id             integer not null,
  subject_id          integer not null,
  bookmarked          boolean not null default false,
  times_attempted     integer not null default 0 check (times_attempted >= 0),
  times_correct       integer not null default 0 check (times_correct >= 0),
  times_wrong         integer not null default 0 check (times_wrong >= 0),
  consecutive_correct integer not null default 0 check (consecutive_correct >= 0),
  state               public.mcq_mastery_state not null default 'unseen',
  seen_in_mock        boolean not null default false,
  first_seen_at       timestamptz,
  last_answered_at    timestamptz,
  next_review_at      timestamptz,
  user_note           text not null default '' check (char_length(user_note) <= 2000),
  updated_at          timestamptz not null default now(),
  primary key (user_id, mcq_id),
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade,
  foreign key (mcq_id, subject_id, exam_id)
    references public.mcqs(id, subject_id, exam_id) on delete restrict
);

create index if not exists idx_ump_user_exam_state
  on public.user_mcq_progress(user_id, exam_id, state);

create index if not exists idx_ump_user_exam_subject_state
  on public.user_mcq_progress(user_id, exam_id, subject_id, state);

create index if not exists idx_ump_user_exam_bookmarked
  on public.user_mcq_progress(user_id, exam_id)
  where bookmarked = true;

create index if not exists idx_ump_user_exam_review_due
  on public.user_mcq_progress(user_id, exam_id, next_review_at)
  where next_review_at is not null;

drop trigger if exists ump_set_updated_at on public.user_mcq_progress;
create trigger ump_set_updated_at
  before update on public.user_mcq_progress
  for each row execute function private.tg_set_updated_at();

-- 5. Fast Per-Job Rollup Tables (Read in <50ms by `get_job_progress` & Superadmin User-360)
create table if not exists public.user_exam_stats (
  user_id              uuid not null,
  exam_id              integer not null,
  seen_count           integer not null default 0,
  correct1_count       integer not null default 0,
  wrong_pool_count     integer not null default 0,     -- `state in ('wrong', 'recovering')`
  mastered_count       integer not null default 0,
  bookmarked_count     integer not null default 0,
  due_review_count     integer not null default 0,
  answers_total        integer not null default 0,
  answers_correct      integer not null default 0,
  study_seconds        bigint not null default 0,
  prepare_sessions_completed integer not null default 0,
  mocks_full_completed integer not null default 0,
  mocks_mini_completed integer not null default 0,
  last_mock_pct        numeric(5,2),
  best_mock_pct        numeric(5,2),
  mastery_weighted_pct numeric(5,2) not null default 0, -- $M_w$ component
  mock_avg_last3_pct   numeric(5,2),                    -- $S_{mock}$ component
  recent_accuracy_pct  numeric(5,2) not null default 0, -- $A_{recent}$ (last 200 answers)
  readiness_score      numeric(5,2) not null default 0, -- Final 0..100 Readiness score
  job_streak_days      integer not null default 0,
  last_studied_day     date,
  updated_at           timestamptz not null default now(),
  primary key (user_id, exam_id),
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);

create index if not exists idx_ues_exam_readiness
  on public.user_exam_stats(exam_id, readiness_score desc);

create table if not exists public.user_subject_stats (
  user_id           uuid not null,
  exam_id           integer not null,
  subject_id        integer not null,
  seen_count        integer not null default 0,
  correct1_count    integer not null default 0,
  wrong_pool_count  integer not null default 0,
  mastered_count    integer not null default 0,
  answers_total     integer not null default 0,
  answers_correct   integer not null default 0,
  mastery_pct       numeric(5,2) not null default 0,
  accuracy_pct      numeric(5,2) not null default 0,
  updated_at        timestamptz not null default now(),
  primary key (user_id, exam_id, subject_id),
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade,
  foreign key (subject_id, exam_id)
    references public.subjects(id, exam_id) on delete restrict
);

create table if not exists public.user_daily_activity (
  user_id             uuid not null,
  exam_id             integer not null,
  day                 date not null,                    -- Calendar day in user's timezone (`Asia/Karachi`)
  answers_count       integer not null default 0,
  correct_count       integer not null default 0,
  prepare_answers     integer not null default 0,      -- Tracks free daily Prepare quota cleanly
  study_seconds       integer not null default 0,
  mocks_completed     integer not null default 0,
  updated_at          timestamptz not null default now(),
  primary key (user_id, exam_id, day),
  foreign key (user_id, exam_id)
    references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);

create index if not exists idx_uda_user_exam_day
  on public.user_daily_activity(user_id, exam_id, day desc);

-- 6. Crowdsourced MCQ Moderation Queue (`mcq_reports`)
create table if not exists public.mcq_reports (
  id              bigserial primary key,
  mcq_id          bigint not null,
  exam_id         integer not null,
  session_id      uuid references public.quiz_sessions(id) on delete set null,
  reporter_id     uuid not null references public.profiles(id) on delete cascade,
  reason          public.report_reason not null,
  details         text not null default '' check (char_length(details) <= 1000),
  is_auto_flagged boolean not null default false,       -- True when psychometric cron flags probable wrong key
  status          public.report_status not null default 'open',
  resolution_note text not null default '',
  resolved_by     uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  resolved_at     timestamptz,
  foreign key (mcq_id, exam_id)
    references public.mcqs(id, exam_id) on delete restrict
);

create index if not exists idx_mcq_reports_status_exam
  on public.mcq_reports(status, exam_id, created_at desc);

create index if not exists idx_mcq_reports_mcq
  on public.mcq_reports(mcq_id, status);

-- 7. Superadmin Immutable Audit Log (`private` schema â€” never readable via PostgREST)
create table if not exists private.admin_audit_log (
  id              bigserial primary key,
  actor_id        uuid not null references public.profiles(id) on delete restrict,
  actor_role      public.app_role not null,
  action          text not null,
  target_user_id  uuid references public.profiles(id) on delete set null,
  exam_id         integer references public.exams(id) on delete set null,
  mcq_id          bigint references public.mcqs(id) on delete set null,
  reason          text not null default '',
  details         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);

create index if not exists idx_audit_target_user on private.admin_audit_log(target_user_id, created_at desc);
create index if not exists idx_audit_actor       on private.admin_audit_log(actor_id, created_at desc);
create index if not exists idx_audit_action      on private.admin_audit_log(action, created_at desc);

commit;


-- >>> 0006_rls_and_grants.sql
-- ============================================================================
-- 0006_rls_and_grants.sql
-- Purpose: Security Helper Functions (`private` schema, `search_path = ''`),
--          Strict Table/Column Privilege Matrix (`REVOKE` / `GRANT`), and
--          Optimized Row-Level Security Policies (`(select auth.uid())`).
-- ============================================================================

begin;

-- ============================================================================
-- 1. Security Helper Functions (`private` schema, never PostgREST-exposed)
-- ============================================================================

-- Live DB role lookup (never trusts stale JWT role claims; suspended users drop to none)
create or replace function private.my_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
    from public.profiles p
   where p.id = (select auth.uid())
     and p.status = 'active';
$$;

create or replace function private.is_active_account()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
     where p.id = (select auth.uid())
       and p.status = 'active'
  );
$$;

-- Superadmin MUST be active `superadmin` in DB AND authenticated with MFA (`aal2`)
create or replace function private.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() = 'superadmin', false)
     and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2';
$$;

-- Support or Superadmin (both require MFA `aal2` to inspect candidate data)
create or replace function private.is_support_or_superadmin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.my_role() in ('support', 'superadmin'), false)
     and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2';
$$;

-- Content staff (`moderator` or MFA-verified `superadmin`)
create or replace function private.is_content_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.my_role() = 'superadmin' then coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    when private.my_role() = 'moderator'  then true
    else false
  end;
$$;

-- Candidate job access check: active account + active enrollment + published job
create or replace function private.has_job_access(p_exam_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.user_exam_enrollments e
      join public.exams x on x.id = e.exam_id and x.is_published = true
      join public.profiles p on p.id = e.user_id and p.status = 'active'
     where e.user_id = (select auth.uid())
       and e.exam_id = p_exam_id
       and e.status = 'active'
  );
$$;

-- Paid entitlement check (`job_pass` for `p_exam_id`, `all_access`, or active `manual_grant`)
create or replace function private.has_paid_entitlement(p_user_id uuid, p_exam_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.entitlements ent
     where ent.user_id = p_user_id
       and ent.status = 'active'
       and pg_catalog.now() between ent.valid_from and ent.valid_until
       and (ent.exam_id is null or ent.exam_id = p_exam_id)
  );
$$;

-- ============================================================================
-- 2. Enable Row-Level Security on EVERY Public Table
-- ============================================================================

alter table public.profiles              enable row level security;
alter table public.agencies              enable row level security;
alter table public.exams                 enable row level security;
alter table public.subjects              enable row level security;
alter table public.mcqs                  enable row level security;
alter table public.mcq_revisions         enable row level security;
alter table public.concept_guides        enable row level security;
alter table public.job_announcements     enable row level security;
alter table public.user_exam_enrollments enable row level security;
alter table public.entitlements          enable row level security;
alter table public.user_notifications    enable row level security;
alter table public.quiz_sessions         enable row level security;
alter table public.session_items         enable row level security;
alter table public.quiz_attempts         enable row level security;
alter table public.user_mcq_progress     enable row level security;
alter table public.user_exam_stats       enable row level security;
alter table public.user_subject_stats    enable row level security;
alter table public.user_daily_activity   enable row level security;
alter table public.mcq_reports           enable row level security;

-- ============================================================================
-- 3. Strict Privilege Matrix (`REVOKE ALL` first, then minimal `GRANT`)
-- ============================================================================

-- Lock down `mcqs` and `mcq_revisions`: ZERO direct table access to `anon` or `authenticated`.
-- Answer keys and question banks are served strictly via rate-limited RPCs.
revoke all on public.mcqs          from public, anon, authenticated;
revoke all on public.mcq_revisions from public, anon, authenticated;

-- Public Read-Only Catalog Tables (`anon` + `authenticated` may only `SELECT` published rows)
revoke all on public.agencies          from public, anon, authenticated;
revoke all on public.exams             from public, anon, authenticated;
revoke all on public.subjects          from public, anon, authenticated;
revoke all on public.concept_guides    from public, anon, authenticated;
revoke all on public.job_announcements from public, anon, authenticated;

grant select on public.agencies          to anon, authenticated;
grant select on public.exams             to anon, authenticated;
grant select on public.subjects          to anon, authenticated;
grant select on public.concept_guides    to anon, authenticated;
grant select on public.job_announcements to anon, authenticated;

-- `profiles`: Authenticated users can read own row and update ONLY non-privileged columns.
-- `role`, `status`, `email`, `streak_days`, `longest_streak_days`, `deletion_requested_at` CANNOT be edited by client!
revoke all on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant update (
  username,
  full_name,
  avatar_url,
  phone,
  city,
  timezone,
  preferred_theme,
  show_urdu_default,
  active_exam_id
) on public.profiles to authenticated;

-- `user_exam_enrollments`: Read own; insert/update safe user-configurable fields (roll_seq is trigger-managed)
revoke all on public.user_exam_enrollments from public, anon, authenticated;
grant select on public.user_exam_enrollments to authenticated;
grant insert (
  user_id,
  exam_id,
  test_date,
  target_score,
  daily_goal_mcqs,
  status,
  prepare_defaults
) on public.user_exam_enrollments to authenticated;
grant update (
  test_date,
  target_score,
  daily_goal_mcqs,
  status,
  prepare_defaults
) on public.user_exam_enrollments to authenticated;

-- Progress, Sessions, Attempts, Rollups & Entitlements:
-- Read-only (`SELECT`) to owner; ALL mutations happen strictly inside `SECURITY DEFINER` RPCs!
revoke all on public.entitlements        from public, anon, authenticated;
revoke all on public.quiz_sessions       from public, anon, authenticated;
revoke all on public.session_items       from public, anon, authenticated;
revoke all on public.quiz_attempts       from public, anon, authenticated;
revoke all on public.user_mcq_progress   from public, anon, authenticated;
revoke all on public.user_exam_stats     from public, anon, authenticated;
revoke all on public.user_subject_stats  from public, anon, authenticated;
revoke all on public.user_daily_activity from public, anon, authenticated;

grant select on public.entitlements        to authenticated;
grant select on public.quiz_sessions       to authenticated;
grant select on public.quiz_attempts       to authenticated;
grant select on public.user_mcq_progress   to authenticated;
grant select on public.user_exam_stats     to authenticated;
grant select on public.user_subject_stats  to authenticated;
grant select on public.user_daily_activity to authenticated;

-- CRITICAL ANTI-CHEAT: Column-level `SELECT` on `session_items` EXCLUDES `is_correct`!
-- Even the session owner querying `session_items` directly cannot inspect `is_correct`
-- before `check_prepare_answer` or `submit_mock_session` explicitly reveals it.
grant select (
  session_id,
  user_id,
  exam_id,
  seq_no,
  mcq_id,
  subject_id,
  option_layout,
  selected_option,
  first_selected_option,
  answer_changes,
  is_marked,
  confidence,
  time_spent_ms,
  answered_at
) on public.session_items to authenticated;

-- `user_notifications`: Owner can `SELECT` and mark `is_read`
revoke all on public.user_notifications from public, anon, authenticated;
grant select on public.user_notifications to authenticated;
grant update (is_read) on public.user_notifications to authenticated;

-- `mcq_reports`: Owner can `SELECT` own reports and `INSERT` new reports (preferably via RPC for rate limit)
revoke all on public.mcq_reports from public, anon, authenticated;
grant select on public.mcq_reports to authenticated;
grant insert (mcq_id, exam_id, session_id, reporter_id, reason, details) on public.mcq_reports to authenticated;
grant usage, select on sequence public.mcq_reports_id_seq to authenticated;

-- ============================================================================
-- 4. Row-Level Security Policies (All wrap `(select auth.uid())` for 1x eval)
-- ============================================================================

-- Catalog Policies
drop policy if exists agencies_public_read on public.agencies;
create policy agencies_public_read on public.agencies
  for select to anon, authenticated
  using (true);

drop policy if exists exams_published_read on public.exams;
create policy exams_published_read on public.exams
  for select to anon, authenticated
  using (is_published = true);

drop policy if exists subjects_published_read on public.subjects;
create policy subjects_published_read on public.subjects
  for select to anon, authenticated
  using (
    is_active = true
    and exists (
      select 1 from public.exams x
       where x.id = subjects.exam_id
         and x.is_published = true
    )
  );

drop policy if exists guides_published_read on public.concept_guides;
create policy guides_published_read on public.concept_guides
  for select to anon, authenticated
  using (
    is_published = true
    and (
      exam_id is null
      or exists (
        select 1 from public.exams x
         where x.id = concept_guides.exam_id
           and x.is_published = true
      )
    )
  );

drop policy if exists announcements_published_read on public.job_announcements;
create policy announcements_published_read on public.job_announcements
  for select to anon, authenticated
  using (
    is_published = true
    and exists (
      select 1 from public.exams x
       where x.id = job_announcements.exam_id
         and x.is_published = true
    )
  );

-- Profiles Policies
drop policy if exists own_profile_read on public.profiles;
create policy own_profile_read on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists own_profile_update on public.profiles;
create policy own_profile_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and status = 'active')
  with check (id = (select auth.uid()) and status = 'active');

-- Enrollments Policies
drop policy if exists own_enroll_read on public.user_exam_enrollments;
create policy own_enroll_read on public.user_exam_enrollments
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_enroll_insert on public.user_exam_enrollments;
create policy own_enroll_insert on public.user_exam_enrollments
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.is_active_account()
    and exists (
      select 1 from public.exams x
       where x.id = exam_id
         and x.is_published = true
    )
  );

drop policy if exists own_enroll_update on public.user_exam_enrollments;
create policy own_enroll_update on public.user_exam_enrollments
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Owner-Scoped Read Policies (Entitlements, Sessions, Items, Attempts, Progress, Rollups)
drop policy if exists own_entitlements_read on public.entitlements;
create policy own_entitlements_read on public.entitlements
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_sessions_read on public.quiz_sessions;
create policy own_sessions_read on public.quiz_sessions
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_session_items_read on public.session_items;
create policy own_session_items_read on public.session_items
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_attempts_read on public.quiz_attempts;
create policy own_attempts_read on public.quiz_attempts
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_mcq_progress_read on public.user_mcq_progress;
create policy own_mcq_progress_read on public.user_mcq_progress
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_exam_stats_read on public.user_exam_stats;
create policy own_exam_stats_read on public.user_exam_stats
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_subject_stats_read on public.user_subject_stats;
create policy own_subject_stats_read on public.user_subject_stats
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_daily_activity_read on public.user_daily_activity;
create policy own_daily_activity_read on public.user_daily_activity
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Notifications Policies
drop policy if exists own_notifications_read on public.user_notifications;
create policy own_notifications_read on public.user_notifications
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists own_notifications_update on public.user_notifications;
create policy own_notifications_update on public.user_notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Reports Policies
drop policy if exists own_reports_read on public.mcq_reports;
create policy own_reports_read on public.mcq_reports
  for select to authenticated
  using (reporter_id = (select auth.uid()));

drop policy if exists own_reports_insert on public.mcq_reports;
create policy own_reports_insert on public.mcq_reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and private.has_job_access(exam_id)
  );

commit;


-- >>> 0007_core_engine_helpers.sql
-- ============================================================================
-- 0007_core_engine_helpers.sql
-- Purpose: Shared Internal Engine (`private` schema, `search_path = ''`):
--          1) Fixed-window rate limiter (`private.check_rate_limit`)
--          2) Context-aware option shuffler (`private.build_option_layout`)
--          3) 5-State MCQ Mastery + Spaced Repetition state machine
--          4) Enrollment auto-seeder for `user_exam_stats` / `user_subject_stats`
--          5) Exact Readiness & Rollup Recomputer (`private.recompute_user_exam_stats`)
--          6) Retroactive single-pair progress replayer (`private.rebuild_mcq_progress_for_pair`)
--          7) Shared Per-Job Progress Dashboard Builder (`private.build_job_progress`)
--             reused identically by candidate `get_job_progress` and Superadmin User-360!
-- ============================================================================

begin;

-- ============================================================================
-- 1. Rate Limiter (DB-level defense-in-depth against direct PostgREST scraping)
-- ============================================================================
create or replace function private.check_rate_limit(
  p_actor_key   text,
  p_action_name text,
  p_window_sec  integer,
  p_max_hits    integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bucket timestamptz;
  v_hits   integer;
begin
  v_bucket := pg_catalog.to_timestamp(
    pg_catalog.floor(extract(epoch from pg_catalog.now()) / greatest(1, p_window_sec)) * greatest(1, p_window_sec)
  );

  insert into private.rate_limit_buckets (actor_key, action_name, window_start, hit_count)
  values (p_actor_key, p_action_name, v_bucket, 1)
  on conflict (actor_key, action_name, window_start)
  do update set hit_count = private.rate_limit_buckets.hit_count + 1
  returning hit_count into v_hits;

  if v_hits > p_max_hits then
    raise exception 'rate_limit_exceeded: too many % requests, please wait briefly', p_action_name
      using errcode = 'P0001';
  end if;
end;
$$;

-- ============================================================================
-- 2. Context-Aware Option Layout Builder
--    Keeps canonical A..D/E order when any option references position ("All of the above",
--    "None of these", "Both A and B"); randomly shuffles non-empty options otherwise.
-- ============================================================================
create or replace function private.build_option_layout(
  p_opt_a text,
  p_opt_b text,
  p_opt_c text,
  p_opt_d text,
  p_opt_e text
)
returns char(1)[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_keys char(1)[] := array[]::char(1)[];
  v_all_text text;
begin
  if pg_catalog.btrim(coalesce(p_opt_a, '')) <> '' then v_keys := array_append(v_keys, 'A'::char(1)); end if;
  if pg_catalog.btrim(coalesce(p_opt_b, '')) <> '' then v_keys := array_append(v_keys, 'B'::char(1)); end if;
  if pg_catalog.btrim(coalesce(p_opt_c, '')) <> '' then v_keys := array_append(v_keys, 'C'::char(1)); end if;
  if pg_catalog.btrim(coalesce(p_opt_d, '')) <> '' then v_keys := array_append(v_keys, 'D'::char(1)); end if;
  if pg_catalog.btrim(coalesce(p_opt_e, '')) <> '' then v_keys := array_append(v_keys, 'E'::char(1)); end if;

  v_all_text := coalesce(p_opt_a, '') || ' | ' || coalesce(p_opt_b, '') || ' | ' ||
                coalesce(p_opt_c, '') || ' | ' || coalesce(p_opt_d, '') || ' | ' || coalesce(p_opt_e, '');

  if v_all_text ~* '\m(all of (the )?(above|these)|none of (the )?(above|these)|both [a-e] (&|and) [a-e]|[a-d] and [a-d] both)\M' then
    return v_keys;
  end if;

  return array(
    select k
      from unnest(v_keys) as k
     order by pg_catalog.random()
  );
end;
$$;

-- Helper: Builds `{label, key, text}` array in `option_layout` order for client rendering
create or replace function private.render_mcq_options(
  p_layout char(1)[],
  p_opt_a  text,
  p_opt_b  text,
  p_opt_c  text,
  p_opt_d  text,
  p_opt_e  text
)
returns jsonb
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'label', chr(64 + ord::integer),  -- Display bubble letter A, B, C, D, E
        'key',   opt_key,                 -- Canonical option key submitted back by client
        'text',  case opt_key
                   when 'A' then p_opt_a
                   when 'B' then p_opt_b
                   when 'C' then p_opt_c
                   when 'D' then p_opt_d
                   when 'E' then p_opt_e
                 end
      )
      order by ord
    ),
    '[]'::jsonb
  )
  from unnest(p_layout) with ordinality as u(opt_key, ord);
$$;

-- ============================================================================
-- 3. 5-State MCQ Mastery & Spaced Repetition State Machine
--    States: `unseen` -> `correct1` | `wrong` -> `recovering` -> `mastered`
--    Wrong pool = `wrong` + `recovering` (must answer right TWICE consecutively to clear).
--    Guessed-correct (`confidence = 'guess'`) does NOT advance mastery streak!
--    Spaced intervals: wrong = +1d, recovering = +3d, mastered-from-wrong = +7d, +14d.
-- ============================================================================
create or replace function private.compute_next_mcq_state(
  p_old_state   public.mcq_mastery_state,
  p_old_consec  integer,
  p_is_correct  boolean,
  p_confidence  public.answer_confidence,
  p_now         timestamptz default now()
)
returns table (
  new_state      public.mcq_mastery_state,
  new_consec     integer,
  next_review_at timestamptz
)
language plpgsql
immutable
security definer
set search_path = ''
as $$
declare
  v_state  public.mcq_mastery_state := coalesce(p_old_state, 'unseen');
  v_consec integer := coalesce(p_old_consec, 0);
begin
  if not coalesce(p_is_correct, false) then
    return query select
      'wrong'::public.mcq_mastery_state,
      0,
      p_now + interval '1 day';
    return;
  end if;

  -- Answered correctly, but flagged as a guess: do not advance streak or clear wrong pool
  if p_confidence = 'guess' then
    if v_state = 'unseen' then
      return query select 'correct1'::public.mcq_mastery_state, 0, p_now + interval '1 day';
    elsif v_state in ('wrong', 'recovering') then
      return query select v_state, v_consec, p_now + interval '1 day';
    else
      return query select v_state, v_consec, null::timestamptz;
    end if;
    return;
  end if;

  -- Confident / normal correct answer
  case v_state
    when 'unseen' then
      return query select 'correct1'::public.mcq_mastery_state, 1, null::timestamptz;
    when 'correct1' then
      return query select 'mastered'::public.mcq_mastery_state, 2, null::timestamptz;
    when 'wrong' then
      return query select 'recovering'::public.mcq_mastery_state, 1, p_now + interval '3 days';
    when 'recovering' then
      return query select 'mastered'::public.mcq_mastery_state, 2, p_now + interval '7 days';
    when 'mastered' then
      return query select
        'mastered'::public.mcq_mastery_state,
        v_consec + 1,
        case when v_consec = 2 then p_now + interval '14 days' else null::timestamptz end;
  end case;
end;
$$;

-- ============================================================================
-- 4. Enrollment Auto-Seeder Trigger (Initializes 0-Row Stats on Job Enroll)
-- ============================================================================
create or replace function private.tg_seed_enrollment_stats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_exam_stats (user_id, exam_id)
  values (new.user_id, new.exam_id)
  on conflict (user_id, exam_id) do nothing;

  insert into public.user_subject_stats (user_id, exam_id, subject_id)
  select new.user_id, new.exam_id, s.id
    from public.subjects s
   where s.exam_id = new.exam_id
     and s.is_active = true
  on conflict (user_id, exam_id, subject_id) do nothing;

  return new;
end;
$$;

drop trigger if exists enrollments_seed_stats on public.user_exam_enrollments;
create trigger enrollments_seed_stats
  after insert on public.user_exam_enrollments
  for each row execute function private.tg_seed_enrollment_stats();

-- ============================================================================
-- 5. Apply Single Answer Effect (Upserts `user_mcq_progress`, PKT Daily Activity, & Streak)
-- ============================================================================
create or replace function private.apply_answer_to_progress(
  p_user_id       uuid,
  p_exam_id       integer,
  p_subject_id    integer,
  p_mcq_id        bigint,
  p_is_correct    boolean,
  p_confidence    public.answer_confidence,
  p_is_mock       boolean,
  p_time_spent_ms integer,
  p_answered_at   timestamptz default now()
)
returns table (
  prev_state public.mcq_mastery_state,
  curr_state public.mcq_mastery_state
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_state   public.mcq_mastery_state := 'unseen';
  v_old_consec  integer := 0;
  v_new_state   public.mcq_mastery_state;
  v_new_consec  integer;
  v_next_rev    timestamptz;
  v_tz          text;
  v_today       date;
  v_last_date   date;
  v_streak      integer;
  v_longest     integer;
  v_sec         integer;
begin
  select ump.state, ump.consecutive_correct
    into v_old_state, v_old_consec
    from public.user_mcq_progress ump
   where ump.user_id = p_user_id
     and ump.mcq_id  = p_mcq_id
     for update;

  if not found then
    v_old_state  := 'unseen';
    v_old_consec := 0;
  end if;

  select s.new_state, s.new_consec, s.next_review_at
    into v_new_state, v_new_consec, v_next_rev
    from private.compute_next_mcq_state(v_old_state, v_old_consec, p_is_correct, p_confidence, p_answered_at) s;

  insert into public.user_mcq_progress (
    user_id, mcq_id, exam_id, subject_id,
    times_attempted, times_correct, times_wrong, consecutive_correct,
    state, seen_in_mock, first_seen_at, last_answered_at, next_review_at
  )
  values (
    p_user_id, p_mcq_id, p_exam_id, p_subject_id,
    1,
    case when p_is_correct then 1 else 0 end,
    case when p_is_correct then 0 else 1 end,
    v_new_consec,
    v_new_state,
    p_is_mock,
    p_answered_at,
    p_answered_at,
    v_next_rev
  )
  on conflict (user_id, mcq_id) do update
    set times_attempted     = public.user_mcq_progress.times_attempted + 1,
        times_correct       = public.user_mcq_progress.times_correct + (case when p_is_correct then 1 else 0 end),
        times_wrong         = public.user_mcq_progress.times_wrong   + (case when p_is_correct then 0 else 1 end),
        consecutive_correct = v_new_consec,
        state               = v_new_state,
        seen_in_mock        = public.user_mcq_progress.seen_in_mock or p_is_mock,
        first_seen_at       = coalesce(public.user_mcq_progress.first_seen_at, p_answered_at),
        last_answered_at    = p_answered_at,
        next_review_at      = v_next_rev,
        updated_at          = pg_catalog.now();

  -- Clamp per-question study seconds to [0, 300] so an idle open tab never inflates study hours
  v_sec := least(300, greatest(0, coalesce(p_time_spent_ms, 0) / 1000));

  select p.timezone, p.last_active_date, p.streak_days, p.longest_streak_days
    into v_tz, v_last_date, v_streak, v_longest
    from public.profiles p
   where p.id = p_user_id
     for update;

  v_today := private.local_today(v_tz);

  insert into public.user_daily_activity (
    user_id, exam_id, day,
    answers_count, correct_count, prepare_answers, study_seconds
  )
  values (
    p_user_id, p_exam_id, v_today,
    1,
    case when p_is_correct then 1 else 0 end,
    case when p_is_mock then 0 else 1 end,
    v_sec
  )
  on conflict (user_id, exam_id, day) do update
    set answers_count   = public.user_daily_activity.answers_count + 1,
        correct_count   = public.user_daily_activity.correct_count + (case when p_is_correct then 1 else 0 end),
        prepare_answers = public.user_daily_activity.prepare_answers + (case when p_is_mock then 0 else 1 end),
        study_seconds   = public.user_daily_activity.study_seconds + v_sec,
        updated_at      = pg_catalog.now();

  -- Update global streak on `profiles` (Asia/Karachi calendar day)
  if v_last_date is null or v_today > v_last_date then
    if v_last_date = (v_today - 1) then
      v_streak := coalesce(v_streak, 0) + 1;
    else
      v_streak := 1;
    end if;
    v_longest := greatest(coalesce(v_longest, 0), v_streak);

    update public.profiles
       set streak_days         = v_streak,
           longest_streak_days = v_longest,
           last_active_date    = v_today
     where id = p_user_id;
  end if;

  update public.user_exam_enrollments
     set last_active_at = pg_catalog.now()
   where user_id = p_user_id
     and exam_id = p_exam_id;

  return query select v_old_state, v_new_state;
end;
$$;

-- ============================================================================
-- 6. Exact Per-Job Rollup & Readiness Recomputer (`PRODUCT_RESEARCH_UX_SPEC.md` Â§7.3)
--    Formula:
--      With >=1 Full Mock:  Readiness = 0.45 * M_w + 0.35 * S_mock + 0.20 * A_recent
--      Without Full Mock:   Readiness = 0.65 * M_w + 0.35 * A_recent
--    Scoped strictly to `(p_user_id, p_exam_id)` â€” never touches any other job!
-- ============================================================================
create or replace function private.recompute_user_exam_stats(
  p_user_id uuid,
  p_exam_id integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mw             numeric(5,2) := 0;
  v_smock          numeric(5,2);
  v_arecent        numeric(5,2) := 0;
  v_readiness      numeric(5,2) := 0;
  v_mocks_full     integer := 0;
  v_mocks_mini     integer := 0;
  v_prep_completed integer := 0;
  v_last_mock_pct  numeric(5,2);
  v_best_mock_pct  numeric(5,2);
  v_study_sec      bigint := 0;
  v_last_day       date;
  v_job_streak     integer := 0;
  v_tz             text;
  v_today          date;
begin
  -- 1. Refresh `user_subject_stats` for every active subject of `p_exam_id`
  insert into public.user_subject_stats (
    user_id, exam_id, subject_id,
    seen_count, correct1_count, wrong_pool_count, mastered_count,
    answers_total, answers_correct, mastery_pct, accuracy_pct, updated_at
  )
  select
    p_user_id,
    p_exam_id,
    s.id,
    count(ump.mcq_id) filter (where ump.state <> 'unseen')::integer as seen_count,
    count(ump.mcq_id) filter (where ump.state = 'correct1')::integer as correct1_count,
    count(ump.mcq_id) filter (where ump.state in ('wrong', 'recovering'))::integer as wrong_pool_count,
    count(ump.mcq_id) filter (where ump.state = 'mastered')::integer as mastered_count,
    coalesce(sum(ump.times_attempted), 0)::integer as answers_total,
    coalesce(sum(ump.times_correct), 0)::integer   as answers_correct,
    least(
      100.00,
      round(
        100.0 * (
          count(ump.mcq_id) filter (where ump.state = 'mastered') +
          0.5 * count(ump.mcq_id) filter (where ump.state = 'correct1')
        ) / greatest(1, s.question_count),
        2
      )
    )::numeric(5,2) as mastery_pct,
    case
      when coalesce(sum(ump.times_attempted), 0) > 0 then
        round(100.0 * sum(ump.times_correct) / sum(ump.times_attempted), 2)::numeric(5,2)
      else 0.00
    end as accuracy_pct,
    pg_catalog.now()
  from public.subjects s
  left join public.user_mcq_progress ump
    on ump.user_id    = p_user_id
   and ump.exam_id    = p_exam_id
   and ump.subject_id = s.id
  where s.exam_id   = p_exam_id
    and s.is_active = true
  group by s.id, s.question_count
  on conflict (user_id, exam_id, subject_id) do update
    set seen_count       = excluded.seen_count,
        correct1_count   = excluded.correct1_count,
        wrong_pool_count = excluded.wrong_pool_count,
        mastered_count   = excluded.mastered_count,
        answers_total    = excluded.answers_total,
        answers_correct  = excluded.answers_correct,
        mastery_pct      = excluded.mastery_pct,
        accuracy_pct     = excluded.accuracy_pct,
        updated_at       = pg_catalog.now();

  -- 2. Compute syllabus-weighted mastery $M_w$ across subjects
  with subj_weights as (
    select
      uss.mastery_pct,
      case
        when sum(s.weight_pct) over () > 0      then s.weight_pct::numeric / sum(s.weight_pct) over ()
        when sum(s.mock_allocation) over () > 0 then s.mock_allocation::numeric / sum(s.mock_allocation) over ()
        when sum(s.question_count) over () > 0  then s.question_count::numeric / sum(s.question_count) over ()
        else 1.0 / greatest(1, count(*) over ())
      end as norm_w
    from public.subjects s
    join public.user_subject_stats uss
      on uss.user_id    = p_user_id
     and uss.exam_id    = p_exam_id
     and uss.subject_id = s.id
    where s.exam_id   = p_exam_id
      and s.is_active = true
  )
  select coalesce(round(sum(mastery_pct * norm_w), 2), 0)::numeric(5,2)
    into v_mw
    from subj_weights;

  -- 3. Compute Mock metrics & $S_{mock}$ (average of last 3 full mocks, clamped 0..100)
  select
    count(*) filter (where qa.mode = 'mock_full')::integer,
    count(*) filter (where qa.mode = 'mock_mini')::integer,
    count(*) filter (where qa.mode = 'prepare')::integer,
    max(qa.percentage) filter (where qa.mode = 'mock_full')
  into v_mocks_full, v_mocks_mini, v_prep_completed, v_best_mock_pct
  from public.quiz_attempts qa
  where qa.user_id = p_user_id
    and qa.exam_id = p_exam_id;

  select qa.percentage
    into v_last_mock_pct
    from public.quiz_attempts qa
   where qa.user_id = p_user_id
     and qa.exam_id = p_exam_id
     and qa.mode    = 'mock_full'
   order by qa.created_at desc
   limit 1;

  if v_mocks_full > 0 then
    select round(avg(least(100.0, greatest(0.0, sub.percentage))), 2)::numeric(5,2)
      into v_smock
      from (
        select qa.percentage
          from public.quiz_attempts qa
         where qa.user_id = p_user_id
           and qa.exam_id = p_exam_id
           and qa.mode    = 'mock_full'
         order by qa.created_at desc
         limit 3
      ) sub;
  else
    v_smock := null;
  end if;

  -- 4. Compute $A_{recent}$ (accuracy over last 200 answered questions in this job)
  select coalesce(
    round(100.0 * count(*) filter (where r.is_correct = true) / nullif(count(*), 0), 2),
    0
  )::numeric(5,2)
  into v_arecent
  from (
    select si.is_correct
      from public.session_items si
     where si.user_id         = p_user_id
       and si.exam_id         = p_exam_id
       and si.selected_option is not null
       and si.answered_at     is not null
       and si.is_correct      is not null
     order by si.answered_at desc
     limit 200
  ) r;

  -- 5. Combine into 0..100 Readiness score
  if v_smock is not null then
    v_readiness := least(100.00, greatest(0.00, round(0.45 * v_mw + 0.35 * v_smock + 0.20 * v_arecent, 2)));
  else
    v_readiness := least(100.00, greatest(0.00, round(0.65 * v_mw + 0.35 * v_arecent, 2)));
  end if;

  -- 6. Compute total study seconds & consecutive per-job streak
  select coalesce(sum(uda.study_seconds), 0)::bigint, max(uda.day)
    into v_study_sec, v_last_day
    from public.user_daily_activity uda
   where uda.user_id = p_user_id
     and uda.exam_id = p_exam_id
     and uda.answers_count > 0;

  select p.timezone into v_tz from public.profiles p where p.id = p_user_id;
  v_today := private.local_today(v_tz);

  if v_last_day is not null and v_last_day >= (v_today - 1) then
    with active_days as (
      select uda.day,
             uda.day - (row_number() over (order by uda.day))::integer as grp
        from public.user_daily_activity uda
       where uda.user_id = p_user_id
         and uda.exam_id = p_exam_id
         and uda.answers_count > 0
    )
    select count(*)::integer
      into v_job_streak
      from active_days
     where grp = (select grp from active_days where day = v_last_day);
  else
    v_job_streak := 0;
  end if;

  -- 7. Upsert `user_exam_stats`
  insert into public.user_exam_stats (
    user_id, exam_id,
    seen_count, correct1_count, wrong_pool_count, mastered_count,
    bookmarked_count, due_review_count,
    answers_total, answers_correct, study_seconds,
    prepare_sessions_completed, mocks_full_completed, mocks_mini_completed,
    last_mock_pct, best_mock_pct,
    mastery_weighted_pct, mock_avg_last3_pct, recent_accuracy_pct, readiness_score,
    job_streak_days, last_studied_day, updated_at
  )
  select
    p_user_id,
    p_exam_id,
    count(*) filter (where ump.state <> 'unseen')::integer,
    count(*) filter (where ump.state = 'correct1')::integer,
    count(*) filter (where ump.state in ('wrong', 'recovering'))::integer,
    count(*) filter (where ump.state = 'mastered')::integer,
    count(*) filter (where ump.bookmarked = true)::integer,
    count(*) filter (
      where ump.state in ('wrong', 'recovering')
        and (ump.next_review_at is null or ump.next_review_at <= pg_catalog.now())
    )::integer,
    coalesce(sum(ump.times_attempted), 0)::integer,
    coalesce(sum(ump.times_correct), 0)::integer,
    v_study_sec,
    v_prep_completed,
    v_mocks_full,
    v_mocks_mini,
    v_last_mock_pct,
    v_best_mock_pct,
    v_mw,
    v_smock,
    v_arecent,
    v_readiness,
    v_job_streak,
    v_last_day,
    pg_catalog.now()
  from public.user_mcq_progress ump
  where ump.user_id = p_user_id
    and ump.exam_id = p_exam_id
  on conflict (user_id, exam_id) do update
    set seen_count                 = excluded.seen_count,
        correct1_count             = excluded.correct1_count,
        wrong_pool_count           = excluded.wrong_pool_count,
        mastered_count             = excluded.mastered_count,
        bookmarked_count           = excluded.bookmarked_count,
        due_review_count           = excluded.due_review_count,
        answers_total              = excluded.answers_total,
        answers_correct            = excluded.answers_correct,
        study_seconds              = excluded.study_seconds,
        prepare_sessions_completed = excluded.prepare_sessions_completed,
        mocks_full_completed       = excluded.mocks_full_completed,
        mocks_mini_completed       = excluded.mocks_mini_completed,
        last_mock_pct              = excluded.last_mock_pct,
        best_mock_pct              = excluded.best_mock_pct,
        mastery_weighted_pct       = excluded.mastery_weighted_pct,
        mock_avg_last3_pct         = excluded.mock_avg_last3_pct,
        recent_accuracy_pct        = excluded.recent_accuracy_pct,
        readiness_score            = excluded.readiness_score,
        job_streak_days            = excluded.job_streak_days,
        last_studied_day           = excluded.last_studied_day,
        updated_at                 = pg_catalog.now();
end;
$$;

-- ============================================================================
-- 7. Retroactive Progress Replayer for `(p_user_id, p_mcq_id)`
--    Replays every answered `session_items` row chronologically when an admin
--    fixes an MCQ answer key (`admin_fix_mcq_key`), preserving bookmarks & notes!
-- ============================================================================
create or replace function private.rebuild_mcq_progress_for_pair(
  p_user_id uuid,
  p_mcq_id  bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exam_id     integer;
  v_subject_id  integer;
  v_state       public.mcq_mastery_state := 'unseen';
  v_consec      integer := 0;
  v_next_rev    timestamptz := null;
  v_attempts    integer := 0;
  v_correct     integer := 0;
  v_wrong       integer := 0;
  v_seen_mock   boolean := false;
  v_first_seen  timestamptz := null;
  v_last_seen   timestamptz := null;
  r             record;
begin
  select m.exam_id, m.subject_id
    into v_exam_id, v_subject_id
    from public.mcqs m
   where m.id = p_mcq_id;

  if not found then return; end if;

  for r in
    select
      si.is_correct,
      si.confidence,
      si.answered_at,
      (qs.mode in ('mock_full', 'mock_mini')) as is_mock
    from public.session_items si
    join public.quiz_sessions qs on qs.id = si.session_id
    where si.user_id         = p_user_id
      and si.mcq_id          = p_mcq_id
      and si.selected_option is not null
      and si.answered_at     is not null
      and (qs.mode = 'prepare' or qs.submitted_at is not null)
    order by si.answered_at asc, si.seq_no asc
  loop
    v_attempts   := v_attempts + 1;
    v_correct    := v_correct + (case when r.is_correct then 1 else 0 end);
    v_wrong      := v_wrong   + (case when r.is_correct then 0 else 1 end);
    v_seen_mock  := v_seen_mock or r.is_mock;
    v_first_seen := coalesce(v_first_seen, r.answered_at);
    v_last_seen  := r.answered_at;

    select s.new_state, s.new_consec, s.next_review_at
      into v_state, v_consec, v_next_rev
      from private.compute_next_mcq_state(v_state, v_consec, r.is_correct, r.confidence, r.answered_at) s;
  end loop;

  if v_attempts > 0 then
    insert into public.user_mcq_progress (
      user_id, mcq_id, exam_id, subject_id,
      times_attempted, times_correct, times_wrong, consecutive_correct,
      state, seen_in_mock, first_seen_at, last_answered_at, next_review_at
    )
    values (
      p_user_id, p_mcq_id, v_exam_id, v_subject_id,
      v_attempts, v_correct, v_wrong, v_consec,
      v_state, v_seen_mock, v_first_seen, v_last_seen, v_next_rev
    )
    on conflict (user_id, mcq_id) do update
      set times_attempted     = excluded.times_attempted,
          times_correct       = excluded.times_correct,
          times_wrong         = excluded.times_wrong,
          consecutive_correct = excluded.consecutive_correct,
          state               = excluded.state,
          seen_in_mock        = excluded.seen_in_mock,
          first_seen_at       = excluded.first_seen_at,
          last_answered_at    = excluded.last_answered_at,
          next_review_at      = excluded.next_review_at,
          updated_at          = pg_catalog.now();
  end if;
end;
$$;

-- ============================================================================
-- 8. Shared Per-Job Progress Dashboard Builder (`private.build_job_progress`)
--    Single source of truth rendered on BOTH `/jobs/[slug]/progress` AND
--    Superadmin `/admin/users/[id]` Job Tabs (<50ms from indexed rollup tables).
-- ============================================================================
create or replace function private.build_job_progress(
  p_user_id uuid,
  p_exam_id integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_exam        record;
  v_enroll      record;
  v_stats       record;
  v_tz          text;
  v_today       date;
  v_eff_date    date;
  v_days_left   integer;
  v_unseen      integer;
  v_acc_7d      numeric(5,2);
  v_subjects    jsonb;
  v_mocks       jsonb;
  v_heatmap     jsonb;
  v_active_prep jsonb;
  v_band        text;
begin
  select
    x.id, x.slug, x.title, x.short_title, x.bps_scale, x.roll_prefix,
    x.total_mcqs, x.mock_total_questions, x.mock_duration_minutes,
    x.negative_marking_penalty, x.passing_percentage, x.official_test_date,
    ag.short_name as agency_short, ag.theme_accent
  into v_exam
  from public.exams x
  join public.agencies ag on ag.id = x.agency_id
  where x.id = p_exam_id;

  if not found then
    raise exception 'job_not_found' using errcode = 'P0002';
  end if;

  select *
    into v_enroll
    from public.user_exam_enrollments e
   where e.user_id = p_user_id
     and e.exam_id = p_exam_id;

  if not found then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  select *
    into v_stats
    from public.user_exam_stats ues
   where ues.user_id = p_user_id
     and ues.exam_id = p_exam_id;

  select p.timezone into v_tz from public.profiles p where p.id = p_user_id;
  v_today    := private.local_today(v_tz);
  v_eff_date := coalesce(v_enroll.test_date, v_exam.official_test_date);

  if v_eff_date is not null then
    v_days_left := (v_eff_date - v_today);
  end if;

  v_unseen := greatest(0, v_exam.total_mcqs - coalesce(v_stats.seen_count, 0));

  -- Readiness Band Label (`PRODUCT_RESEARCH_UX_SPEC.md` Â§7.3)
  v_band := case
    when coalesce(v_stats.answers_total, 0) < 20 then 'Unlocking (answer 20 MCQs)'
    when coalesce(v_stats.readiness_score, 0) >= greatest(80, v_enroll.target_score) then 'Exam ready'
    when coalesce(v_stats.readiness_score, 0) >= 65 then 'Almost ready'
    when coalesce(v_stats.readiness_score, 0) >= 40 then 'Building'
    else 'Getting started'
  end;

  -- Last 7 days accuracy for this job
  select coalesce(
    round(100.0 * sum(uda.correct_count) / nullif(sum(uda.answers_count), 0), 2),
    0
  )::numeric(5,2)
  into v_acc_7d
  from public.user_daily_activity uda
  where uda.user_id = p_user_id
    and uda.exam_id = p_exam_id
    and uda.day >= (v_today - 6);

  -- Subject Ledger (sorted weakest mastery first, weighted by syllabus importance)
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'subject_id',       s.id,
        'slug',             s.slug,
        'name',             s.name,
        'weight_label',     s.syllabus_weight_label,
        'weight_pct',       s.weight_pct,
        'mock_allocation',  s.mock_allocation,
        'total_mcqs',       s.question_count,
        'seen_count',       coalesce(uss.seen_count, 0),
        'unseen_count',     greatest(0, s.question_count - coalesce(uss.seen_count, 0)),
        'correct1_count',   coalesce(uss.correct1_count, 0),
        'wrong_pool_count', coalesce(uss.wrong_pool_count, 0),
        'mastered_count',   coalesce(uss.mastered_count, 0),
        'coverage_pct',     round(100.0 * coalesce(uss.seen_count, 0) / greatest(1, s.question_count), 1),
        'mastery_pct',      coalesce(uss.mastery_pct, 0),
        'accuracy_pct',     coalesce(uss.accuracy_pct, 0)
      )
      order by coalesce(uss.mastery_pct, 0) asc, s.weight_pct desc, s.display_order asc
    ),
    '[]'::jsonb
  )
  into v_subjects
  from public.subjects s
  left join public.user_subject_stats uss
    on uss.user_id    = p_user_id
   and uss.exam_id    = p_exam_id
   and uss.subject_id = s.id
  where s.exam_id   = p_exam_id
    and s.is_active = true;

  -- Mock Score Trend (chronological, up to last 25 mocks for chart)
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(m) order by m.created_at asc), '[]'::jsonb)
    into v_mocks
    from (
      select
        qa.id as attempt_id,
        qa.session_id,
        qa.mode,
        qa.title,
        qa.final_score,
        qa.max_score,
        qa.percentage,
        qa.correct,
        qa.wrong,
        qa.skipped,
        qa.duration_seconds,
        qa.created_at
      from public.quiz_attempts qa
      where qa.user_id = p_user_id
        and qa.exam_id = p_exam_id
        and qa.mode in ('mock_full', 'mock_mini')
      order by qa.created_at desc
      limit 25
    ) m;

  -- 12-Week (84-Day) Kashi Tile Activity Heatmap (PKT days)
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'day',           uda.day,
        'answers_count', uda.answers_count,
        'correct_count', uda.correct_count,
        'study_seconds', uda.study_seconds,
        'mocks',         uda.mocks_completed
      )
      order by uda.day asc
    ),
    '[]'::jsonb
  )
  into v_heatmap
  from public.user_daily_activity uda
  where uda.user_id = p_user_id
    and uda.exam_id = p_exam_id
    and uda.day >= (v_today - 83);

  -- Unfinished Prepare Session (powers the "Continue: Prepare (12/30 left)" card on Job Hub)
  select pg_catalog.jsonb_build_object(
    'session_id',      qs.id,
    'title',           qs.title,
    'total_questions', qs.total_questions,
    'answered_count',  (select count(*) from public.session_items si
                         where si.session_id = qs.id and si.selected_option is not null),
    'current_seq_no',  qs.current_seq_no,
    'started_at',      qs.started_at
  )
  into v_active_prep
  from public.quiz_sessions qs
  where qs.user_id = p_user_id
    and qs.exam_id = p_exam_id
    and qs.mode    = 'prepare'
    and qs.status  = 'active'
  order by qs.started_at desc
  limit 1;

  return pg_catalog.jsonb_build_object(
    'job', pg_catalog.jsonb_build_object(
      'exam_id',                  v_exam.id,
      'slug',                     v_exam.slug,
      'title',                    v_exam.title,
      'short_title',              v_exam.short_title,
      'bps_scale',                v_exam.bps_scale,
      'agency_short',             v_exam.agency_short,
      'theme_accent',             v_exam.theme_accent,
      'roll_number',              v_exam.roll_prefix || '-' || pg_catalog.lpad(v_enroll.roll_seq::text, 5, '0'),
      'total_mcqs',               v_exam.total_mcqs,
      'mock_total_questions',     v_exam.mock_total_questions,
      'mock_duration_minutes',    v_exam.mock_duration_minutes,
      'negative_marking_penalty', v_exam.negative_marking_penalty,
      'passing_percentage',       v_exam.passing_percentage
    ),
    'enrollment', pg_catalog.jsonb_build_object(
      'status',           v_enroll.status,
      'target_score',     v_enroll.target_score,
      'daily_goal_mcqs',  v_enroll.daily_goal_mcqs,
      'test_date',        v_eff_date,
      'days_left',        v_days_left,
      'daily_pace_needed', case
        when v_days_left is not null and v_days_left > 0 then ceil(v_unseen::numeric / v_days_left)::integer
        else null
      end,
      'prepare_defaults', v_enroll.prepare_defaults,
      'has_paid_pass',    private.has_paid_entitlement(p_user_id, p_exam_id)
    ),
    'readiness', pg_catalog.jsonb_build_object(
      'score',                coalesce(v_stats.readiness_score, 0),
      'band',                 v_band,
      'is_unlocked',          coalesce(v_stats.answers_total, 0) >= 20,
      'has_full_mock',        coalesce(v_stats.mocks_full_completed, 0) > 0,
      'formula_breakdown', pg_catalog.jsonb_build_object(
        'mastery_weighted_pct', coalesce(v_stats.mastery_weighted_pct, 0),
        'mock_avg_last3_pct',   v_stats.mock_avg_last3_pct,
        'recent_accuracy_pct',  coalesce(v_stats.recent_accuracy_pct, 0)
      )
    ),
    'coverage', pg_catalog.jsonb_build_object(
      'total_mcqs',       v_exam.total_mcqs,
      'seen_count',       coalesce(v_stats.seen_count, 0),
      'unseen_count',     v_unseen,
      'correct1_count',   coalesce(v_stats.correct1_count, 0),
      'wrong_pool_count', coalesce(v_stats.wrong_pool_count, 0),
      'mastered_count',   coalesce(v_stats.mastered_count, 0),
      'bookmarked_count', coalesce(v_stats.bookmarked_count, 0),
      'due_review_count', coalesce(v_stats.due_review_count, 0),
      'coverage_pct',     round(100.0 * coalesce(v_stats.seen_count, 0) / greatest(1, v_exam.total_mcqs), 1)
    ),
    'accuracy', pg_catalog.jsonb_build_object(
      'overall_pct', case
        when coalesce(v_stats.answers_total, 0) > 0 then
          round(100.0 * v_stats.answers_correct / v_stats.answers_total, 2)
        else 0
      end,
      'last_7d_pct',     v_acc_7d,
      'recent_200_pct',  coalesce(v_stats.recent_accuracy_pct, 0),
      'answers_total',   coalesce(v_stats.answers_total, 0),
      'answers_correct', coalesce(v_stats.answers_correct, 0)
    ),
    'activity', pg_catalog.jsonb_build_object(
      'job_streak_days',            coalesce(v_stats.job_streak_days, 0),
      'study_seconds',              coalesce(v_stats.study_seconds, 0),
      'prepare_sessions_completed', coalesce(v_stats.prepare_sessions_completed, 0),
      'mocks_full_completed',       coalesce(v_stats.mocks_full_completed, 0),
      'mocks_mini_completed',       coalesce(v_stats.mocks_mini_completed, 0),
      'last_mock_pct',              v_stats.last_mock_pct,
      'best_mock_pct',              v_stats.best_mock_pct,
      'today_answers',              coalesce((
        select uda.answers_count from public.user_daily_activity uda
         where uda.user_id = p_user_id and uda.exam_id = p_exam_id and uda.day = v_today
      ), 0),
      'heatmap_84d',                v_heatmap
    ),
    'subjects',              v_subjects,
    'mock_trend',            v_mocks,
    'active_prepare_session', v_active_prep
  );
end;
$$;

commit;


-- >>> 0008_candidate_rpcs.sql
-- ============================================================================
-- 0008_candidate_rpcs.sql
-- Purpose: Candidate-facing `SECURITY DEFINER` RPCs (`search_path = ''`):
--          - Public SEO Sample Preview (`get_public_job_samples`, capped at 10)
--          - Job Enrollment & "My Jobs" Deck (`enroll_in_job`, `get_my_jobs`)
--          - Per-Job Progress Dashboard (`get_job_progress`)
--          - Prepare Mode (`get_prepare_pool_counts`, `create_prepare_session`,
--            `check_prepare_answer`, `finish_prepare_session`)
--          - Mock Test Mode (`create_mock_session`, `save_mock_draft`,
--            `submit_mock_session` via shared `private.grade_mock_session`)
--          - Session Resume & Post-Submit Review (`get_session_state`, `get_session_review`)
--          - Secondary Bank Search, Bookmarks, Notes, Reports, Job Reset & Data Export
-- ============================================================================

begin;

-- ============================================================================
-- 1. Public SEO Sample Preview (`anon` + `authenticated`, strictly capped to 10)
-- ============================================================================
create or replace function public.get_public_job_samples(p_exam_slug text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exam_id integer;
  v_actor   text := coalesce((select auth.uid())::text, 'anon');
  v_items   jsonb;
begin
  perform private.check_rate_limit(v_actor, 'public_samples', 60, 30);

  select x.id into v_exam_id
    from public.exams x
   where x.slug = pg_catalog.btrim(coalesce(p_exam_slug, ''))
     and x.is_published = true;

  if not found then
    return '[]'::jsonb;
  end if;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(q)), '[]'::jsonb)
    into v_items
    from (
      select
        m.id as mcq_id,
        s.name as subject_name,
        m.question,
        m.question_urdu,
        private.render_mcq_options(
          array['A','B','C','D']::char(1)[],
          m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
        ) as options,
        m.correct_option,
        m.correct_answer,
        m.explanation_why_md,
        m.explanation_extra_md
      from public.mcqs m
      join public.subjects s on s.id = m.subject_id and s.exam_id = m.exam_id
      where m.exam_id   = v_exam_id
        and m.status    = 'verified'
        and m.is_canary = false
        and pg_catalog.btrim(m.option_c) <> ''
        and pg_catalog.btrim(m.option_d) <> ''
      order by m.is_public_sample desc, s.display_order asc, m.subject_seq asc
      limit 10
    ) q;

  return v_items;
end;
$$;

-- ============================================================================
-- 2. Job Enrollment & "My Jobs" Admit-Card Deck
-- ============================================================================
create or replace function public.enroll_in_job(
  p_exam_id      integer,
  p_test_date    date default null,
  p_target_score integer default 80
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_exam       record;
  v_enroll     record;
  v_active_cnt integer;
begin
  if v_uid is null or not private.is_active_account() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select x.id, x.slug, x.title, x.short_title, x.roll_prefix, x.is_published
    into v_exam
    from public.exams x
   where x.id = p_exam_id
     and x.is_published = true;

  if not found then
    raise exception 'job_not_found_or_unpublished' using errcode = 'P0002';
  end if;

  -- Free plan check: allow 1 active job unless user holds an active paid pass on any job / all_access
  select count(*)::integer
    into v_active_cnt
    from public.user_exam_enrollments e
   where e.user_id = v_uid
     and e.status  = 'active'
     and e.exam_id <> p_exam_id;

  if v_active_cnt >= 1 and not exists (
    select 1 from public.entitlements ent
     where ent.user_id = v_uid
       and ent.status  = 'active'
       and pg_catalog.now() between ent.valid_from and ent.valid_until
  ) then
    raise exception 'free_plan_job_limit: archive your current job or upgrade to enroll in multiple active jobs'
      using errcode = 'P0001';
  end if;

  insert into public.user_exam_enrollments (user_id, exam_id, test_date, target_score, status, last_active_at)
  values (
    v_uid,
    p_exam_id,
    p_test_date,
    least(100, greatest(33, coalesce(p_target_score, 80))),
    'active',
    pg_catalog.now()
  )
  on conflict (user_id, exam_id) do update
    set status         = 'active',
        test_date      = coalesce(excluded.test_date, public.user_exam_enrollments.test_date),
        target_score   = coalesce(excluded.target_score, public.user_exam_enrollments.target_score),
        last_active_at = pg_catalog.now(),
        updated_at     = pg_catalog.now()
  returning * into v_enroll;

  update public.profiles
     set active_exam_id = p_exam_id
   where id = v_uid;

  return pg_catalog.jsonb_build_object(
    'exam_id',      v_exam.id,
    'slug',         v_exam.slug,
    'title',        v_exam.title,
    'roll_number',  v_exam.roll_prefix || '-' || pg_catalog.lpad(v_enroll.roll_seq::text, 5, '0'),
    'status',       v_enroll.status,
    'target_score', v_enroll.target_score,
    'test_date',    v_enroll.test_date
  );
end;
$$;

create or replace function public.get_my_jobs()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_tz    text;
  v_today date;
  v_res   jsonb;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select p.timezone into v_tz from public.profiles p where p.id = v_uid;
  v_today := private.local_today(v_tz);

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'exam_id',          x.id,
        'slug',             x.slug,
        'title',            x.title,
        'short_title',      x.short_title,
        'bps_scale',        x.bps_scale,
        'agency_short',     ag.short_name,
        'theme_accent',     ag.theme_accent,
        'roll_number',      x.roll_prefix || '-' || pg_catalog.lpad(e.roll_seq::text, 5, '0'),
        'status',           e.status,
        'target_score',     e.target_score,
        'test_date',        coalesce(e.test_date, x.official_test_date),
        'days_left',        case
                              when coalesce(e.test_date, x.official_test_date) is not null
                              then (coalesce(e.test_date, x.official_test_date) - v_today)
                              else null
                            end,
        'total_mcqs',       x.total_mcqs,
        'seen_count',       coalesce(ues.seen_count, 0),
        'wrong_pool_count', coalesce(ues.wrong_pool_count, 0),
        'due_review_count', coalesce(ues.due_review_count, 0),
        'readiness_score',  coalesce(ues.readiness_score, 0),
        'last_mock_pct',    ues.last_mock_pct,
        'job_streak_days',  coalesce(ues.job_streak_days, 0),
        'last_active_at',   e.last_active_at,
        'has_paid_pass',    private.has_paid_entitlement(v_uid, x.id)
      )
      order by (e.status = 'active') desc, e.last_active_at desc
    ),
    '[]'::jsonb
  )
  into v_res
  from public.user_exam_enrollments e
  join public.exams x on x.id = e.exam_id
  join public.agencies ag on ag.id = x.agency_id
  left join public.user_exam_stats ues
    on ues.user_id = e.user_id and ues.exam_id = e.exam_id
  where e.user_id = v_uid;

  return v_res;
end;
$$;

-- ============================================================================
-- 3. Per-Job Progress Dashboard (`get_job_progress`)
-- ============================================================================
create or replace function public.get_job_progress(p_exam_id integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  return private.build_job_progress(v_uid, p_exam_id);
end;
$$;

-- ============================================================================
-- 4. Prepare Mode â€” Live Pool Counts & Session Generator
-- ============================================================================
create or replace function public.get_prepare_pool_counts(
  p_exam_id     integer,
  p_subject_ids integer[] default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_filter boolean := (p_subject_ids is not null and cardinality(p_subject_ids) > 0);
  v_res    jsonb;
begin
  if v_uid is null or not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  -- Validate that every supplied subject belongs strictly to `p_exam_id`
  if v_filter and exists (
    select 1
      from unnest(p_subject_ids) as sid
     where not exists (
       select 1 from public.subjects s where s.id = sid and s.exam_id = p_exam_id and s.is_active = true
     )
  ) then
    raise exception 'invalid_subject_for_job' using errcode = '22023';
  end if;

  select pg_catalog.jsonb_build_object(
    'total',      count(*)::integer,
    'unseen',     count(*) filter (where coalesce(ump.state, 'unseen') = 'unseen')::integer,
    'wrong',      count(*) filter (where ump.state in ('wrong', 'recovering'))::integer,
    'due_today',  count(*) filter (
                    where ump.state in ('wrong', 'recovering')
                      and (ump.next_review_at is null or ump.next_review_at <= pg_catalog.now())
                  )::integer,
    'correct1',   count(*) filter (where ump.state = 'correct1')::integer,
    'mastered',   count(*) filter (where ump.state = 'mastered')::integer,
    'bookmarked', count(*) filter (where ump.bookmarked = true)::integer,
    'mix_available', count(*) filter (
                    where coalesce(ump.state, 'unseen') = 'unseen'
                       or ump.state in ('wrong', 'recovering')
                  )::integer
  )
  into v_res
  from public.mcqs m
  left join public.user_mcq_progress ump
    on ump.user_id = v_uid
   and ump.mcq_id  = m.id
  where m.exam_id   = p_exam_id
    and m.status    = 'verified'
    and m.is_canary = false
    and (not v_filter or m.subject_id = any(p_subject_ids));

  return v_res;
end;
$$;

create or replace function public.create_prepare_session(
  p_exam_id           integer,
  p_config            jsonb default '{}'::jsonb,
  p_remember_defaults boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid              uuid := (select auth.uid());
  v_exam             record;
  v_tz               text;
  v_today            date;
  v_today_prep       integer := 0;
  v_is_paid          boolean;
  v_pool             text := pg_catalog.lower(coalesce(p_config ->> 'pool', 'mix'));
  v_mix_ratio        numeric(4,2) := coalesce((p_config ->> 'mix_ratio')::numeric, 0.70);
  v_inc_bookmarked   boolean := coalesce((p_config ->> 'include_bookmarked')::boolean, false);
  v_fill_fallback    boolean := coalesce((p_config ->> 'fill_fallback')::boolean, true);
  v_req_count        integer := coalesce((p_config ->> 'count')::integer, 20);
  v_time_mode        text := pg_catalog.lower(coalesce(p_config ->> 'time_mode', 'exam'));
  v_custom_min       integer := coalesce((p_config ->> 'custom_minutes')::integer, 20);
  v_pause_on_reveal  boolean := coalesce((p_config ->> 'pause_on_reveal')::boolean, true);
  v_reveal_at_end    boolean := coalesce((p_config ->> 'reveal_at_end')::boolean, false);
  v_subject_ids      integer[];
  v_has_subj_filter  boolean := false;
  v_target_wrong     integer := 0;
  v_target_unseen    integer := 0;
  v_pace_sec         numeric(8,2);
  v_time_limit_sec   integer := null;
  v_expires_at       timestamptz := null;
  v_actual_count     integer := 0;
  v_session_id       uuid;
  v_title            text;
  v_clean_cfg        jsonb;
  v_questions        jsonb;
begin
  if v_uid is null or not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  perform private.check_rate_limit(v_uid::text, 'create_session', 3600, 30);

  if v_pool not in ('mix', 'unseen', 'wrong', 'revision') then
    raise exception 'invalid_pool_mode' using errcode = '22023';
  end if;
  if v_time_mode not in ('none', 'relaxed', 'exam', 'speed', 'custom') then
    raise exception 'invalid_time_mode' using errcode = '22023';
  end if;

  v_mix_ratio := least(0.95, greatest(0.05, v_mix_ratio));
  v_req_count := least(200, greatest(1, v_req_count));

  select * into v_exam from public.exams x where x.id = p_exam_id;

  -- Check free daily Prepare quota if candidate does not have a paid pass
  v_is_paid := private.has_paid_entitlement(v_uid, p_exam_id);
  if not v_is_paid and v_exam.free_daily_mcq_limit > 0 then
    select p.timezone into v_tz from public.profiles p where p.id = v_uid;
    v_today := private.local_today(v_tz);
    select coalesce(uda.prepare_answers, 0)
      into v_today_prep
      from public.user_daily_activity uda
     where uda.user_id = v_uid and uda.exam_id = p_exam_id and uda.day = v_today;

    if v_today_prep >= v_exam.free_daily_mcq_limit then
      raise exception 'free_daily_limit_reached: you have completed your % free Prepare MCQs today', v_exam.free_daily_mcq_limit
        using errcode = 'P0001';
    end if;
    v_req_count := least(v_req_count, v_exam.free_daily_mcq_limit - v_today_prep);
  end if;

  -- Parse optional `subject_ids` JSON array and validate job ownership
  if jsonb_typeof(p_config -> 'subject_ids') = 'array' then
    select array_agg((elem)::integer)
      into v_subject_ids
      from jsonb_array_elements_text(p_config -> 'subject_ids') as elem;
    v_has_subj_filter := (v_subject_ids is not null and cardinality(v_subject_ids) > 0);
  end if;

  if v_has_subj_filter and exists (
    select 1
      from unnest(v_subject_ids) as sid
     where not exists (
       select 1 from public.subjects s where s.id = sid and s.exam_id = p_exam_id and s.is_active = true
     )
  ) then
    raise exception 'invalid_subject_for_job' using errcode = '22023';
  end if;

  -- Compute target split between Wrong (`W`) and Unseen (`U`) per Â§7.2
  if v_pool = 'unseen' then
    v_target_wrong  := 0;
    v_target_unseen := v_req_count;
  elsif v_pool = 'wrong' then
    v_target_wrong  := v_req_count;
    v_target_unseen := 0;
  elsif v_pool = 'mix' then
    v_target_wrong  := ceil(v_req_count * (1.0 - v_mix_ratio))::integer;
    v_target_unseen := greatest(0, v_req_count - v_target_wrong);
  end if;

  v_session_id := gen_random_uuid();
  v_title := case v_pool
    when 'mix'      then 'Prepare Â· Mix'
    when 'unseen'   then 'Prepare Â· Unseen'
    when 'wrong'    then 'Prepare Â· Mistake Recovery'
    when 'revision' then 'Prepare Â· Full Revision'
  end;

  -- Create a temporary selection table scoped to this transaction
  create temp table if not exists _picked_prepare_mcqs (
    mcq_id     bigint primary key,
    subject_id integer not null,
    opt_a      text not null,
    opt_b      text not null,
    opt_c      text not null,
    opt_d      text not null,
    opt_e      text not null
  ) on commit drop;
  truncate table _picked_prepare_mcqs;

  if v_pool = 'revision' then
    insert into _picked_prepare_mcqs (mcq_id, subject_id, opt_a, opt_b, opt_c, opt_d, opt_e)
    select m.id, m.subject_id, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
      from public.mcqs m
      left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
     where m.exam_id   = p_exam_id
       and m.status    = 'verified'
       and m.is_canary = false
       and (not v_has_subj_filter or m.subject_id = any(v_subject_ids))
     order by
       (case when v_inc_bookmarked and coalesce(ump.bookmarked, false) then 0 else 1 end),
       pg_catalog.random()
     limit v_req_count;
  else
    -- Step A: Pick from Wrong Pool (`due` first -> oldest wrong -> highest `times_wrong`)
    if v_target_wrong > 0 then
      insert into _picked_prepare_mcqs (mcq_id, subject_id, opt_a, opt_b, opt_c, opt_d, opt_e)
      select m.id, m.subject_id, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
        from public.mcqs m
        join public.user_mcq_progress ump
          on ump.user_id = v_uid and ump.mcq_id = m.id
       where m.exam_id   = p_exam_id
         and m.status    = 'verified'
         and m.is_canary = false
         and (not v_has_subj_filter or m.subject_id = any(v_subject_ids))
         and (
           ump.state in ('wrong', 'recovering')
           or (v_inc_bookmarked and ump.bookmarked = true)
         )
       order by
         (case when ump.next_review_at is null or ump.next_review_at <= pg_catalog.now() then 0 else 1 end),
         ump.last_answered_at asc nulls first,
         ump.times_wrong desc,
         pg_catalog.random()
       limit v_target_wrong;
    end if;

    -- Step B: Pick from Unseen Pool proportionally to syllabus subject weight!
    -- Each unseen item gets `row_number() / subject_weight` so higher-weight subjects contribute proportionally.
    insert into _picked_prepare_mcqs (mcq_id, subject_id, opt_a, opt_b, opt_c, opt_d, opt_e)
    with unseen_ranked as (
      select
        m.id,
        m.subject_id,
        m.option_a, m.option_b, m.option_c, m.option_d, m.option_e,
        (row_number() over (partition by m.subject_id order by
          (case when v_inc_bookmarked and coalesce(ump.bookmarked, false) then 0 else 1 end),
          pg_catalog.random()
        ))::numeric / greatest(1.0, coalesce(nullif(s.weight_pct, 0), nullif(s.mock_allocation::numeric, 0), 10.0)) as weighted_slot
      from public.mcqs m
      join public.subjects s on s.id = m.subject_id and s.exam_id = m.exam_id
      left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
      where m.exam_id   = p_exam_id
        and m.status    = 'verified'
        and m.is_canary = false
        and (not v_has_subj_filter or m.subject_id = any(v_subject_ids))
        and coalesce(ump.state, 'unseen') = 'unseen'
        and not exists (select 1 from _picked_prepare_mcqs p where p.mcq_id = m.id)
    )
    select ur.id, ur.subject_id, ur.option_a, ur.option_b, ur.option_c, ur.option_d, ur.option_e
      from unseen_ranked ur
     order by ur.weighted_slot asc, pg_catalog.random()
     limit greatest(
       0,
       case
         when v_fill_fallback then v_req_count - (select count(*)::integer from _picked_prepare_mcqs)
         else v_target_unseen
       end
     );

    -- Step C: If `v_fill_fallback` is true and we are still short (e.g. Unseen exhausted), top up from remaining Wrong/Recovering/Correct1
    if v_fill_fallback and (select count(*) from _picked_prepare_mcqs) < v_req_count then
      insert into _picked_prepare_mcqs (mcq_id, subject_id, opt_a, opt_b, opt_c, opt_d, opt_e)
      select m.id, m.subject_id, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
        from public.mcqs m
        left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
       where m.exam_id   = p_exam_id
         and m.status    = 'verified'
         and m.is_canary = false
         and (not v_has_subj_filter or m.subject_id = any(v_subject_ids))
         and not exists (select 1 from _picked_prepare_mcqs p where p.mcq_id = m.id)
       order by
         (case coalesce(ump.state, 'unseen')
           when 'wrong'      then 1
           when 'recovering' then 2
           when 'unseen'     then 3
           when 'correct1'   then 4
           else 5
         end),
         pg_catalog.random()
       limit (v_req_count - (select count(*)::integer from _picked_prepare_mcqs));
    end if;
  end if;

  select count(*)::integer into v_actual_count from _picked_prepare_mcqs;
  if v_actual_count = 0 then
    raise exception 'no_questions_available_for_selected_filters' using errcode = 'P0002';
  end if;

  -- Compute exact timer budget from official exam pace (`PRODUCT_RESEARCH_UX_SPEC.md` Â§6.3.1)
  v_pace_sec := (v_exam.mock_duration_minutes * 60.0) / greatest(1, v_exam.mock_total_questions);
  v_time_limit_sec := case v_time_mode
    when 'none'    then null
    when 'relaxed' then greatest(60, round(v_actual_count * v_pace_sec * 1.50)::integer)
    when 'exam'    then greatest(60, round(v_actual_count * v_pace_sec * 1.00)::integer)
    when 'speed'   then greatest(30, round(v_actual_count * v_pace_sec * 0.75)::integer)
    when 'custom'  then (least(300, greatest(1, v_custom_min)) * 60)
  end;

  if v_time_limit_sec is not null then
    if v_pause_on_reveal then
      -- Thinking-time timer pauses on explanations; keep session resumable for 24 hours
      v_expires_at := pg_catalog.now() + interval '24 hours';
    else
      v_expires_at := pg_catalog.now() + make_interval(secs => v_time_limit_sec);
    end if;
  end if;

  v_clean_cfg := pg_catalog.jsonb_build_object(
    'pool',               v_pool,
    'mix_ratio',          v_mix_ratio,
    'include_bookmarked', v_inc_bookmarked,
    'fill_fallback',      v_fill_fallback,
    'subject_ids',        coalesce(to_jsonb(v_subject_ids), '[]'::jsonb),
    'requested_count',    v_req_count,
    'actual_count',       v_actual_count,
    'time_mode',          v_time_mode,
    'pause_on_reveal',    v_pause_on_reveal,
    'reveal_at_end',      v_reveal_at_end
  );

  insert into public.quiz_sessions (
    id, user_id, exam_id, mode, status, title, config,
    total_questions, marks_per_correct, negative_marking, penalty_per_wrong,
    time_limit_seconds, started_at, last_saved_at, expires_at
  )
  values (
    v_session_id, v_uid, p_exam_id, 'prepare', 'active', v_title, v_clean_cfg,
    v_actual_count, v_exam.marks_per_correct, false, 0.00,
    v_time_limit_sec, pg_catalog.now(), pg_catalog.now(), v_expires_at
  );

  -- Interleave subjects (`row_number() over (partition by subject_id order by random())`)
  -- so candidate never gets monotonous subject blocks!
  insert into public.session_items (
    session_id, user_id, exam_id, seq_no, mcq_id, subject_id, option_layout
  )
  select
    v_session_id,
    v_uid,
    p_exam_id,
    row_number() over (order by interleaved.subj_slot asc, interleaved.tie_rand asc)::integer as seq_no,
    interleaved.mcq_id,
    interleaved.subject_id,
    private.build_option_layout(interleaved.opt_a, interleaved.opt_b, interleaved.opt_c, interleaved.opt_d, interleaved.opt_e)
  from (
    select
      p.*,
      row_number() over (partition by p.subject_id order by pg_catalog.random()) as subj_slot,
      pg_catalog.random() as tie_rand
    from _picked_prepare_mcqs p
  ) interleaved;

  if p_remember_defaults then
    update public.user_exam_enrollments
       set prepare_defaults = pg_catalog.jsonb_build_object(
             'pool',               v_pool,
             'mix_ratio',          v_mix_ratio,
             'include_bookmarked', v_inc_bookmarked,
             'count',              v_req_count,
             'time_mode',          v_time_mode,
             'custom_minutes',     v_custom_min,
             'pause_on_reveal',    v_pause_on_reveal,
             'reveal_at_end',      v_reveal_at_end
           )
     where user_id = v_uid and exam_id = p_exam_id;
  end if;

  -- Return sanitized question deck (ZERO answer keys or explanations!)
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'seq_no',        si.seq_no,
        'mcq_id',        m.id,
        'subject_id',    s.id,
        'subject_name',  s.name,
        'question',      m.question,
        'question_urdu', m.question_urdu,
        'options',       private.render_mcq_options(si.option_layout, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e),
        'bookmarked',    coalesce(ump.bookmarked, false),
        'user_note',     coalesce(ump.user_note, '')
      )
      order by si.seq_no asc
    ),
    '[]'::jsonb
  )
  into v_questions
  from public.session_items si
  join public.mcqs m on m.id = si.mcq_id
  join public.subjects s on s.id = si.subject_id
  left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
  where si.session_id = v_session_id;

  return pg_catalog.jsonb_build_object(
    'session_id',         v_session_id,
    'exam_id',            p_exam_id,
    'mode',               'prepare',
    'title',              v_title,
    'config',             v_clean_cfg,
    'total_questions',    v_actual_count,
    'time_limit_seconds', v_time_limit_sec,
    'expires_at',         v_expires_at,
    'questions',          v_questions
  );
end;
$$;

-- ============================================================================
-- 5. Prepare Mode â€” Instant Answer Check (`check_prepare_answer`) & Finish
-- ============================================================================
create or replace function public.check_prepare_answer(
  p_session_id      uuid,
  p_seq_no          integer,
  p_selected_option char(1),
  p_time_spent_ms   integer default 0,
  p_confidence      public.answer_confidence default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid           uuid := (select auth.uid());
  v_sess          record;
  v_item          record;
  v_mcq           record;
  v_is_correct    boolean;
  v_prev_state    public.mcq_mastery_state;
  v_curr_state    public.mcq_mastery_state;
  v_reveal_at_end boolean;
  v_pause_reveal  boolean;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  perform private.check_rate_limit(v_uid::text, 'check_answer', 60, 120);

  select * into v_sess
    from public.quiz_sessions qs
   where qs.id      = p_session_id
     and qs.user_id = v_uid
     for update;

  if not found then
    raise exception 'session_not_found' using errcode = '42501';
  end if;
  if v_sess.mode <> 'prepare' then
    raise exception 'wrong_session_mode: check_prepare_answer is only allowed in prepare mode' using errcode = '22023';
  end if;
  if v_sess.status <> 'active' then
    raise exception 'session_not_active' using errcode = '22023';
  end if;

  v_pause_reveal  := coalesce((v_sess.config ->> 'pause_on_reveal')::boolean, true);
  v_reveal_at_end := coalesce((v_sess.config ->> 'reveal_at_end')::boolean, false);

  if not v_pause_reveal and v_sess.expires_at is not null and pg_catalog.now() > (v_sess.expires_at + interval '15 seconds') then
    raise exception 'prepare_session_time_expired' using errcode = '22023';
  end if;

  select * into v_item
    from public.session_items si
   where si.session_id = p_session_id
     and si.seq_no     = p_seq_no
     for update;

  if not found then
    raise exception 'question_seq_not_found' using errcode = 'P0002';
  end if;

  select * into v_mcq from public.mcqs m where m.id = v_item.mcq_id;

  -- Idempotent return if this question in this session was already answered
  if v_item.selected_option is not null then
    if v_reveal_at_end then
      return pg_catalog.jsonb_build_object(
        'already_answered', true,
        'seq_no',           p_seq_no,
        'selected_option',  v_item.selected_option,
        'revealed',         false
      );
    end if;

    return pg_catalog.jsonb_build_object(
      'already_answered',     true,
      'seq_no',               p_seq_no,
      'selected_option',      v_item.selected_option,
      'is_correct',           v_item.is_correct,
      'correct_option',       v_mcq.correct_option,
      'correct_answer',       v_mcq.correct_answer,
      'explanation_why_md',   v_mcq.explanation_why_md,
      'explanation_extra_md', v_mcq.explanation_extra_md,
      'source_label',         v_mcq.source_label,
      'revealed',             true
    );
  end if;

  if p_selected_option is null or not (p_selected_option = any(v_item.option_layout)) then
    raise exception 'invalid_option_selection' using errcode = '22023';
  end if;

  v_is_correct := (p_selected_option = v_mcq.correct_option);

  update public.session_items
     set selected_option       = p_selected_option,
         first_selected_option = p_selected_option,
         is_correct            = v_is_correct,
         confidence            = p_confidence,
         time_spent_ms         = least(300000, greatest(0, coalesce(p_time_spent_ms, 0))),
         answered_at           = pg_catalog.now()
   where session_id = p_session_id
     and seq_no     = p_seq_no;

  update public.quiz_sessions
     set active_seconds = active_seconds + least(300, greatest(0, coalesce(p_time_spent_ms, 0) / 1000)),
         current_seq_no = least(total_questions, p_seq_no + 1),
         last_saved_at  = pg_catalog.now()
   where id = p_session_id;

  select p.prev_state, p.curr_state
    into v_prev_state, v_curr_state
    from private.apply_answer_to_progress(
      v_uid, v_sess.exam_id, v_item.subject_id, v_item.mcq_id,
      v_is_correct, p_confidence, false, p_time_spent_ms, pg_catalog.now()
    ) p;

  perform private.recompute_user_exam_stats(v_uid, v_sess.exam_id);

  if v_reveal_at_end then
    return pg_catalog.jsonb_build_object(
      'seq_no',          p_seq_no,
      'selected_option', p_selected_option,
      'revealed',        false
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'seq_no',               p_seq_no,
    'selected_option',      p_selected_option,
    'is_correct',           v_is_correct,
    'correct_option',       v_mcq.correct_option,
    'correct_answer',       v_mcq.correct_answer,
    'explanation_why_md',   v_mcq.explanation_why_md,
    'explanation_extra_md', v_mcq.explanation_extra_md,
    'source_label',         v_mcq.source_label,
    'prev_state',           v_prev_state,
    'new_state',            v_curr_state,
    'newly_mastered',       (v_prev_state <> 'mastered' and v_curr_state = 'mastered'),
    'revealed',             true
  );
end;
$$;

create or replace function public.finish_prepare_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_sess       record;
  v_exam       record;
  v_attempted  integer;
  v_correct    integer;
  v_wrong      integer;
  v_skipped    integer;
  v_mastered   integer;
  v_duration   integer;
  v_pct        numeric(5,2);
  v_attempt_id bigint;
  v_by_subj    jsonb;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_sess
    from public.quiz_sessions qs
   where qs.id = p_session_id and qs.user_id = v_uid
     for update;

  if not found or v_sess.mode <> 'prepare' then
    raise exception 'prepare_session_not_found' using errcode = '42501';
  end if;

  select * into v_exam from public.exams x where x.id = v_sess.exam_id;

  select
    count(*) filter (where si.selected_option is not null)::integer,
    count(*) filter (where si.is_correct = true)::integer,
    count(*) filter (where si.is_correct = false)::integer,
    count(*) filter (where si.selected_option is null)::integer,
    coalesce(sum(si.time_spent_ms) / 1000, 0)::integer
  into v_attempted, v_correct, v_wrong, v_skipped, v_duration
  from public.session_items si
  where si.session_id = p_session_id;

  if v_duration = 0 then
    v_duration := greatest(1, v_sess.active_seconds);
  end if;

  select count(*)::integer
    into v_mastered
    from public.session_items si
    join public.user_mcq_progress ump
      on ump.user_id = v_uid and ump.mcq_id = si.mcq_id
   where si.session_id = p_session_id
     and si.is_correct = true
     and ump.state     = 'mastered';

  v_pct := round(100.0 * v_correct / greatest(1, v_sess.total_questions), 2);

  if v_sess.status = 'active' then
    update public.quiz_sessions
       set status       = 'completed',
           submitted_at = pg_catalog.now(),
           last_saved_at = pg_catalog.now()
     where id = p_session_id;

    insert into public.quiz_attempts (
      session_id, user_id, exam_id, mode, title,
      total_questions, attempted, correct, wrong, skipped,
      marks_per_correct, negative_marking, penalty_per_wrong,
      raw_score, negative_deduction, final_score, max_score, percentage,
      duration_seconds, was_auto_submitted, newly_mastered, added_to_wrong
    )
    values (
      p_session_id, v_uid, v_sess.exam_id, 'prepare', v_sess.title,
      v_sess.total_questions, v_attempted, v_correct, v_wrong, v_skipped,
      v_sess.marks_per_correct, false, 0.00,
      v_correct * v_sess.marks_per_correct, 0.00,
      v_correct * v_sess.marks_per_correct,
      v_sess.total_questions * v_sess.marks_per_correct,
      v_pct, v_duration, false, v_mastered, v_wrong
    )
    on conflict (session_id) do update
      set attempted = excluded.attempted
    returning id into v_attempt_id;

    perform private.recompute_user_exam_stats(v_uid, v_sess.exam_id);
  else
    select qa.id into v_attempt_id from public.quiz_attempts qa where qa.session_id = p_session_id;
  end if;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'subject_id',   s.id,
        'subject_name', s.name,
        'total',        count(*)::integer,
        'correct',      count(*) filter (where si.is_correct = true)::integer,
        'wrong',        count(*) filter (where si.is_correct = false)::integer,
        'skipped',      count(*) filter (where si.selected_option is null)::integer
      )
      order by s.display_order asc
    ),
    '[]'::jsonb
  )
  into v_by_subj
  from public.session_items si
  join public.subjects s on s.id = si.subject_id
  where si.session_id = p_session_id
  group by s.id, s.name, s.display_order;

  return pg_catalog.jsonb_build_object(
    'attempt_id',          v_attempt_id,
    'session_id',          p_session_id,
    'total_questions',     v_sess.total_questions,
    'attempted',           v_attempted,
    'correct',             v_correct,
    'wrong',               v_wrong,
    'skipped',             v_skipped,
    'percentage',          v_pct,
    'duration_seconds',    v_duration,
    'avg_sec_per_answered', case when v_attempted > 0 then round(v_duration::numeric / v_attempted, 1) else 0 end,
    'exam_pace_sec',       round((v_exam.mock_duration_minutes * 60.0) / greatest(1, v_exam.mock_total_questions), 1),
    'newly_mastered',      v_mastered,
    'added_to_wrong',      v_wrong,
    'by_subject',          v_by_subj
  );
end;
$$;

-- ============================================================================
-- 6. Mock Test Mode â€” Session Creation, Draft Autosave & Atomic Server Grading
-- ============================================================================
create or replace function public.create_mock_session(
  p_exam_id integer,
  p_kind    text default 'full' -- 'full' | 'mini_50' | 'mini_25'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid            uuid := (select auth.uid());
  v_exam           record;
  v_mode           public.session_mode;
  v_target_total   integer;
  v_scale          numeric(6,4);
  v_duration_sec   integer;
  v_expires_at     timestamptz;
  v_actual_count   integer;
  v_session_id     uuid;
  v_mock_num       integer;
  v_title          text;
  v_questions      jsonb;
begin
  if v_uid is null or not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  perform private.check_rate_limit(v_uid::text, 'create_mock', 3600, 10);

  select * into v_exam from public.exams x where x.id = p_exam_id;

  if p_kind = 'full' then
    v_mode         := 'mock_full';
    v_target_total := v_exam.mock_total_questions;
  elsif p_kind = 'mini_50' then
    v_mode         := 'mock_mini';
    v_target_total := least(50, v_exam.mock_total_questions);
  elsif p_kind = 'mini_25' then
    v_mode         := 'mock_mini';
    v_target_total := least(25, v_exam.mock_total_questions);
  else
    raise exception 'invalid_mock_kind: expected full, mini_50, or mini_25' using errcode = '22023';
  end if;

  -- Enforce free Full Mock limit if user lacks paid entitlement
  if v_mode = 'mock_full' and not private.has_paid_entitlement(v_uid, p_exam_id) and v_exam.free_mock_limit > 0 then
    if (
      select count(*)::integer from public.quiz_attempts qa
       where qa.user_id = v_uid and qa.exam_id = p_exam_id and qa.mode = 'mock_full'
    ) >= v_exam.free_mock_limit then
      raise exception 'free_mock_limit_reached: upgrade to Job Pass for unlimited Full Mock simulations'
        using errcode = 'P0001';
    end if;
  end if;

  v_scale := v_target_total::numeric / greatest(1, v_exam.mock_total_questions);

  create temp table if not exists _picked_mock_mcqs (
    mcq_id        bigint primary key,
    subject_id    integer not null,
    subject_order integer not null,
    opt_a         text not null,
    opt_b         text not null,
    opt_c         text not null,
    opt_d         text not null,
    opt_e         text not null
  ) on commit drop;
  truncate table _picked_mock_mcqs;

  -- Step A: Allocate per-subject quotas proportionally & pick fresh unseen-in-mock questions first!
  insert into _picked_mock_mcqs (mcq_id, subject_id, subject_order, opt_a, opt_b, opt_c, opt_d, opt_e)
  with subj_quotas as (
    select
      s.id as subject_id,
      s.display_order,
      greatest(
        1,
        round(
          v_target_total * (
            case
              when sum(s.mock_allocation) over () > 0 then s.mock_allocation::numeric / sum(s.mock_allocation) over ()
              when sum(s.weight_pct) over () > 0      then s.weight_pct::numeric / sum(s.weight_pct) over ()
              else s.question_count::numeric / greatest(1, sum(s.question_count) over ())
            end
          )
        )::integer
      ) as quota
    from public.subjects s
    where s.exam_id = p_exam_id and s.is_active = true and s.question_count > 0
  ),
  ranked as (
    select
      m.id as mcq_id,
      m.subject_id,
      sq.display_order,
      sq.quota,
      m.option_a, m.option_b, m.option_c, m.option_d, m.option_e,
      row_number() over (
        partition by m.subject_id
        order by
          coalesce(ump.seen_in_mock, false) asc,               -- 1st: Never seen in any mock!
          (coalesce(ump.state, 'unseen') = 'unseen') desc,     -- 2nd: Never seen anywhere!
          ump.last_answered_at asc nulls first,                -- 3rd: Least recently seen
          pg_catalog.random()
      ) as rn
    from public.mcqs m
    join subj_quotas sq on sq.subject_id = m.subject_id
    left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
    where m.exam_id   = p_exam_id
      and m.status    = 'verified'
      and m.is_canary = false
  )
  select r.mcq_id, r.subject_id, r.display_order, r.option_a, r.option_b, r.option_c, r.option_d, r.option_e
    from ranked r
   where r.rn <= r.quota
   limit v_target_total;

  -- Step B: If rounding left us slightly under `v_target_total`, top up with remaining fresh items
  if (select count(*) from _picked_mock_mcqs) < v_target_total then
    insert into _picked_mock_mcqs (mcq_id, subject_id, subject_order, opt_a, opt_b, opt_c, opt_d, opt_e)
    select m.id, m.subject_id, s.display_order, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
      from public.mcqs m
      join public.subjects s on s.id = m.subject_id
      left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
     where m.exam_id   = p_exam_id
       and m.status    = 'verified'
       and m.is_canary = false
       and not exists (select 1 from _picked_mock_mcqs p where p.mcq_id = m.id)
     order by
       coalesce(ump.seen_in_mock, false) asc,
       (coalesce(ump.state, 'unseen') = 'unseen') desc,
       pg_catalog.random()
     limit (v_target_total - (select count(*)::integer from _picked_mock_mcqs));
  end if;

  select count(*)::integer into v_actual_count from _picked_mock_mcqs;
  if v_actual_count = 0 then
    raise exception 'no_mock_questions_available' using errcode = 'P0002';
  end if;

  v_duration_sec := greatest(
    300,
    round((v_exam.mock_duration_minutes * 60.0) * (v_actual_count::numeric / greatest(1, v_exam.mock_total_questions)))::integer
  );
  v_expires_at := pg_catalog.now() + make_interval(secs => v_duration_sec);

  select count(*)::integer + 1
    into v_mock_num
    from public.quiz_sessions qs
   where qs.user_id = v_uid and qs.exam_id = p_exam_id and qs.mode = v_mode;

  v_title := case
    when v_mode = 'mock_full' then 'Full Mock NÂº ' || v_mock_num
    else 'Mini Mock (' || v_actual_count || ') NÂº ' || v_mock_num
  end;

  v_session_id := gen_random_uuid();

  insert into public.quiz_sessions (
    id, user_id, exam_id, mode, status, title,
    config, total_questions, marks_per_correct, negative_marking, penalty_per_wrong,
    time_limit_seconds, started_at, last_saved_at, expires_at
  )
  values (
    v_session_id, v_uid, p_exam_id, v_mode, 'active', v_title,
    pg_catalog.jsonb_build_object('kind', p_kind, 'mock_number', v_mock_num),
    v_actual_count,
    v_exam.marks_per_correct,
    (v_exam.negative_marking_penalty > 0),
    v_exam.negative_marking_penalty,
    v_duration_sec,
    pg_catalog.now(),
    pg_catalog.now(),
    v_expires_at
  );

  insert into public.session_items (
    session_id, user_id, exam_id, seq_no, mcq_id, subject_id, option_layout
  )
  select
    v_session_id,
    v_uid,
    p_exam_id,
    row_number() over (order by p.subject_order asc, pg_catalog.random())::integer,
    p.mcq_id,
    p.subject_id,
    private.build_option_layout(p.opt_a, p.opt_b, p.opt_c, p.opt_d, p.opt_e)
  from _picked_mock_mcqs p;

  -- Return strictly sanitized Mock payload (ZERO `correct_option`, ZERO `explanation_*`!)
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'seq_no',        si.seq_no,
        'mcq_id',        m.id,
        'subject_id',    s.id,
        'subject_name',  s.name,
        'question',      m.question,
        'question_urdu', m.question_urdu,
        'options',       private.render_mcq_options(si.option_layout, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e)
      )
      order by si.seq_no asc
    ),
    '[]'::jsonb
  )
  into v_questions
  from public.session_items si
  join public.mcqs m on m.id = si.mcq_id
  join public.subjects s on s.id = si.subject_id
  where si.session_id = v_session_id;

  return pg_catalog.jsonb_build_object(
    'session_id',         v_session_id,
    'exam_id',            p_exam_id,
    'mode',               v_mode,
    'title',              v_title,
    'total_questions',    v_actual_count,
    'marks_per_correct',  v_exam.marks_per_correct,
    'negative_marking',   (v_exam.negative_marking_penalty > 0),
    'penalty_per_wrong',  v_exam.negative_marking_penalty,
    'time_limit_seconds', v_duration_sec,
    'started_at',         pg_catalog.now(),
    'expires_at',         v_expires_at,
    'questions',          v_questions
  );
end;
$$;

-- Debounced Mock Draft Autosave (Strictly rejected after `expires_at` or `submitted_at`)
-- `p_items` format: `[{"seq_no": 1, "selected_option": "B", "is_marked": false, "time_spent_ms": 18400}, ...]`
create or replace function public.save_mock_draft(
  p_session_id     uuid,
  p_items          jsonb,
  p_current_seq_no integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_sess record;
  v_elem jsonb;
  v_seq  integer;
  v_opt  char(1);
  v_mark boolean;
  v_ms   integer;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_sess
    from public.quiz_sessions qs
   where qs.id = p_session_id and qs.user_id = v_uid
     for update;

  if not found or v_sess.mode not in ('mock_full', 'mock_mini') then
    raise exception 'mock_session_not_found' using errcode = '42501';
  end if;
  if v_sess.status <> 'active' or v_sess.submitted_at is not null then
    raise exception 'mock_already_submitted' using errcode = '22023';
  end if;
  if v_sess.expires_at is not null and pg_catalog.now() > v_sess.expires_at then
    raise exception 'mock_time_expired' using errcode = '22023';
  end if;

  if jsonb_typeof(p_items) = 'array' then
    for v_elem in select * from jsonb_array_elements(p_items)
    loop
      v_seq  := (v_elem ->> 'seq_no')::integer;
      v_opt  := nullif(pg_catalog.btrim(coalesce(v_elem ->> 'selected_option', '')), '')::char(1);
      v_mark := coalesce((v_elem ->> 'is_marked')::boolean, false);
      v_ms   := least(600000, greatest(0, coalesce((v_elem ->> 'time_spent_ms')::integer, 0)));

      update public.session_items si
         set first_selected_option = coalesce(si.first_selected_option, v_opt),
             answer_changes        = case
               when si.selected_option is not null and v_opt is not null and si.selected_option <> v_opt
               then si.answer_changes + 1
               else si.answer_changes
             end,
             selected_option = v_opt,
             is_marked       = v_mark,
             time_spent_ms   = greatest(si.time_spent_ms, v_ms),
             answered_at     = case when v_opt is not null then pg_catalog.now() else null end
       where si.session_id = p_session_id
         and si.seq_no     = v_seq
         and (v_opt is null or v_opt = any(si.option_layout));
    end loop;
  end if;

  update public.quiz_sessions
     set current_seq_no = coalesce(least(total_questions, greatest(1, p_current_seq_no)), current_seq_no),
         last_saved_at  = pg_catalog.now()
   where id = p_session_id;

  return pg_catalog.jsonb_build_object(
    'saved_at',           pg_catalog.now(),
    'remaining_seconds',  greatest(0, extract(epoch from (v_sess.expires_at - pg_catalog.now()))::integer)
  );
end;
$$;

-- Shared Internal Mock Grader (Used by BOTH `submit_mock_session` AND `pg_cron` auto-expiry!)
create or replace function private.grade_mock_session(
  p_session_id     uuid,
  p_final_items    jsonb default null,
  p_was_auto       boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sess         record;
  v_elem         jsonb;
  v_seq          integer;
  v_opt          char(1);
  v_mark         boolean;
  v_ms           integer;
  r              record;
  v_attempted    integer := 0;
  v_correct      integer := 0;
  v_wrong        integer := 0;
  v_skipped      integer := 0;
  v_mastered     integer := 0;
  v_raw          numeric(6,2);
  v_deduction    numeric(6,2);
  v_final        numeric(6,2);
  v_max          numeric(6,2);
  v_pct          numeric(5,2);
  v_duration     integer;
  v_attempt_id   bigint;
  v_prev_pct     numeric(5,2);
  v_tz           text;
begin
  select * into v_sess
    from public.quiz_sessions qs
   where qs.id = p_session_id
     for update;

  if not found or v_sess.mode not in ('mock_full', 'mock_mini') then
    raise exception 'mock_session_not_found' using errcode = 'P0002';
  end if;

  -- Idempotent return if already graded
  if v_sess.submitted_at is not null then
    select qa.id, qa.final_score, qa.max_score, qa.percentage, qa.correct, qa.wrong, qa.skipped, qa.duration_seconds
      into r
      from public.quiz_attempts qa
     where qa.session_id = p_session_id;

    return pg_catalog.jsonb_build_object(
      'already_submitted', true,
      'attempt_id',        r.id,
      'session_id',        p_session_id,
      'final_score',       r.final_score,
      'max_score',         r.max_score,
      'percentage',        r.percentage,
      'correct',           r.correct,
      'wrong',             r.wrong,
      'skipped',           r.skipped,
      'duration_seconds',  r.duration_seconds
    );
  end if;

  -- Apply final client payload ONLY if submitted within 15s network-grace window of `expires_at`
  if p_final_items is not null
     and jsonb_typeof(p_final_items) = 'array'
     and (v_sess.expires_at is null or pg_catalog.now() <= (v_sess.expires_at + interval '15 seconds')) then
    for v_elem in select * from jsonb_array_elements(p_final_items)
    loop
      v_seq  := (v_elem ->> 'seq_no')::integer;
      v_opt  := nullif(pg_catalog.btrim(coalesce(v_elem ->> 'selected_option', '')), '')::char(1);
      v_mark := coalesce((v_elem ->> 'is_marked')::boolean, false);
      v_ms   := least(600000, greatest(0, coalesce((v_elem ->> 'time_spent_ms')::integer, 0)));

      update public.session_items si
         set first_selected_option = coalesce(si.first_selected_option, v_opt),
             answer_changes        = case
               when si.selected_option is not null and v_opt is not null and si.selected_option <> v_opt
               then si.answer_changes + 1
               else si.answer_changes
             end,
             selected_option = v_opt,
             is_marked       = v_mark,
             time_spent_ms   = greatest(si.time_spent_ms, v_ms),
             answered_at     = case when v_opt is not null then coalesce(si.answered_at, pg_catalog.now()) else null end
       where si.session_id = p_session_id
         and si.seq_no     = v_seq
         and (v_opt is null or v_opt = any(si.option_layout));
    end loop;
  end if;

  -- Previous mock percentage for delta badge (`â–² +6.5`)
  select qa.percentage into v_prev_pct
    from public.quiz_attempts qa
   where qa.user_id = v_sess.user_id
     and qa.exam_id = v_sess.exam_id
     and qa.mode    = v_sess.mode
   order by qa.created_at desc
   limit 1;

  -- Grade every item in `session_items` against canonical `mcqs.correct_option`
  update public.session_items si
     set is_correct  = case when si.selected_option is not null then (si.selected_option = m.correct_option) else null end,
         answered_at = case when si.selected_option is not null then coalesce(si.answered_at, pg_catalog.now()) else null end
    from public.mcqs m
   where si.session_id = p_session_id
     and m.id          = si.mcq_id;

  -- Mark ALL items in the mock as `seen_in_mock = true` (even skipped ones, so future mocks stay fresh)
  insert into public.user_mcq_progress (user_id, mcq_id, exam_id, subject_id, seen_in_mock, first_seen_at)
  select v_sess.user_id, si.mcq_id, v_sess.exam_id, si.subject_id, true, pg_catalog.now()
    from public.session_items si
   where si.session_id      = p_session_id
     and si.selected_option is null
  on conflict (user_id, mcq_id) do update
    set seen_in_mock = true,
        updated_at   = pg_catalog.now();

  -- Feed every answered item through the 5-state mastery + spaced-repetition engine
  for r in
    select si.mcq_id, si.subject_id, si.is_correct, si.confidence, si.time_spent_ms, si.answered_at
      from public.session_items si
     where si.session_id      = p_session_id
       and si.selected_option is not null
     order by si.seq_no asc
  loop
    v_attempted := v_attempted + 1;
    if r.is_correct then
      v_correct := v_correct + 1;
    else
      v_wrong := v_wrong + 1;
    end if;

    perform private.apply_answer_to_progress(
      v_sess.user_id, v_sess.exam_id, r.subject_id, r.mcq_id,
      r.is_correct, r.confidence, true, r.time_spent_ms, r.answered_at
    );
  end loop;

  v_skipped   := greatest(0, v_sess.total_questions - v_attempted);
  v_raw       := round(v_correct * v_sess.marks_per_correct, 2);
  v_deduction := case when v_sess.negative_marking then round(v_wrong * v_sess.penalty_per_wrong, 2) else 0.00 end;
  v_final     := round(v_raw - v_deduction, 2);
  v_max       := round(v_sess.total_questions * v_sess.marks_per_correct, 2);
  v_pct       := round(100.0 * v_final / greatest(1.00, v_max), 2);

  v_duration := least(
    coalesce(v_sess.time_limit_seconds, 5400),
    greatest(1, extract(epoch from (pg_catalog.now() - v_sess.started_at))::integer)
  );

  select count(*)::integer into v_mastered
    from public.session_items si
    join public.user_mcq_progress ump
      on ump.user_id = v_sess.user_id and ump.mcq_id = si.mcq_id
   where si.session_id = p_session_id
     and si.is_correct = true
     and ump.state     = 'mastered';

  update public.quiz_sessions
     set status        = case when p_was_auto then 'expired'::public.session_status else 'completed'::public.session_status end,
         submitted_at  = pg_catalog.now(),
         last_saved_at = pg_catalog.now()
   where id = p_session_id;

  insert into public.quiz_attempts (
    session_id, user_id, exam_id, mode, title,
    total_questions, attempted, correct, wrong, skipped,
    marks_per_correct, negative_marking, penalty_per_wrong,
    raw_score, negative_deduction, final_score, max_score, percentage,
    duration_seconds, was_auto_submitted, newly_mastered, added_to_wrong
  )
  values (
    p_session_id, v_sess.user_id, v_sess.exam_id, v_sess.mode, v_sess.title,
    v_sess.total_questions, v_attempted, v_correct, v_wrong, v_skipped,
    v_sess.marks_per_correct, v_sess.negative_marking, v_sess.penalty_per_wrong,
    v_raw, v_deduction, v_final, v_max, v_pct,
    v_duration, p_was_auto, v_mastered, v_wrong
  )
  returning id into v_attempt_id;

  -- Increment daily mock counter
  select p.timezone into v_tz from public.profiles p where p.id = v_sess.user_id;
  insert into public.user_daily_activity (user_id, exam_id, day, mocks_completed)
  values (v_sess.user_id, v_sess.exam_id, private.local_today(v_tz), 1)
  on conflict (user_id, exam_id, day) do update
    set mocks_completed = public.user_daily_activity.mocks_completed + 1,
        updated_at      = pg_catalog.now();

  perform private.recompute_user_exam_stats(v_sess.user_id, v_sess.exam_id);

  return pg_catalog.jsonb_build_object(
    'attempt_id',          v_attempt_id,
    'session_id',          p_session_id,
    'title',               v_sess.title,
    'mode',                v_sess.mode,
    'total_questions',     v_sess.total_questions,
    'attempted',           v_attempted,
    'correct',             v_correct,
    'wrong',               v_wrong,
    'skipped',             v_skipped,
    'raw_score',           v_raw,
    'negative_deduction',  v_deduction,
    'final_score',         v_final,
    'max_score',           v_max,
    'percentage',          v_pct,
    'delta_pct',           case when v_prev_pct is not null then round(v_pct - v_prev_pct, 2) else null end,
    'duration_seconds',    v_duration,
    'was_auto_submitted',  p_was_auto,
    'newly_mastered',      v_mastered,
    'added_to_wrong',      v_wrong
  );
end;
$$;

create or replace function public.submit_mock_session(
  p_session_id  uuid,
  p_final_items jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.quiz_sessions qs
     where qs.id = p_session_id and qs.user_id = v_uid and qs.mode in ('mock_full', 'mock_mini')
  ) then
    raise exception 'mock_session_not_found' using errcode = '42501';
  end if;

  return private.grade_mock_session(p_session_id, p_final_items, false);
end;
$$;

-- ============================================================================
-- 7. Session State (Safe Resume) & Post-Submission Forensic Review
-- ============================================================================
create or replace function public.get_session_state(p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid           uuid := (select auth.uid());
  v_sess          record;
  v_reveal_inline boolean;
  v_items         jsonb;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_sess
    from public.quiz_sessions qs
   where qs.id = p_session_id and qs.user_id = v_uid;

  if not found then
    raise exception 'session_not_found' using errcode = '42501';
  end if;

  v_reveal_inline := (v_sess.mode = 'prepare' and not coalesce((v_sess.config ->> 'reveal_at_end')::boolean, false));

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'seq_no',          si.seq_no,
        'mcq_id',          m.id,
        'subject_id',      s.id,
        'subject_name',    s.name,
        'question',        m.question,
        'question_urdu',   m.question_urdu,
        'options',         private.render_mcq_options(si.option_layout, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e),
        'selected_option', si.selected_option,
        'is_marked',       si.is_marked,
        'time_spent_ms',   si.time_spent_ms,
        'bookmarked',      coalesce(ump.bookmarked, false),
        -- Reveal answer ONLY if this is an instant-reveal Prepare session AND this item is ALREADY answered!
        'reveal', case
          when v_reveal_inline and si.selected_option is not null then
            pg_catalog.jsonb_build_object(
              'is_correct',           si.is_correct,
              'correct_option',       m.correct_option,
              'correct_answer',       m.correct_answer,
              'explanation_why_md',   m.explanation_why_md,
              'explanation_extra_md', m.explanation_extra_md,
              'source_label',         m.source_label
            )
          else null
        end
      )
      order by si.seq_no asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.session_items si
  join public.mcqs m on m.id = si.mcq_id
  join public.subjects s on s.id = si.subject_id
  left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
  where si.session_id = p_session_id;

  return pg_catalog.jsonb_build_object(
    'session_id',         v_sess.id,
    'exam_id',            v_sess.exam_id,
    'mode',               v_sess.mode,
    'status',             v_sess.status,
    'title',              v_sess.title,
    'config',             v_sess.config,
    'total_questions',    v_sess.total_questions,
    'current_seq_no',     v_sess.current_seq_no,
    'active_seconds',     v_sess.active_seconds,
    'time_limit_seconds', v_sess.time_limit_seconds,
    'expires_at',         v_sess.expires_at,
    'remaining_seconds',  case
                            when v_sess.expires_at is not null
                            then greatest(0, extract(epoch from (v_sess.expires_at - pg_catalog.now()))::integer)
                            else null
                          end,
    'submitted_at',       v_sess.submitted_at,
    'items',              v_items
  );
end;
$$;

-- Forensic Review (`PRODUCT_RESEARCH_UX_SPEC.md` Â§6.4.3)
-- HARD ANTI-CHEAT GATE: Raises `42501` if a Mock (or `reveal_at_end` Prepare) is unsubmitted!
create or replace function public.get_session_review(
  p_session_id uuid,
  p_filter     text default 'all' -- 'all' | 'wrong' | 'skipped' | 'correct' | 'marked'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_sess       record;
  v_attempt    record;
  v_by_subj    jsonb;
  v_items      jsonb;
  v_changed_wr integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select * into v_sess
    from public.quiz_sessions qs
   where qs.id = p_session_id and qs.user_id = v_uid;

  if not found then
    raise exception 'session_not_found' using errcode = '42501';
  end if;

  if v_sess.submitted_at is null and (
    v_sess.mode in ('mock_full', 'mock_mini')
    or coalesce((v_sess.config ->> 'reveal_at_end')::boolean, false)
  ) then
    raise exception 'forbidden_review_before_submit' using errcode = '42501';
  end if;

  select * into v_attempt from public.quiz_attempts qa where qa.session_id = p_session_id;

  select count(*)::integer into v_changed_wr
    from public.session_items si
   where si.session_id     = p_session_id
     and si.is_correct     = false
     and si.answer_changes > 0;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'subject_id',   s.id,
        'subject_name', s.name,
        'total',        count(*)::integer,
        'correct',      count(*) filter (where si.is_correct = true)::integer,
        'wrong',        count(*) filter (where si.is_correct = false)::integer,
        'skipped',      count(*) filter (where si.selected_option is null)::integer,
        'marks_earned', round(
          count(*) filter (where si.is_correct = true) * v_sess.marks_per_correct -
          (case when v_sess.negative_marking then count(*) filter (where si.is_correct = false) * v_sess.penalty_per_wrong else 0 end),
          2
        )
      )
      order by s.display_order asc
    ),
    '[]'::jsonb
  )
  into v_by_subj
  from public.session_items si
  join public.subjects s on s.id = si.subject_id
  where si.session_id = p_session_id
  group by s.id, s.name, s.display_order;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'seq_no',               si.seq_no,
        'mcq_id',               m.id,
        'subject_id',           s.id,
        'subject_name',         s.name,
        'question',             m.question,
        'question_urdu',        m.question_urdu,
        'options',              private.render_mcq_options(si.option_layout, m.option_a, m.option_b, m.option_c, m.option_d, m.option_e),
        'selected_option',      si.selected_option,
        'first_selected_option', si.first_selected_option,
        'answer_changes',       si.answer_changes,
        'correct_option',       m.correct_option,
        'correct_answer',       m.correct_answer,
        'is_correct',           si.is_correct,
        'is_marked',            si.is_marked,
        'marks_delta',          case
                                  when si.selected_option is null then 0.00
                                  when si.is_correct = true       then v_sess.marks_per_correct
                                  when v_sess.negative_marking    then -v_sess.penalty_per_wrong
                                  else 0.00
                                end,
        'time_spent_ms',        si.time_spent_ms,
        'explanation_why_md',   m.explanation_why_md,
        'explanation_extra_md', m.explanation_extra_md,
        'source_label',         m.source_label,
        'bookmarked',           coalesce(ump.bookmarked, false),
        'user_note',            coalesce(ump.user_note, '')
      )
      order by si.seq_no asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.session_items si
  join public.mcqs m on m.id = si.mcq_id
  join public.subjects s on s.id = si.subject_id
  left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
  where si.session_id = p_session_id
    and (
      p_filter = 'all'
      or (p_filter = 'wrong'   and si.is_correct = false)
      or (p_filter = 'skipped' and si.selected_option is null)
      or (p_filter = 'correct' and si.is_correct = true)
      or (p_filter = 'marked'  and si.is_marked = true)
    );

  return pg_catalog.jsonb_build_object(
    'session_id',           v_sess.id,
    'exam_id',              v_sess.exam_id,
    'mode',                 v_sess.mode,
    'title',                v_sess.title,
    'submitted_at',         v_sess.submitted_at,
    'attempt',              case when v_attempt.id is not null then pg_catalog.to_jsonb(v_attempt) else null end,
    'filter_counts', (
      select pg_catalog.jsonb_build_object(
        'all',     count(*)::integer,
        'wrong',   count(*) filter (where si2.is_correct = false)::integer,
        'skipped', count(*) filter (where si2.selected_option is null)::integer,
        'correct', count(*) filter (where si2.is_correct = true)::integer,
        'marked',  count(*) filter (where si2.is_marked = true)::integer
      )
      from public.session_items si2 where si2.session_id = p_session_id
    ),
    'insights', pg_catalog.jsonb_build_object(
      'wrong_after_changing_answer', v_changed_wr
    ),
    'by_subject',           v_by_subj,
    'items',                v_items
  );
end;
$$;

-- ============================================================================
-- 8. Secondary Question Bank Search, Bookmarks, Notes, Reports & Account Tools
-- ============================================================================
create or replace function public.search_job_bank_paginated(
  p_exam_id         integer,
  p_subject_id      integer default null,
  p_state_filter    text default 'all', -- 'all' | 'unseen' | 'wrong' | 'mastered' | 'bookmarked'
  p_query           text default '',
  p_limit           integer default 20,
  p_offset          integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_lim   integer := least(25, greatest(1, coalesce(p_limit, 20)));
  v_off   integer := greatest(0, coalesce(p_offset, 0));
  v_q     text := pg_catalog.btrim(coalesce(p_query, ''));
  v_total integer := 0;
  v_rows  jsonb;
begin
  if v_uid is null or not private.has_job_access(p_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  -- Block bulk automated bank scraping via strict per-minute pagination rate limit
  perform private.check_rate_limit(v_uid::text, 'bank_search', 60, 45);

  -- Also block browsing answers if the user currently has an active unsubmitted Mock in this job!
  if exists (
    select 1 from public.quiz_sessions qs
     where qs.user_id = v_uid
       and qs.exam_id = p_exam_id
       and qs.mode in ('mock_full', 'mock_mini')
       and qs.status  = 'active'
       and qs.submitted_at is null
       and (qs.expires_at is null or qs.expires_at > pg_catalog.now())
  ) then
    raise exception 'bank_locked_during_active_mock: finish or submit your active Mock Test first'
      using errcode = '42501';
  end if;

  with filtered as (
    select
      m.id as mcq_id,
      s.id as subject_id,
      s.name as subject_name,
      m.subject_seq,
      m.question,
      m.question_urdu,
      private.render_mcq_options(
        private.build_option_layout(m.option_a, m.option_b, m.option_c, m.option_d, m.option_e),
        m.option_a, m.option_b, m.option_c, m.option_d, m.option_e
      ) as options,
      -- Only reveal answer key in Bank if candidate has ALREADY seen the item (encourages retrieval first!)
      case when coalesce(ump.state, 'unseen') <> 'unseen' then m.correct_option else null end as correct_option,
      case when coalesce(ump.state, 'unseen') <> 'unseen' then m.explanation_why_md else null end as explanation_why_md,
      case when coalesce(ump.state, 'unseen') <> 'unseen' then m.explanation_extra_md else null end as explanation_extra_md,
      coalesce(ump.state, 'unseen') as state,
      coalesce(ump.bookmarked, false) as bookmarked,
      coalesce(ump.user_note, '') as user_note,
      count(*) over ()::integer as full_count
    from public.mcqs m
    join public.subjects s on s.id = m.subject_id and s.exam_id = m.exam_id
    left join public.user_mcq_progress ump on ump.user_id = v_uid and ump.mcq_id = m.id
    where m.exam_id   = p_exam_id
      and m.status    = 'verified'
      and m.is_canary = false
      and (p_subject_id is null or m.subject_id = p_subject_id)
      and (
        p_state_filter = 'all'
        or (p_state_filter = 'unseen'     and coalesce(ump.state, 'unseen') = 'unseen')
        or (p_state_filter = 'wrong'      and ump.state in ('wrong', 'recovering'))
        or (p_state_filter = 'mastered'   and ump.state = 'mastered')
        or (p_state_filter = 'bookmarked' and ump.bookmarked = true)
      )
      and (
        v_q = ''
        or m.search_tsv @@ pg_catalog.websearch_to_tsquery('english', v_q)
        or m.question ilike ('%' || v_q || '%')
      )
    order by s.display_order asc, m.subject_seq asc
    limit v_lim offset v_off
  )
  select
    coalesce(max(f.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(f) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from filtered f;

  return pg_catalog.jsonb_build_object(
    'total',  v_total,
    'limit',  v_lim,
    'offset', v_off,
    'items',  v_rows
  );
end;
$$;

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
  v_uid uuid := (select auth.uid());
  v_mcq record;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select m.id, m.exam_id, m.subject_id into v_mcq from public.mcqs m where m.id = p_mcq_id;
  if not found or not private.has_job_access(v_mcq.exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  insert into public.user_mcq_progress (user_id, mcq_id, exam_id, subject_id, user_note)
  values (v_uid, p_mcq_id, v_mcq.exam_id, v_mcq.subject_id, pg_catalog.substr(coalesce(p_note, ''), 1, 2000))
  on conflict (user_id, mcq_id) do update
    set user_note  = pg_catalog.substr(coalesce(p_note, ''), 1, 2000),
        updated_at = pg_catalog.now();
end;
$$;

create or replace function public.submit_mcq_report(
  p_mcq_id     bigint,
  p_reason     public.report_reason,
  p_details    text default '',
  p_session_id uuid default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_exam_id   integer;
  v_report_id bigint;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  perform private.check_rate_limit(v_uid::text, 'submit_report', 60, 10);

  select m.exam_id into v_exam_id from public.mcqs m where m.id = p_mcq_id;
  if not found or not private.has_job_access(v_exam_id) then
    raise exception 'not_enrolled_in_job' using errcode = '42501';
  end if;

  insert into public.mcq_reports (mcq_id, exam_id, session_id, reporter_id, reason, details)
  values (p_mcq_id, v_exam_id, p_session_id, v_uid, p_reason, pg_catalog.substr(pg_catalog.btrim(coalesce(p_details, '')), 1, 1000))
  returning id into v_report_id;

  return v_report_id;
end;
$$;

-- Self-service single-job progress reset (requires typing exact `exams.slug` to confirm)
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
end;
$$;

-- Self-service data export & account deletion request (`SUPABASE_ISOLATION_SUPERADMIN_SPEC.md` Â§7 #8)
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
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

create or replace function public.request_account_deletion()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  update public.profiles
     set deletion_requested_at = pg_catalog.now()
   where id = v_uid;
end;
$$;

-- ============================================================================
-- 9. Explicit RPC Execute Grants
-- ============================================================================
revoke all on function public.get_public_job_samples(text) from public;
grant execute on function public.get_public_job_samples(text) to anon, authenticated;

revoke all on function public.enroll_in_job(integer, date, integer)                         from public, anon;
revoke all on function public.get_my_jobs()                                                 from public, anon;
revoke all on function public.get_job_progress(integer)                                     from public, anon;
revoke all on function public.get_prepare_pool_counts(integer, integer[])                   from public, anon;
revoke all on function public.create_prepare_session(integer, jsonb, boolean)               from public, anon;
revoke all on function public.check_prepare_answer(uuid, integer, char, integer, public.answer_confidence) from public, anon;
revoke all on function public.finish_prepare_session(uuid)                                  from public, anon;
revoke all on function public.create_mock_session(integer, text)                            from public, anon;
revoke all on function public.save_mock_draft(uuid, jsonb, integer)                         from public, anon;
revoke all on function public.submit_mock_session(uuid, jsonb)                              from public, anon;
revoke all on function public.get_session_state(uuid)                                       from public, anon;
revoke all on function public.get_session_review(uuid, text)                                from public, anon;
revoke all on function public.search_job_bank_paginated(integer, integer, text, text, integer, integer) from public, anon;
revoke all on function public.toggle_mcq_bookmark(bigint, boolean)                          from public, anon;
revoke all on function public.save_mcq_note(bigint, text)                                   from public, anon;
revoke all on function public.submit_mcq_report(bigint, public.report_reason, text, uuid)   from public, anon;
revoke all on function public.reset_my_job_progress(integer, text)                          from public, anon;
revoke all on function public.export_my_data()                                              from public, anon;
revoke all on function public.request_account_deletion()                                    from public, anon;

grant execute on function public.enroll_in_job(integer, date, integer)                         to authenticated;
grant execute on function public.get_my_jobs()                                                 to authenticated;
grant execute on function public.get_job_progress(integer)                                     to authenticated;
grant execute on function public.get_prepare_pool_counts(integer, integer[])                   to authenticated;
grant execute on function public.create_prepare_session(integer, jsonb, boolean)               to authenticated;
grant execute on function public.check_prepare_answer(uuid, integer, char, integer, public.answer_confidence) to authenticated;
grant execute on function public.finish_prepare_session(uuid)                                  to authenticated;
grant execute on function public.create_mock_session(integer, text)                            to authenticated;
grant execute on function public.save_mock_draft(uuid, jsonb, integer)                         to authenticated;
grant execute on function public.submit_mock_session(uuid, jsonb)                              to authenticated;
grant execute on function public.get_session_state(uuid)                                       to authenticated;
grant execute on function public.get_session_review(uuid, text)                                to authenticated;
grant execute on function public.search_job_bank_paginated(integer, integer, text, text, integer, integer) to authenticated;
grant execute on function public.toggle_mcq_bookmark(bigint, boolean)                          to authenticated;
grant execute on function public.save_mcq_note(bigint, text)                                   to authenticated;
grant execute on function public.submit_mcq_report(bigint, public.report_reason, text, uuid)   to authenticated;
grant execute on function public.reset_my_job_progress(integer, text)                          to authenticated;
grant execute on function public.export_my_data()                                              to authenticated;
grant execute on function public.request_account_deletion()                                    to authenticated;

commit;


-- >>> 0009_superadmin_and_staff_rpcs.sql
-- ============================================================================
-- 0009_superadmin_and_staff_rpcs.sql
-- Purpose: Superadmin User-360 Progress Inspector, Cohort & Psychometric RPCs,
--          Retroactive Answer-Key Re-grader (`admin_fix_mcq_key`), Content
--          Moderation RPCs, Role Management, and Immutable Audit Logging.
-- Security: Every `admin_*` RPC enforces `private.is_superadmin()` (DB role
--           `superadmin` + live JWT `aal = 'aal2'` MFA) and writes an audit row.
-- ============================================================================

begin;

-- ============================================================================
-- 1. Internal Audit Logger & PII Masking Helpers (`private` schema)
-- ============================================================================
create or replace function private.log_admin_action(
  p_action         text,
  p_target_user_id uuid default null,
  p_exam_id        integer default null,
  p_mcq_id         bigint default null,
  p_reason         text default '',
  p_details        jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_role public.app_role := private.my_role();
begin
  if v_uid is null or v_role is null then
    raise exception 'staff_authentication_required' using errcode = '42501';
  end if;

  insert into private.admin_audit_log (
    actor_id, actor_role, action, target_user_id, exam_id, mcq_id, reason, details
  )
  values (
    v_uid, v_role, p_action, p_target_user_id, p_exam_id, p_mcq_id,
    coalesce(p_reason, ''), coalesce(p_details, '{}'::jsonb)
  );
end;
$$;

create or replace function private.mask_email(p_email text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case
    when coalesce(p_email, '') = '' or position('@' in p_email) = 0 then ''
    else pg_catalog.substr(p_email, 1, 1) || '***@' || pg_catalog.split_part(p_email, '@', 2)
  end;
$$;

create or replace function private.mask_phone(p_phone text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case
    when coalesce(p_phone, '') = '' then null
    when pg_catalog.char_length(p_phone) <= 4 then '****'
    else pg_catalog.substr(p_phone, 1, 2) || '****' || pg_catalog.right(p_phone, 3)
  end;
$$;

-- ============================================================================
-- 2. Staff Session & MFA Handshake (`admin_whoami`)
-- ============================================================================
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
    'requires_mfa',     (v_role in ('superadmin', 'support') and v_aal <> 'aal2'),
    'can_view_users',   private.is_support_or_superadmin(),
    'can_edit_content', private.is_content_staff(),
    'is_superadmin',    private.is_superadmin()
  );
end;
$$;

-- ============================================================================
-- 3. Superadmin Platform Overview (`/admin`)
-- ============================================================================
create or replace function public.admin_get_platform_overview()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := private.local_today('Asia/Karachi');
  v_jobs  jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin with MFA (aal2) required' using errcode = '42501';
  end if;

  perform private.log_admin_action('view_platform_overview');

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'exam_id',          x.id,
        'slug',             x.slug,
        'title',            x.title,
        'short_title',      x.short_title,
        'is_published',     x.is_published,
        'total_mcqs',       x.total_mcqs,
        'enrolled_active',  (select count(*)::integer from public.user_exam_enrollments e where e.exam_id = x.id and e.status = 'active'),
        'active_7d_users',  (select count(distinct uda.user_id)::integer from public.user_daily_activity uda where uda.exam_id = x.id and uda.day >= (v_today - 6) and uda.answers_count > 0),
        'avg_readiness',    coalesce((select round(avg(ues.readiness_score), 1) from public.user_exam_stats ues where ues.exam_id = x.id and ues.answers_total >= 20), 0),
        'mocks_taken',      (select count(*)::integer from public.quiz_attempts qa where qa.exam_id = x.id and qa.mode in ('mock_full', 'mock_mini')),
        'open_reports',     (select count(*)::integer from public.mcq_reports mr where mr.exam_id = x.id and mr.status = 'open')
      )
      order by x.display_order asc
    ),
    '[]'::jsonb
  )
  into v_jobs
  from public.exams x;

  return pg_catalog.jsonb_build_object(
    'kpis', pg_catalog.jsonb_build_object(
      'total_candidates',   (select count(*)::integer from public.profiles p where p.role = 'candidate' and p.status = 'active'),
      'signups_today',      (select count(*)::integer from public.profiles p where (p.created_at at time zone 'Asia/Karachi')::date = v_today),
      'signups_7d',         (select count(*)::integer from public.profiles p where p.created_at >= pg_catalog.now() - interval '7 days'),
      'signups_30d',        (select count(*)::integer from public.profiles p where p.created_at >= pg_catalog.now() - interval '30 days'),
      'dau_today',          (select count(distinct uda.user_id)::integer from public.user_daily_activity uda where uda.day = v_today and uda.answers_count > 0),
      'wau_7d',             (select count(distinct uda.user_id)::integer from public.user_daily_activity uda where uda.day >= (v_today - 6) and uda.answers_count > 0),
      'mau_30d',            (select count(distinct uda.user_id)::integer from public.user_daily_activity uda where uda.day >= (v_today - 29) and uda.answers_count > 0),
      'online_last_5m',     (select count(distinct qs.user_id)::integer from public.quiz_sessions qs where qs.last_saved_at >= pg_catalog.now() - interval '5 minutes'),
      'answers_today',      coalesce((select sum(uda.answers_count)::bigint from public.user_daily_activity uda where uda.day = v_today), 0),
      'mocks_today',        coalesce((select sum(uda.mocks_completed)::integer from public.user_daily_activity uda where uda.day = v_today), 0),
      'active_paid_users',  (select count(distinct ent.user_id)::integer from public.entitlements ent where ent.status = 'active' and pg_catalog.now() between ent.valid_from and ent.valid_until),
      'revenue_total_pkr',  coalesce((select sum(ent.amount_pkr)::bigint from public.entitlements ent where ent.status in ('active', 'expired')), 0),
      'open_mcq_reports',   (select count(*)::integer from public.mcq_reports mr where mr.status = 'open')
    ),
    'jobs', v_jobs
  );
end;
$$;

-- ============================================================================
-- 4. Superadmin Users Directory (`admin_list_users`)
--    Searchable, filterable by job/readiness/status/plan, paginated.
-- ============================================================================
create or replace function public.admin_list_users(
  p_query         text default '',
  p_exam_id       integer default null,
  p_status        public.account_status default null,
  p_paid_only     boolean default false,
  p_readiness_min numeric default null,
  p_readiness_max numeric default null,
  p_sort_by       text default 'last_active', -- 'last_active' | 'readiness' | 'answers' | 'created_at'
  p_limit         integer default 25,
  p_offset        integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_super boolean := private.is_superadmin();
  v_q        text := pg_catalog.btrim(coalesce(p_query, ''));
  v_lim      integer := least(100, greatest(1, coalesce(p_limit, 25)));
  v_off      integer := greatest(0, coalesce(p_offset, 0));
  v_total    integer := 0;
  v_rows     jsonb;
begin
  if not private.is_support_or_superadmin() then
    raise exception 'forbidden: staff with MFA (aal2) required' using errcode = '42501';
  end if;

  perform private.log_admin_action(
    'list_users',
    null,
    p_exam_id,
    null,
    '',
    pg_catalog.jsonb_build_object('query', v_q, 'paid_only', p_paid_only, 'offset', v_off)
  );

  with candidate_pool as (
    select
      p.id as user_id,
      p.username,
      p.full_name,
      case when v_is_super then p.email else private.mask_email(p.email) end as email,
      case when v_is_super then p.phone else private.mask_phone(p.phone) end as phone,
      p.city,
      p.role,
      p.status,
      p.streak_days,
      p.last_active_date,
      p.created_at,
      coalesce(max(ues.readiness_score), 0) as top_readiness,
      coalesce(sum(ues.answers_total), 0)::bigint as total_answers,
      exists (
        select 1 from public.entitlements ent
         where ent.user_id = p.id
           and ent.status  = 'active'
           and pg_catalog.now() between ent.valid_from and ent.valid_until
      ) as has_paid_plan,
      coalesce(
        (
          select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'exam_id',         x.id,
              'short_title',     x.short_title,
              'status',          e2.status,
              'readiness_score', coalesce(ues2.readiness_score, 0),
              'seen_count',      coalesce(ues2.seen_count, 0),
              'mocks_full',      coalesce(ues2.mocks_full_completed, 0),
              'last_mock_pct',   ues2.last_mock_pct
            )
            order by e2.last_active_at desc
          )
          from public.user_exam_enrollments e2
          join public.exams x on x.id = e2.exam_id
          left join public.user_exam_stats ues2 on ues2.user_id = e2.user_id and ues2.exam_id = e2.exam_id
          where e2.user_id = p.id
        ),
        '[]'::jsonb
      ) as jobs,
      count(*) over ()::integer as full_count
    from public.profiles p
    left join public.user_exam_stats ues
      on ues.user_id = p.id
     and (p_exam_id is null or ues.exam_id = p_exam_id)
    where (p_status is null or p.status = p_status)
      and (
        p_exam_id is null
        or exists (
          select 1 from public.user_exam_enrollments e
           where e.user_id = p.id and e.exam_id = p_exam_id
        )
      )
      and (
        not p_paid_only
        or exists (
          select 1 from public.entitlements ent
           where ent.user_id = p.id
             and ent.status  = 'active'
             and pg_catalog.now() between ent.valid_from and ent.valid_until
        )
      )
      and (
        v_q = ''
        or p.username  ilike ('%' || v_q || '%')
        or p.full_name ilike ('%' || v_q || '%')
        or p.email     ilike ('%' || v_q || '%')
        or p.city      ilike ('%' || v_q || '%')
        or coalesce(p.phone, '') ilike ('%' || v_q || '%')
      )
    group by p.id
    having (p_readiness_min is null or coalesce(max(ues.readiness_score), 0) >= p_readiness_min)
       and (p_readiness_max is null or coalesce(max(ues.readiness_score), 0) <= p_readiness_max)
    order by
      case when p_sort_by = 'readiness'  then coalesce(max(ues.readiness_score), 0) end desc nulls last,
      case when p_sort_by = 'answers'    then coalesce(sum(ues.answers_total), 0) end desc nulls last,
      case when p_sort_by = 'created_at' then extract(epoch from p.created_at) end desc nulls last,
      p.last_active_date desc nulls last,
      p.created_at desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(cp.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(cp) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from candidate_pool cp;

  return pg_catalog.jsonb_build_object(
    'total',  v_total,
    'limit',  v_lim,
    'offset', v_off,
    'users',  v_rows
  );
end;
$$;

-- ============================================================================
-- 5. Superadmin User-360 Inspector (`/admin/users/[id]`)
--    - `admin_get_user_360`: Case-file header, enrollments, passes, reports, audit trail
--    - `admin_get_user_job_progress`: Exact per-job dashboard + weakest MCQs & mock habits
--    - `admin_list_user_sessions` & `admin_get_session_detail`: Question-by-question drilldown
-- ============================================================================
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

create or replace function public.admin_get_user_job_progress(
  p_user_id uuid,
  p_exam_id integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dashboard    jsonb;
  v_weakest_mcqs jsonb;
  v_diagnostics  jsonb;
begin
  if not private.is_support_or_superadmin() then
    raise exception 'forbidden: staff with MFA (aal2) required' using errcode = '42501';
  end if;

  perform private.log_admin_action('view_user_job_progress', p_user_id, p_exam_id);

  -- Exact same dashboard JSON the candidate sees!
  v_dashboard := private.build_job_progress(p_user_id, p_exam_id);

  -- Admin-only diagnostic extras: candidate's top 15 most-failed MCQs in this job
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'mcq_id',          m.id,
        'subject_name',    s.name,
        'question',        m.question,
        'state',           ump.state,
        'times_attempted', ump.times_attempted,
        'times_wrong',     ump.times_wrong,
        'last_answered_at', ump.last_answered_at
      )
      order by ump.times_wrong desc, ump.last_answered_at desc
    ),
    '[]'::jsonb
  )
  into v_weakest_mcqs
  from (
    select *
      from public.user_mcq_progress
     where user_id = p_user_id
       and exam_id = p_exam_id
       and times_wrong > 0
     order by times_wrong desc, last_answered_at desc
     limit 15
  ) ump
  join public.mcqs m on m.id = ump.mcq_id
  join public.subjects s on s.id = ump.subject_id;

  -- Pace & Mock answer-changing diagnostics
  select pg_catalog.jsonb_build_object(
    'avg_answer_time_sec', coalesce(round(avg(si.time_spent_ms) / 1000.0, 1), 0),
    'guess_tagged_count',  count(*) filter (where si.confidence = 'guess')::integer,
    'changed_to_wrong',    count(*) filter (where si.answer_changes > 0 and si.is_correct = false)::integer,
    'changed_to_correct',  count(*) filter (where si.answer_changes > 0 and si.is_correct = true)::integer
  )
  into v_diagnostics
  from public.session_items si
  where si.user_id         = p_user_id
    and si.exam_id         = p_exam_id
    and si.selected_option is not null;

  return v_dashboard || pg_catalog.jsonb_build_object(
    'admin_diagnostics', pg_catalog.jsonb_build_object(
      'weakest_mcqs', v_weakest_mcqs,
      'behavior',     v_diagnostics
    )
  );
end;
$$;

create or replace function public.admin_list_user_sessions(
  p_user_id uuid,
  p_exam_id integer default null,
  p_mode    public.session_mode default null,
  p_limit   integer default 25,
  p_offset  integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lim   integer := least(100, greatest(1, coalesce(p_limit, 25)));
  v_off   integer := greatest(0, coalesce(p_offset, 0));
  v_total integer := 0;
  v_rows  jsonb;
begin
  if not private.is_support_or_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform private.log_admin_action('list_user_sessions', p_user_id, p_exam_id);

  with s as (
    select
      qs.id as session_id,
      qs.exam_id,
      x.short_title as job_short_title,
      qs.mode,
      qs.status,
      qs.title,
      qs.total_questions,
      qs.started_at,
      qs.submitted_at,
      qa.attempted,
      qa.correct,
      qa.wrong,
      qa.skipped,
      qa.final_score,
      qa.max_score,
      qa.percentage,
      qa.duration_seconds,
      qa.was_auto_submitted,
      count(*) over ()::integer as full_count
    from public.quiz_sessions qs
    join public.exams x on x.id = qs.exam_id
    left join public.quiz_attempts qa on qa.session_id = qs.id
    where qs.user_id = p_user_id
      and (p_exam_id is null or qs.exam_id = p_exam_id)
      and (p_mode is null or qs.mode = p_mode)
    order by qs.started_at desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(s.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(s) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from s;

  return pg_catalog.jsonb_build_object(
    'total',    v_total,
    'limit',    v_lim,
    'offset',   v_off,
    'sessions', v_rows
  );
end;
$$;

create or replace function public.admin_get_session_detail(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sess  record;
  v_items jsonb;
begin
  if not private.is_support_or_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_sess from public.quiz_sessions qs where qs.id = p_session_id;
  if not found then
    raise exception 'session_not_found' using errcode = 'P0002';
  end if;

  perform private.log_admin_action(
    'view_user_session_detail',
    v_sess.user_id,
    v_sess.exam_id,
    null,
    '',
    pg_catalog.jsonb_build_object('session_id', p_session_id)
  );

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'seq_no',                si.seq_no,
        'mcq_id',                m.id,
        'subject_name',          s.name,
        'question',              m.question,
        'option_layout',         si.option_layout,
        'selected_option',       si.selected_option,
        'first_selected_option', si.first_selected_option,
        'answer_changes',        si.answer_changes,
        'correct_option',        m.correct_option,
        'correct_answer',        m.correct_answer,
        'is_correct',            case
                                   when si.selected_option is null then null
                                   else (si.selected_option = m.correct_option)
                                 end,
        'confidence',            si.confidence,
        'is_marked',             si.is_marked,
        'time_spent_ms',         si.time_spent_ms,
        'answered_at',           si.answered_at
      )
      order by si.seq_no asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.session_items si
  join public.mcqs m on m.id = si.mcq_id
  join public.subjects s on s.id = si.subject_id
  where si.session_id = p_session_id;

  return pg_catalog.jsonb_build_object(
    'session', pg_catalog.to_jsonb(v_sess),
    'attempt', (select pg_catalog.to_jsonb(qa) from public.quiz_attempts qa where qa.session_id = p_session_id),
    'items',   v_items
  );
end;
$$;

-- ============================================================================
-- 6. Per-Job Cohort Analytics (`/admin/jobs/[slug]`)
-- ============================================================================
create or replace function public.admin_get_job_analytics(p_exam_id integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_funnel    jsonb;
  v_histogram jsonb;
  v_subjects  jsonb;
  v_top50     jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform private.log_admin_action('view_job_analytics', null, p_exam_id);

  select pg_catalog.jsonb_build_object(
    'enrolled',         count(*)::integer,
    'first_answer',     count(*) filter (where coalesce(ues.answers_total, 0) >= 1)::integer,
    'unlocked_20_mcqs', count(*) filter (where coalesce(ues.answers_total, 0) >= 20)::integer,
    'first_full_mock',  count(*) filter (where coalesce(ues.mocks_full_completed, 0) >= 1)::integer,
    'three_full_mocks', count(*) filter (where coalesce(ues.mocks_full_completed, 0) >= 3)::integer
  )
  into v_funnel
  from public.user_exam_enrollments e
  left join public.user_exam_stats ues on ues.user_id = e.user_id and ues.exam_id = e.exam_id
  where e.exam_id = p_exam_id;

  select pg_catalog.jsonb_build_object(
    'band_0_19',   count(*) filter (where ues.readiness_score < 20)::integer,
    'band_20_39',  count(*) filter (where ues.readiness_score >= 20 and ues.readiness_score < 40)::integer,
    'band_40_59',  count(*) filter (where ues.readiness_score >= 40 and ues.readiness_score < 60)::integer,
    'band_60_79',  count(*) filter (where ues.readiness_score >= 60 and ues.readiness_score < 80)::integer,
    'band_80_100', count(*) filter (where ues.readiness_score >= 80)::integer
  )
  into v_histogram
  from public.user_exam_stats ues
  where ues.exam_id = p_exam_id
    and ues.answers_total >= 20;

  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'subject_id',      s.id,
        'subject_name',    s.name,
        'question_count',  s.question_count,
        'avg_accuracy',    coalesce(round(avg(uss.accuracy_pct) filter (where uss.answers_total >= 5), 1), 0),
        'avg_mastery',     coalesce(round(avg(uss.mastery_pct), 1), 0)
      )
      order by coalesce(avg(uss.accuracy_pct) filter (where uss.answers_total >= 5), 100) asc
    ),
    '[]'::jsonb
  )
  into v_subjects
  from public.subjects s
  left join public.user_subject_stats uss on uss.subject_id = s.id and uss.exam_id = s.exam_id
  where s.exam_id = p_exam_id and s.is_active = true
  group by s.id, s.name, s.question_count;

  select coalesce(
    pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t)),
    '[]'::jsonb
  )
  into v_top50
  from (
    select
      p.id as user_id,
      p.username,
      p.full_name,
      p.city,
      ues.readiness_score,
      ues.mastered_count,
      ues.answers_total,
      ues.mocks_full_completed,
      ues.best_mock_pct
    from public.user_exam_stats ues
    join public.profiles p on p.id = ues.user_id
    where ues.exam_id = p_exam_id
      and ues.answers_total >= 20
    order by ues.readiness_score desc, ues.best_mock_pct desc nulls last
    limit 50
  ) t;

  return pg_catalog.jsonb_build_object(
    'funnel',              v_funnel,
    'readiness_histogram', v_histogram,
    'subjects_cohort',     v_subjects,
    'top_candidates',      v_top50
  );
end;
$$;

-- ============================================================================
-- 7. Retroactive Answer-Key Re-Grader (`admin_fix_mcq_key`)
--    Fixes `mcqs.correct_option`, records `mcq_revisions`, re-grades every
--    historical `session_items` + `quiz_attempts` + `user_mcq_progress` +
--    `user_exam_stats` atomically, and notifies every affected candidate!
-- ============================================================================
create or replace function public.admin_fix_mcq_key(
  p_mcq_id             bigint,
  p_new_correct_option char(1),
  p_reason             text,
  p_new_why_md         text default null,
  p_new_extra_md       text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid           uuid := (select auth.uid());
  v_mcq           record;
  v_new_answer    text;
  v_before        jsonb;
  v_after         jsonb;
  v_sess_rec      record;
  v_user_rec      record;
  v_user_cnt      integer := 0;
  v_attempt_cnt   integer := 0;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin with MFA (aal2) required' using errcode = '42501';
  end if;

  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception 'reason_required_for_key_fix' using errcode = '22023';
  end if;

  if p_new_correct_option not in ('A', 'B', 'C', 'D', 'E') then
    raise exception 'invalid_correct_option' using errcode = '22023';
  end if;

  select * into v_mcq from public.mcqs m where m.id = p_mcq_id for update;
  if not found then
    raise exception 'mcq_not_found' using errcode = 'P0002';
  end if;

  v_new_answer := case p_new_correct_option
    when 'A' then v_mcq.option_a
    when 'B' then v_mcq.option_b
    when 'C' then v_mcq.option_c
    when 'D' then v_mcq.option_d
    when 'E' then v_mcq.option_e
  end;

  if pg_catalog.btrim(coalesce(v_new_answer, '')) = '' then
    raise exception 'selected_correct_option_is_empty' using errcode = '22023';
  end if;

  v_before := pg_catalog.to_jsonb(v_mcq);

  -- 1. Update canonical MCQ answer key & optional explanations
  update public.mcqs
     set correct_option       = p_new_correct_option,
         correct_answer       = v_new_answer,
         explanation_why_md   = coalesce(p_new_why_md, explanation_why_md),
         explanation_extra_md = coalesce(p_new_extra_md, explanation_extra_md),
         status               = 'verified'
   where id = p_mcq_id
  returning pg_catalog.to_jsonb(mcqs.*) into v_after;

  -- 2. Re-evaluate `is_correct` across all answered `session_items` on this MCQ
  update public.session_items si
     set is_correct = (si.selected_option = p_new_correct_option)
    from public.quiz_sessions qs
   where si.mcq_id          = p_mcq_id
     and si.selected_option is not null
     and qs.id              = si.session_id
     and (qs.mode = 'prepare' or qs.submitted_at is not null);

  -- 3. Recompute scores on every completed `quiz_attempts` row whose session included `p_mcq_id`
  for v_sess_rec in
    select distinct qa.id as attempt_id, qa.session_id, qa.marks_per_correct, qa.negative_marking, qa.penalty_per_wrong, qa.total_questions
      from public.quiz_attempts qa
      join public.session_items si on si.session_id = qa.session_id
     where si.mcq_id = p_mcq_id
  loop
    update public.quiz_attempts qa
       set attempted          = agg.attempted,
           correct            = agg.correct,
           wrong              = agg.wrong,
           skipped            = greatest(0, v_sess_rec.total_questions - agg.attempted),
           raw_score          = round(agg.correct * v_sess_rec.marks_per_correct, 2),
           negative_deduction = case when v_sess_rec.negative_marking then round(agg.wrong * v_sess_rec.penalty_per_wrong, 2) else 0.00 end,
           final_score        = round(
             agg.correct * v_sess_rec.marks_per_correct -
             (case when v_sess_rec.negative_marking then agg.wrong * v_sess_rec.penalty_per_wrong else 0.00 end),
             2
           ),
           percentage         = round(
             100.0 * (
               agg.correct * v_sess_rec.marks_per_correct -
               (case when v_sess_rec.negative_marking then agg.wrong * v_sess_rec.penalty_per_wrong else 0.00 end)
             ) / greatest(1.00, v_sess_rec.total_questions * v_sess_rec.marks_per_correct),
             2
           )
      from (
        select
          count(*) filter (where si2.selected_option is not null)::integer as attempted,
          count(*) filter (where si2.is_correct = true)::integer           as correct,
          count(*) filter (where si2.is_correct = false)::integer          as wrong
        from public.session_items si2
        where si2.session_id = v_sess_rec.session_id
      ) agg
     where qa.id = v_sess_rec.attempt_id;

    v_attempt_cnt := v_attempt_cnt + 1;
  end loop;

  -- 4. Replay `user_mcq_progress`, recompute `user_exam_stats`, and notify each affected user
  for v_user_rec in
    select distinct si.user_id
      from public.session_items si
     where si.mcq_id          = p_mcq_id
       and si.selected_option is not null
  loop
    perform private.rebuild_mcq_progress_for_pair(v_user_rec.user_id, p_mcq_id);
    perform private.recompute_user_exam_stats(v_user_rec.user_id, v_mcq.exam_id);

    insert into public.user_notifications (user_id, exam_id, kind, title, body)
    values (
      v_user_rec.user_id,
      v_mcq.exam_id,
      'key_regraded',
      'Answer key updated & scores recalculated',
      'An official answer key was corrected on a question you practiced. Your accuracy, mastery, and mock scores have been updated automatically.'
    );

    v_user_cnt := v_user_cnt + 1;
  end loop;

  -- 5. Resolve open reports on this MCQ automatically
  update public.mcq_reports
     set status          = 'resolved',
         resolution_note = 'Answer key corrected: ' || p_reason,
         resolved_by     = v_uid,
         resolved_at     = pg_catalog.now()
   where mcq_id = p_mcq_id
     and status = 'open';

  -- 6. Record immutable revision & audit entry
  insert into public.mcq_revisions (
    mcq_id, exam_id, editor_id, change_type,
    before_snapshot, after_snapshot, reason, regraded_users
  )
  values (
    p_mcq_id, v_mcq.exam_id, v_uid, 'key_fix',
    v_before, v_after, p_reason, v_user_cnt
  );

  perform private.log_admin_action(
    'fix_mcq_key',
    null,
    v_mcq.exam_id,
    p_mcq_id,
    p_reason,
    pg_catalog.jsonb_build_object(
      'old_option',       v_mcq.correct_option,
      'new_option',       p_new_correct_option,
      'regraded_users',   v_user_cnt,
      'regraded_attempts', v_attempt_cnt
    )
  );

  return pg_catalog.jsonb_build_object(
    'mcq_id',            p_mcq_id,
    'new_correct_option', p_new_correct_option,
    'regraded_users',    v_user_cnt,
    'regraded_attempts', v_attempt_cnt
  );
end;
$$;

-- ============================================================================
-- 8. Content Staff CMS RPCs (`moderator` + `superadmin`)
-- ============================================================================
create or replace function public.staff_upsert_mcq(p_payload jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := (select auth.uid());
  v_id           bigint := (p_payload ->> 'id')::bigint;
  v_exam_id      integer := (p_payload ->> 'exam_id')::integer;
  v_subject_id   integer := (p_payload ->> 'subject_id')::integer;
  v_question     text := pg_catalog.btrim(coalesce(p_payload ->> 'question', ''));
  v_opt_a        text := pg_catalog.btrim(coalesce(p_payload ->> 'option_a', ''));
  v_opt_b        text := pg_catalog.btrim(coalesce(p_payload ->> 'option_b', ''));
  v_opt_c        text := pg_catalog.btrim(coalesce(p_payload ->> 'option_c', ''));
  v_opt_d        text := pg_catalog.btrim(coalesce(p_payload ->> 'option_d', ''));
  v_opt_e        text := pg_catalog.btrim(coalesce(p_payload ->> 'option_e', ''));
  v_corr_opt     char(1) := (p_payload ->> 'correct_option')::char(1);
  v_corr_ans     text;
  v_status       public.mcq_status := coalesce((p_payload ->> 'status')::public.mcq_status, 'verified');
  v_hash         text;
  v_seq          integer;
  v_before       jsonb := '{}'::jsonb;
  v_after        jsonb;
  v_change_type  text;
begin
  if not private.is_content_staff() then
    raise exception 'forbidden: content staff required' using errcode = '42501';
  end if;

  v_corr_ans := case v_corr_opt
    when 'A' then v_opt_a
    when 'B' then v_opt_b
    when 'C' then v_opt_c
    when 'D' then v_opt_d
    when 'E' then v_opt_e
  end;

  v_hash := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.lower(pg_catalog.regexp_replace(v_question || '||' || coalesce(v_corr_ans, ''), '\s+', ' ', 'g')),
        'UTF8'
      )
    ),
    'hex'
  );

  if v_id is null then
    select coalesce(max(m.subject_seq), 0) + 1
      into v_seq
      from public.mcqs m
     where m.exam_id = v_exam_id and m.subject_id = v_subject_id;

    insert into public.mcqs (
      exam_id, subject_id, subject_seq, content_hash,
      question, question_urdu,
      option_a, option_b, option_c, option_d, option_e,
      correct_option, correct_answer,
      explanation_why_md, explanation_extra_md,
      source_label, source_url, is_public_sample, status
    )
    values (
      v_exam_id, v_subject_id, v_seq, v_hash,
      v_question, coalesce(p_payload ->> 'question_urdu', ''),
      v_opt_a, v_opt_b, v_opt_c, v_opt_d, v_opt_e,
      v_corr_opt, v_corr_ans,
      coalesce(p_payload ->> 'explanation_why_md', ''),
      coalesce(p_payload ->> 'explanation_extra_md', ''),
      coalesce(p_payload ->> 'source_label', ''),
      coalesce(p_payload ->> 'source_url', ''),
      coalesce((p_payload ->> 'is_public_sample')::boolean, false),
      v_status
    )
    returning id, pg_catalog.to_jsonb(mcqs.*) into v_id, v_after;

    v_change_type := 'create';
  else
    select pg_catalog.to_jsonb(m.*) into v_before from public.mcqs m where m.id = v_id for update;
    if v_before is null then
      raise exception 'mcq_not_found' using errcode = 'P0002';
    end if;

    -- Note: Changing `correct_option` on an existing verified MCQ with user attempts
    -- should go through `admin_fix_mcq_key` so past attempts get re-graded cleanly!
    update public.mcqs
       set subject_id           = coalesce(v_subject_id, subject_id),
           content_hash         = v_hash,
           question             = v_question,
           question_urdu        = coalesce(p_payload ->> 'question_urdu', question_urdu),
           option_a             = v_opt_a,
           option_b             = v_opt_b,
           option_c             = v_opt_c,
           option_d             = v_opt_d,
           option_e             = v_opt_e,
           correct_option       = v_corr_opt,
           correct_answer       = v_corr_ans,
           explanation_why_md   = coalesce(p_payload ->> 'explanation_why_md', explanation_why_md),
           explanation_extra_md = coalesce(p_payload ->> 'explanation_extra_md', explanation_extra_md),
           source_label         = coalesce(p_payload ->> 'source_label', source_label),
           source_url           = coalesce(p_payload ->> 'source_url', source_url),
           is_public_sample     = coalesce((p_payload ->> 'is_public_sample')::boolean, is_public_sample),
           status               = v_status
     where id = v_id
    returning exam_id, pg_catalog.to_jsonb(mcqs.*) into v_exam_id, v_after;

    v_change_type := case when v_status = 'archived' then 'archive' else 'edit' end;
  end if;

  insert into public.mcq_revisions (mcq_id, exam_id, editor_id, change_type, before_snapshot, after_snapshot, reason)
  values (v_id, v_exam_id, v_uid, v_change_type, coalesce(v_before, '{}'::jsonb), v_after, coalesce(p_payload ->> 'reason', ''));

  perform private.log_admin_action('staff_' || v_change_type || '_mcq', null, v_exam_id, v_id);
  return v_id;
end;
$$;

create or replace function public.staff_list_reports(
  p_status  public.report_status default 'open',
  p_exam_id integer default null,
  p_limit   integer default 30,
  p_offset  integer default 0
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
  v_rows  jsonb;
begin
  if not private.is_content_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with r as (
    select
      mr.id as report_id,
      mr.mcq_id,
      mr.exam_id,
      x.short_title as job_short_title,
      s.name as subject_name,
      mr.reason,
      mr.details,
      mr.is_auto_flagged,
      mr.status,
      mr.resolution_note,
      mr.created_at,
      mr.resolved_at,
      p.username as reporter_username,
      m.question,
      m.option_a, m.option_b, m.option_c, m.option_d, m.option_e,
      m.correct_option,
      m.explanation_why_md,
      m.explanation_extra_md,
      count(*) over ()::integer as full_count
    from public.mcq_reports mr
    join public.mcqs m on m.id = mr.mcq_id
    join public.exams x on x.id = mr.exam_id
    join public.subjects s on s.id = m.subject_id
    left join public.profiles p on p.id = mr.reporter_id
    where (p_status is null or mr.status = p_status)
      and (p_exam_id is null or mr.exam_id = p_exam_id)
    order by mr.is_auto_flagged desc, mr.created_at asc
    limit v_lim offset v_off
  )
  select
    coalesce(max(r.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from r;

  return pg_catalog.jsonb_build_object(
    'total',   v_total,
    'reports', v_rows
  );
end;
$$;

create or replace function public.staff_resolve_report(
  p_report_id       bigint,
  p_status          public.report_status,
  p_resolution_note text default ''
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_rep record;
begin
  if not private.is_content_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_status not in ('resolved', 'dismissed') then
    raise exception 'invalid_resolution_status' using errcode = '22023';
  end if;

  update public.mcq_reports
     set status          = p_status,
         resolution_note = pg_catalog.substr(coalesce(p_resolution_note, ''), 1, 500),
         resolved_by     = v_uid,
         resolved_at     = pg_catalog.now()
   where id = p_report_id
  returning * into v_rep;

  if not found then
    raise exception 'report_not_found' using errcode = 'P0002';
  end if;

  if p_status = 'resolved' and not v_rep.is_auto_flagged then
    insert into public.user_notifications (user_id, exam_id, kind, title, body)
    values (
      v_rep.reporter_id,
      v_rep.exam_id,
      'report_resolved',
      'Thank you! Your MCQ report was resolved',
      coalesce(nullif(pg_catalog.btrim(p_resolution_note), ''), 'Our content team reviewed and updated the question you reported.')
    );
  end if;

  perform private.log_admin_action('resolve_mcq_report', v_rep.reporter_id, v_rep.exam_id, v_rep.mcq_id, p_resolution_note);
end;
$$;

-- ============================================================================
-- 9. Superadmin Governance Actions (Roles, Account Status, Entitlements, Reset, Audit Log)
-- ============================================================================
create or replace function public.admin_set_user_role(
  p_target_user_id uuid,
  p_new_role       public.app_role,
  p_reason         text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_old_role   public.app_role;
  v_super_cnt  integer;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin with MFA (aal2) required' using errcode = '42501';
  end if;
  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if p_target_user_id = v_uid and p_new_role <> 'superadmin' then
    raise exception 'cannot_demote_self' using errcode = '22023';
  end if;

  select p.role into v_old_role from public.profiles p where p.id = p_target_user_id for update;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;

  if v_old_role = 'superadmin' and p_new_role <> 'superadmin' then
    select count(*)::integer into v_super_cnt
      from public.profiles p
     where p.role = 'superadmin' and p.status = 'active';

    if v_super_cnt <= 1 then
      raise exception 'cannot_remove_last_superadmin' using errcode = '22023';
    end if;
  end if;

  update public.profiles
     set role = p_new_role
   where id = p_target_user_id;

  perform private.log_admin_action(
    'change_user_role',
    p_target_user_id,
    null,
    null,
    p_reason,
    pg_catalog.jsonb_build_object('old_role', v_old_role, 'new_role', p_new_role)
  );
end;
$$;

create or replace function public.admin_set_user_status(
  p_target_user_id uuid,
  p_new_status     public.account_status,
  p_reason         text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_target_user_id = v_uid then
    raise exception 'cannot_suspend_self' using errcode = '22023';
  end if;
  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  update public.profiles
     set status = p_new_status
   where id = p_target_user_id;

  perform private.log_admin_action(
    'change_user_status',
    p_target_user_id,
    null,
    null,
    p_reason,
    pg_catalog.jsonb_build_object('new_status', p_new_status)
  );
end;
$$;

create or replace function public.admin_grant_entitlement(
  p_target_user_id uuid,
  p_plan           public.entitlement_plan,
  p_exam_id        integer,
  p_valid_days     integer,
  p_reason         text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_ent_id bigint;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  insert into public.entitlements (
    user_id, exam_id, plan, status, valid_from, valid_until, provider, granted_by, notes
  )
  values (
    p_target_user_id,
    p_exam_id,
    p_plan,
    'active',
    pg_catalog.now(),
    pg_catalog.now() + make_interval(days => greatest(1, coalesce(p_valid_days, 30))),
    'manual',
    v_uid,
    p_reason
  )
  returning id into v_ent_id;

  insert into public.user_notifications (user_id, exam_id, kind, title, body)
  values (
    p_target_user_id,
    p_exam_id,
    'entitlement',
    'Your pass is now active',
    'Unlimited Prepare & Mock Tests have been activated on your account.'
  );

  perform private.log_admin_action(
    'grant_entitlement',
    p_target_user_id,
    p_exam_id,
    null,
    p_reason,
    pg_catalog.jsonb_build_object('entitlement_id', v_ent_id, 'plan', p_plan, 'valid_days', p_valid_days)
  );

  return v_ent_id;
end;
$$;

create or replace function public.admin_reset_user_job_progress(
  p_target_user_id uuid,
  p_exam_id        integer,
  p_reason         text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if pg_catalog.btrim(coalesce(p_reason, '')) = '' then
    raise exception 'reason_required' using errcode = '22023';
  end if;

  delete from public.quiz_sessions       where user_id = p_target_user_id and exam_id = p_exam_id;
  delete from public.quiz_attempts       where user_id = p_target_user_id and exam_id = p_exam_id;
  delete from public.user_mcq_progress   where user_id = p_target_user_id and exam_id = p_exam_id;
  delete from public.user_daily_activity where user_id = p_target_user_id and exam_id = p_exam_id;

  perform private.recompute_user_exam_stats(p_target_user_id, p_exam_id);

  perform private.log_admin_action('reset_user_job_progress', p_target_user_id, p_exam_id, null, p_reason);
end;
$$;

create or replace function public.admin_list_audit_logs(
  p_actor_id       uuid default null,
  p_target_user_id uuid default null,
  p_action         text default null,
  p_limit          integer default 50,
  p_offset         integer default 0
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
  v_total integer := 0;
  v_rows  jsonb;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with logs as (
    select
      al.id,
      al.actor_id,
      ap.username as actor_username,
      al.actor_role,
      al.action,
      al.target_user_id,
      tp.username as target_username,
      al.exam_id,
      al.mcq_id,
      al.reason,
      al.details,
      al.created_at,
      count(*) over ()::integer as full_count
    from private.admin_audit_log al
    left join public.profiles ap on ap.id = al.actor_id
    left join public.profiles tp on tp.id = al.target_user_id
    where (p_actor_id is null or al.actor_id = p_actor_id)
      and (p_target_user_id is null or al.target_user_id = p_target_user_id)
      and (p_action is null or al.action = p_action)
    order by al.created_at desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(l.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(l) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from logs l;

  return pg_catalog.jsonb_build_object(
    'total', v_total,
    'logs',  v_rows
  );
end;
$$;

-- Create or update a Job (`exams`) and Syllabus Subject (`subjects`) â€” Superadmin only
create or replace function public.admin_upsert_exam(p_payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id integer := (p_payload ->> 'id')::integer;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin with MFA (aal2) required' using errcode = '42501';
  end if;

  if v_id is null then
    insert into public.exams (
      agency_id, slug, roll_prefix, title, short_title, bps_scale, department, category,
      description, syllabus_summary_md, cutoff_guidance_md,
      mock_total_questions, mock_duration_minutes, marks_per_correct, negative_marking_penalty,
      passing_percentage, free_daily_mcq_limit, free_mock_limit,
      has_urdu, official_test_date, is_published, display_order
    )
    values (
      (p_payload ->> 'agency_id')::integer,
      pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'slug')),
      pg_catalog.upper(pg_catalog.btrim(coalesce(p_payload ->> 'roll_prefix', 'JOB'))),
      pg_catalog.btrim(p_payload ->> 'title'),
      pg_catalog.btrim(p_payload ->> 'short_title'),
      coalesce(p_payload ->> 'bps_scale', ''),
      coalesce(p_payload ->> 'department', ''),
      coalesce(p_payload ->> 'category', 'General'),
      coalesce(p_payload ->> 'description', ''),
      coalesce(p_payload ->> 'syllabus_summary_md', ''),
      coalesce(p_payload ->> 'cutoff_guidance_md', ''),
      coalesce((p_payload ->> 'mock_total_questions')::integer, 100),
      coalesce((p_payload ->> 'mock_duration_minutes')::integer, 90),
      coalesce((p_payload ->> 'marks_per_correct')::numeric, 1.00),
      coalesce((p_payload ->> 'negative_marking_penalty')::numeric, 0.25),
      coalesce((p_payload ->> 'passing_percentage')::numeric, 40.00),
      coalesce((p_payload ->> 'free_daily_mcq_limit')::integer, 30),
      coalesce((p_payload ->> 'free_mock_limit')::integer, 1),
      coalesce((p_payload ->> 'has_urdu')::boolean, false),
      (p_payload ->> 'official_test_date')::date,
      coalesce((p_payload ->> 'is_published')::boolean, true),
      coalesce((p_payload ->> 'display_order')::integer, 1)
    )
    returning id into v_id;
  else
    update public.exams
       set agency_id                = coalesce((p_payload ->> 'agency_id')::integer, agency_id),
           slug                     = coalesce(pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'slug')), slug),
           roll_prefix              = coalesce(pg_catalog.upper(pg_catalog.btrim(p_payload ->> 'roll_prefix')), roll_prefix),
           title                    = coalesce(pg_catalog.btrim(p_payload ->> 'title'), title),
           short_title              = coalesce(pg_catalog.btrim(p_payload ->> 'short_title'), short_title),
           bps_scale                = coalesce(p_payload ->> 'bps_scale', bps_scale),
           department               = coalesce(p_payload ->> 'department', department),
           category                 = coalesce(p_payload ->> 'category', category),
           description              = coalesce(p_payload ->> 'description', description),
           syllabus_summary_md      = coalesce(p_payload ->> 'syllabus_summary_md', syllabus_summary_md),
           cutoff_guidance_md       = coalesce(p_payload ->> 'cutoff_guidance_md', cutoff_guidance_md),
           mock_total_questions     = coalesce((p_payload ->> 'mock_total_questions')::integer, mock_total_questions),
           mock_duration_minutes    = coalesce((p_payload ->> 'mock_duration_minutes')::integer, mock_duration_minutes),
           marks_per_correct        = coalesce((p_payload ->> 'marks_per_correct')::numeric, marks_per_correct),
           negative_marking_penalty = coalesce((p_payload ->> 'negative_marking_penalty')::numeric, negative_marking_penalty),
           passing_percentage       = coalesce((p_payload ->> 'passing_percentage')::numeric, passing_percentage),
           free_daily_mcq_limit     = coalesce((p_payload ->> 'free_daily_mcq_limit')::integer, free_daily_mcq_limit),
           free_mock_limit          = coalesce((p_payload ->> 'free_mock_limit')::integer, free_mock_limit),
           has_urdu                 = coalesce((p_payload ->> 'has_urdu')::boolean, has_urdu),
           official_test_date       = case when p_payload ? 'official_test_date' then (p_payload ->> 'official_test_date')::date else official_test_date end,
           is_published             = coalesce((p_payload ->> 'is_published')::boolean, is_published),
           display_order            = coalesce((p_payload ->> 'display_order')::integer, display_order)
     where id = v_id;
  end if;

  perform private.log_admin_action('upsert_exam', null, v_id, null, '', p_payload);
  return v_id;
end;
$$;

create or replace function public.admin_upsert_subject(p_payload jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id      integer := (p_payload ->> 'id')::integer;
  v_exam_id integer := (p_payload ->> 'exam_id')::integer;
begin
  if not private.is_superadmin() then
    raise exception 'forbidden: superadmin with MFA (aal2) required' using errcode = '42501';
  end if;

  if v_id is null then
    insert into public.subjects (
      exam_id, name, slug, syllabus_weight_label, weight_pct, mock_allocation, display_order, is_active
    )
    values (
      v_exam_id,
      pg_catalog.btrim(p_payload ->> 'name'),
      pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'slug')),
      coalesce(p_payload ->> 'syllabus_weight_label', ''),
      coalesce((p_payload ->> 'weight_pct')::numeric, 0),
      coalesce((p_payload ->> 'mock_allocation')::integer, 0),
      coalesce((p_payload ->> 'display_order')::integer, 1),
      coalesce((p_payload ->> 'is_active')::boolean, true)
    )
    returning id into v_id;
  else
    update public.subjects
       set name                  = coalesce(pg_catalog.btrim(p_payload ->> 'name'), name),
           slug                  = coalesce(pg_catalog.lower(pg_catalog.btrim(p_payload ->> 'slug')), slug),
           syllabus_weight_label = coalesce(p_payload ->> 'syllabus_weight_label', syllabus_weight_label),
           weight_pct            = coalesce((p_payload ->> 'weight_pct')::numeric, weight_pct),
           mock_allocation       = coalesce((p_payload ->> 'mock_allocation')::integer, mock_allocation),
           display_order         = coalesce((p_payload ->> 'display_order')::integer, display_order),
           is_active             = coalesce((p_payload ->> 'is_active')::boolean, is_active)
     where id = v_id
    returning exam_id into v_exam_id;
  end if;

  perform private.log_admin_action('upsert_subject', null, v_exam_id, null, '', p_payload);
  return v_id;
end;
$$;

-- ============================================================================
-- 10. Explicit Staff & Admin RPC Execute Grants (`authenticated` only; internal checks enforce role + `aal2`)
-- ============================================================================
revoke all on function public.admin_whoami()                                                            from public, anon;
revoke all on function public.admin_get_platform_overview()                                             from public, anon;
revoke all on function public.admin_list_users(text, integer, public.account_status, boolean, numeric, numeric, text, integer, integer) from public, anon;
revoke all on function public.admin_get_user_360(uuid)                                                  from public, anon;
revoke all on function public.admin_get_user_job_progress(uuid, integer)                                from public, anon;
revoke all on function public.admin_list_user_sessions(uuid, integer, public.session_mode, integer, integer) from public, anon;
revoke all on function public.admin_get_session_detail(uuid)                                            from public, anon;
revoke all on function public.admin_get_job_analytics(integer)                                          from public, anon;
revoke all on function public.admin_fix_mcq_key(bigint, char, text, text, text)                         from public, anon;
revoke all on function public.staff_upsert_mcq(jsonb)                                                   from public, anon;
revoke all on function public.staff_list_reports(public.report_status, integer, integer, integer)       from public, anon;
revoke all on function public.staff_resolve_report(bigint, public.report_status, text)                  from public, anon;
revoke all on function public.admin_set_user_role(uuid, public.app_role, text)                          from public, anon;
revoke all on function public.admin_set_user_status(uuid, public.account_status, text)                  from public, anon;
revoke all on function public.admin_grant_entitlement(uuid, public.entitlement_plan, integer, integer, text) from public, anon;
revoke all on function public.admin_reset_user_job_progress(uuid, integer, text)                        from public, anon;
revoke all on function public.admin_list_audit_logs(uuid, uuid, text, integer, integer)                 from public, anon;
revoke all on function public.admin_upsert_exam(jsonb)                                                  from public, anon;
revoke all on function public.admin_upsert_subject(jsonb)                                               from public, anon;

grant execute on function public.admin_whoami()                                                            to authenticated;
grant execute on function public.admin_get_platform_overview()                                             to authenticated;
grant execute on function public.admin_list_users(text, integer, public.account_status, boolean, numeric, numeric, text, integer, integer) to authenticated;
grant execute on function public.admin_get_user_360(uuid)                                                  to authenticated;
grant execute on function public.admin_get_user_job_progress(uuid, integer)                                to authenticated;
grant execute on function public.admin_list_user_sessions(uuid, integer, public.session_mode, integer, integer) to authenticated;
grant execute on function public.admin_get_session_detail(uuid)                                            to authenticated;
grant execute on function public.admin_get_job_analytics(integer)                                          to authenticated;
grant execute on function public.admin_fix_mcq_key(bigint, char, text, text, text)                         to authenticated;
grant execute on function public.staff_upsert_mcq(jsonb)                                                   to authenticated;
grant execute on function public.staff_list_reports(public.report_status, integer, integer, integer)       to authenticated;
grant execute on function public.staff_resolve_report(bigint, public.report_status, text)                  to authenticated;
grant execute on function public.admin_set_user_role(uuid, public.app_role, text)                          to authenticated;
grant execute on function public.admin_set_user_status(uuid, public.account_status, text)                  to authenticated;
grant execute on function public.admin_grant_entitlement(uuid, public.entitlement_plan, integer, integer, text) to authenticated;
grant execute on function public.admin_reset_user_job_progress(uuid, integer, text)                        to authenticated;
grant execute on function public.admin_list_audit_logs(uuid, uuid, text, integer, integer)                 to authenticated;
grant execute on function public.admin_upsert_exam(jsonb)                                                  to authenticated;
grant execute on function public.admin_upsert_subject(jsonb)                                               to authenticated;

commit;


-- >>> 0010_analytics_views_and_cron.sql
-- ============================================================================
-- 0010_analytics_views_and_cron.sql
-- Purpose: High-Scale Materialized Views (`private.mv_job_daily`,
--          `private.mv_item_psychometrics`) with Unique Indexes for Lock-Free
--          `REFRESH MATERIALIZED VIEW CONCURRENTLY`, Psychometric Wrong-Key
--          Auto-Flagger, Stale Session Auto-Grader (`expire_stale_sessions`),
--          and `pg_cron` Background Schedules.
-- ============================================================================

begin;

-- ============================================================================
-- 1. Materialized View: Daily Cohort Rollup per Job (`private.mv_job_daily`)
-- ============================================================================
create materialized view if not exists private.mv_job_daily as
select
  uda.exam_id,
  uda.day,
  count(distinct uda.user_id)::integer as active_users,
  sum(uda.answers_count)::bigint       as total_answers,
  sum(uda.correct_count)::bigint       as total_correct,
  sum(uda.mocks_completed)::integer    as total_mocks,
  sum(uda.study_seconds)::bigint       as total_study_seconds
from public.user_daily_activity uda
where uda.answers_count > 0 or uda.mocks_completed > 0
group by uda.exam_id, uda.day;

-- Unique index required for `REFRESH MATERIALIZED VIEW CONCURRENTLY`
create unique index if not exists idx_mv_job_daily_pk
  on private.mv_job_daily(exam_id, day);

-- ============================================================================
-- 2. Materialized View: MCQ Item Psychometrics (`private.mv_item_psychometrics`)
--    Computes Difficulty (`p_value`), Distractor Shares (`pct_a`..`pct_e`),
--    Avg Time (`avg_time_ms`), and Auto-Flag (`suspect_wrong_key`) when:
--      attempts >= 20 AND p_value < 0.20 AND max_wrong_distractor_share > 0.50!
-- ============================================================================
create materialized view if not exists private.mv_item_psychometrics as
with agg as (
  select
    si.mcq_id,
    count(*)::integer                                                as attempts,
    count(*) filter (where si.is_correct = true)::integer            as correct_cnt,
    count(*) filter (where si.selected_option = 'A')::integer        as cnt_a,
    count(*) filter (where si.selected_option = 'B')::integer        as cnt_b,
    count(*) filter (where si.selected_option = 'C')::integer        as cnt_c,
    count(*) filter (where si.selected_option = 'D')::integer        as cnt_d,
    count(*) filter (where si.selected_option = 'E')::integer        as cnt_e,
    coalesce(round(avg(si.time_spent_ms)), 0)::integer               as avg_time_ms
  from public.session_items si
  join public.quiz_sessions qs on qs.id = si.session_id
  where si.selected_option is not null
    and (qs.mode = 'prepare' or qs.submitted_at is not null)
  group by si.mcq_id
)
select
  m.id as mcq_id,
  m.exam_id,
  m.subject_id,
  m.correct_option,
  coalesce(a.attempts, 0) as attempts,
  case when coalesce(a.attempts, 0) > 0 then round(a.correct_cnt::numeric / a.attempts, 4) else null end as p_value,
  case when coalesce(a.attempts, 0) > 0 then round(100.0 * a.cnt_a / a.attempts, 1) else 0 end as pct_a,
  case when coalesce(a.attempts, 0) > 0 then round(100.0 * a.cnt_b / a.attempts, 1) else 0 end as pct_b,
  case when coalesce(a.attempts, 0) > 0 then round(100.0 * a.cnt_c / a.attempts, 1) else 0 end as pct_c,
  case when coalesce(a.attempts, 0) > 0 then round(100.0 * a.cnt_d / a.attempts, 1) else 0 end as pct_d,
  case when coalesce(a.attempts, 0) > 0 then round(100.0 * a.cnt_e / a.attempts, 1) else 0 end as pct_e,
  coalesce(a.avg_time_ms, 0) as avg_time_ms,
  (
    coalesce(a.attempts, 0) >= 20
    and (a.correct_cnt::numeric / a.attempts) < 0.20
    and (
      greatest(
        case when m.correct_option <> 'A' then a.cnt_a else 0 end,
        case when m.correct_option <> 'B' then a.cnt_b else 0 end,
        case when m.correct_option <> 'C' then a.cnt_c else 0 end,
        case when m.correct_option <> 'D' then a.cnt_d else 0 end,
        case when m.correct_option <> 'E' then a.cnt_e else 0 end
      )::numeric / a.attempts
    ) > 0.50
  ) as suspect_wrong_key
from public.mcqs m
left join agg a on a.mcq_id = m.id
where m.status = 'verified' and m.is_canary = false;

create unique index if not exists idx_mv_item_psychometrics_pk
  on private.mv_item_psychometrics(mcq_id);

create index if not exists idx_mv_item_psychometrics_exam_suspect
  on private.mv_item_psychometrics(exam_id, suspect_wrong_key, attempts desc);

-- Superadmin RPC to inspect Item Psychometrics & Suspect Keys (`/admin/mcqs/psychometrics`)
create or replace function public.admin_list_item_psychometrics(
  p_exam_id      integer,
  p_suspect_only boolean default false,
  p_limit        integer default 50,
  p_offset       integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lim   integer := least(100, greatest(1, coalesce(p_limit, 50)));
  v_off   integer := greatest(0, coalesce(p_offset, 0));
  v_total integer := 0;
  v_rows  jsonb;
begin
  if not private.is_content_staff() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with items as (
    select
      mv.mcq_id,
      s.name as subject_name,
      m.question,
      mv.correct_option,
      mv.attempts,
      mv.p_value,
      mv.pct_a, mv.pct_b, mv.pct_c, mv.pct_d, mv.pct_e,
      mv.avg_time_ms,
      mv.suspect_wrong_key,
      count(*) over ()::integer as full_count
    from private.mv_item_psychometrics mv
    join public.mcqs m on m.id = mv.mcq_id
    join public.subjects s on s.id = mv.subject_id
    where mv.exam_id = p_exam_id
      and (not p_suspect_only or mv.suspect_wrong_key = true)
    order by mv.suspect_wrong_key desc, mv.p_value asc nulls last, mv.attempts desc
    limit v_lim offset v_off
  )
  select
    coalesce(max(i.full_count), 0),
    coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) - 'full_count'), '[]'::jsonb)
  into v_total, v_rows
  from items i;

  return pg_catalog.jsonb_build_object(
    'total', v_total,
    'items', v_rows
  );
end;
$$;

revoke all on function public.admin_list_item_psychometrics(integer, boolean, integer, integer) from public, anon;
grant execute on function public.admin_list_item_psychometrics(integer, boolean, integer, integer) to authenticated;

-- ============================================================================
-- 3. Background Maintenance Jobs (`private` schema, invoked by `pg_cron`)
-- ============================================================================

-- A) Auto-submit expired Mocks (after 30s grace window) & abandon stale Prepare sessions (>48h idle)
create or replace function private.expire_stale_sessions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r       record;
  v_count integer := 0;
begin
  -- 1. Auto-grade expired Mocks so closed-tab mocks still get scored fairly
  for r in
    select qs.id
      from public.quiz_sessions qs
     where qs.mode in ('mock_full', 'mock_mini')
       and qs.status = 'active'
       and qs.submitted_at is null
       and qs.expires_at is not null
       and qs.expires_at < (pg_catalog.now() - interval '30 seconds')
     order by qs.expires_at asc
     limit 100
  loop
    perform private.grade_mock_session(r.id, null, true);
    v_count := v_count + 1;
  end loop;

  -- 2. Mark idle Prepare sessions (>48h without activity) as `abandoned`
  update public.quiz_sessions
     set status = 'abandoned'
   where mode   = 'prepare'
     and status = 'active'
     and last_saved_at < (pg_catalog.now() - interval '48 hours');

  -- 3. Expire lapsed paid entitlements
  update public.entitlements
     set status = 'expired'
   where status = 'active'
     and valid_until < pg_catalog.now();

  -- 4. Prune rate-limit buckets older than 2 hours
  delete from private.rate_limit_buckets
   where window_start < (pg_catalog.now() - interval '2 hours');

  return v_count;
end;
$$;

-- B) Refresh Materialized Views & Auto-Flag Suspect Answer Keys into `mcq_reports`
create or replace function private.refresh_analytics_and_flag_items()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff_id uuid;
begin
  refresh materialized view concurrently private.mv_job_daily;
  refresh materialized view concurrently private.mv_item_psychometrics;

  select p.id into v_staff_id
    from public.profiles p
   where p.role in ('superadmin', 'moderator') and p.status = 'active'
   order by (p.role = 'superadmin') desc, p.created_at asc
   limit 1;

  -- Auto-open a moderation ticket if an item is statistically flagged (`p < 0.20` & 1 distractor `> 50%`)
  if v_staff_id is not null then
    insert into public.mcq_reports (mcq_id, exam_id, reporter_id, reason, details, is_auto_flagged)
    select
      mv.mcq_id,
      mv.exam_id,
      v_staff_id,
      'wrong_answer'::public.report_reason,
      pg_catalog.format(
        'Auto-flagged by psychometrics: %s attempts, p-value=%s (A=%s%%, B=%s%%, C=%s%%, D=%s%%; keyed=%s)',
        mv.attempts, mv.p_value, mv.pct_a, mv.pct_b, mv.pct_c, mv.pct_d, mv.correct_option
      ),
      true
    from private.mv_item_psychometrics mv
    where mv.suspect_wrong_key = true
      and not exists (
        select 1 from public.mcq_reports mr
         where mr.mcq_id = mv.mcq_id
           and mr.is_auto_flagged = true
      );
  end if;
end;
$$;

-- ============================================================================
-- 4. Register `pg_cron` Schedules (Safe Conditional Block â€” runs when `pg_cron` is enabled)
-- ============================================================================
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- Every minute: auto-submit expired Mocks & prune rate-limit buckets
    perform cron.schedule(
      'quiz_expire_stale_sessions',
      '* * * * *',
      'select private.expire_stale_sessions();'
    );

    -- Every 15 minutes: refresh analytics MVs concurrently & auto-flag suspect answer keys
    perform cron.schedule(
      'quiz_refresh_analytics_mvs',
      '*/15 * * * *',
      'select private.refresh_analytics_and_flag_items();'
    );
  end if;
end
$$;

commit;


-- >>> 0001_initial_catalog_seed.sql
-- ============================================================================
-- db/seed/0001_initial_catalog_seed.sql
-- Purpose: Idempotent initial catalog seed for Pakistani Testing Agencies and
--          the first two flagship Job Tracks:
--            1) PPSC Intelligence Officer (BS-16) â€” 100 MCQs, 90 min, -0.25
--            2) PSCA Police Communication Officer (PCO 2026) â€” 100 MCQs, 90 min, 0.00
-- ============================================================================

begin;

-- 1. Testing Agencies (`theme_accent` maps to Kashi & Kaghaz design tokens in UI_UX_DESIGN_LANGUAGE.md Â§6.4)
insert into public.agencies (slug, name, short_name, theme_accent, website_url, display_order)
values
  ('ppsc', 'Punjab Public Service Commission',     'PPSC', 'lapis',    'https://www.ppsc.gop.pk', 1),
  ('psca', 'Punjab Safe Cities Authority',         'PSCA', 'firoza',   'https://psca.gop.pk',     2),
  ('fpsc', 'Federal Public Service Commission',    'FPSC', 'sabz',     'https://www.fpsc.gov.pk', 3),
  ('nts',  'National Testing Service â€” Pakistan',  'NTS',  'turmeric', 'https://www.nts.org.pk',  4)
on conflict (slug) do update
  set name          = excluded.name,
      short_name    = excluded.short_name,
      theme_accent  = excluded.theme_accent,
      website_url   = excluded.website_url,
      display_order = excluded.display_order;

-- 2. Flagship Job Track #1: PPSC Intelligence Officer (BS-16)
insert into public.exams (
  agency_id, slug, roll_prefix, title, short_title, bps_scale, department, category,
  description, mock_total_questions, mock_duration_minutes,
  marks_per_correct, negative_marking_penalty, passing_percentage,
  free_daily_mcq_limit, free_mock_limit, has_urdu, is_published, display_order
)
values (
  (select id from public.agencies where slug = 'ppsc'),
  'ppsc-intelligence-officer-bs16',
  'PPSC-IO',
  'PPSC Intelligence Officer (BS-16)',
  'PPSC Intelligence Officer',
  'BS-16',
  'Special Branch, Punjab Police',
  'Law Enforcement & General Ability',
  'One-Paper 100-MCQ competitive screening test across 10 general ability subjects with 0.25 negative marking.',
  100,
  90,
  1.00,
  0.25,
  40.00,
  30,
  1,
  true,
  true,
  1
)
on conflict (slug) do update
  set title                    = excluded.title,
      short_title              = excluded.short_title,
      bps_scale                = excluded.bps_scale,
      department               = excluded.department,
      mock_total_questions     = excluded.mock_total_questions,
      mock_duration_minutes    = excluded.mock_duration_minutes,
      negative_marking_penalty = excluded.negative_marking_penalty,
      has_urdu                 = excluded.has_urdu;

-- PPSC Intelligence Officer (BS-16) â€” 10 Syllabus Subjects
with ppsc_exam as (
  select id as exam_id from public.exams where slug = 'ppsc-intelligence-officer-bs16'
)
insert into public.subjects (exam_id, name, slug, syllabus_weight_label, weight_pct, mock_allocation, display_order)
select
  ppsc_exam.exam_id, v.name, v.slug, v.w_label, v.w_pct, v.alloc, v.ord
from ppsc_exam
cross join (
  values
    ('Pakistan Studies',           'pakistan-studies',           '15%', 15.00, 15, 1),
    ('Current Affairs',            'current-affairs',            '15%', 15.00, 15, 2),
    ('General Knowledge',          'general-knowledge',          '15%', 15.00, 15, 3),
    ('Islamic Studies',            'islamic-studies',            '10%', 10.00, 10, 4),
    ('English',                    'english',                    '10%', 10.00, 10, 5),
    ('Everyday Science',           'everyday-science',           '10%', 10.00, 10, 6),
    ('Basic Computer Studies',     'basic-computer-studies',     '10%', 10.00, 10, 7),
    ('Basic Mathematics',          'basic-mathematics',          '5%',   5.00,  5, 8),
    ('Geography',                  'geography',                  '5%',   5.00,  5, 9),
    ('Urdu',                       'urdu',                       '5%',   5.00,  5, 10)
) as v(name, slug, w_label, w_pct, alloc, ord)
on conflict (exam_id, slug) do update
  set name                  = excluded.name,
      syllabus_weight_label = excluded.syllabus_weight_label,
      weight_pct            = excluded.weight_pct,
      mock_allocation       = excluded.mock_allocation,
      display_order         = excluded.display_order;

-- 3. Flagship Job Track #2: PSCA Police Communication Officer (PCO 2026)
insert into public.exams (
  agency_id, slug, roll_prefix, title, short_title, bps_scale, department, category,
  description, mock_total_questions, mock_duration_minutes,
  marks_per_correct, negative_marking_penalty, passing_percentage,
  free_daily_mcq_limit, free_mock_limit, has_urdu, is_published, display_order
)
values (
  (select id from public.agencies where slug = 'psca'),
  'psca-pco-2026',
  'PSCA-PCO',
  'PSCA Safe City Police Communication Officer (PCO)',
  'PSCA Safe City PCO',
  'Contract / Equivalent BS-14+',
  'Punjab Safe Cities Authority',
  'IT, Telecom & Operations',
  'Technical & analytical 100-MCQ screening test covering IT & Networking, Computer/MS Office, AI, Data Science, English, IQ, and Pakistan Affairs with zero negative marking.',
  100,
  90,
  1.00,
  0.00,
  50.00,
  30,
  1,
  true,
  true,
  2
)
on conflict (slug) do update
  set title                    = excluded.title,
      short_title              = excluded.short_title,
      bps_scale                = excluded.bps_scale,
      department               = excluded.department,
      mock_total_questions     = excluded.mock_total_questions,
      mock_duration_minutes    = excluded.mock_duration_minutes,
      negative_marking_penalty = excluded.negative_marking_penalty,
      has_urdu                 = excluded.has_urdu;

-- PSCA Safe City PCO â€” 7 Syllabus Subjects
with psca_exam as (
  select id as exam_id from public.exams where slug = 'psca-pco-2026'
)
insert into public.subjects (exam_id, name, slug, syllabus_weight_label, weight_pct, mock_allocation, display_order)
select
  psca_exam.exam_id, v.name, v.slug, v.w_label, v.w_pct, v.alloc, v.ord
from psca_exam
cross join (
  values
    ('Basic Computer & MS Office', 'basic-computer-ms-office', '30%', 30.00, 30, 1),
    ('IT & Networking',            'it-and-networking',        '25%', 25.00, 25, 2),
    ('English',                    'english',                  '12%', 12.00, 12, 3),
    ('Pakistan & Current Affairs', 'pakistan-current-affairs', '10%', 10.00, 10, 4),
    ('Data Sciences',              'data-sciences',            '8%',   8.00,  8, 5),
    ('Artificial Intelligence',    'artificial-intelligence',  '8%',   8.00,  8, 6),
    ('IQ & Analytical Reasoning',  'iq-analytical-reasoning',  '7%',   7.00,  7, 7)
) as v(name, slug, w_label, w_pct, alloc, ord)
on conflict (exam_id, slug) do update
  set name                  = excluded.name,
      syllabus_weight_label = excluded.syllabus_weight_label,
      weight_pct            = excluded.weight_pct,
      mock_allocation       = excluded.mock_allocation,
      display_order         = excluded.display_order;

commit;

