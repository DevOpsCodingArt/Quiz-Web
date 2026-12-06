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
  syllabus_weight_label text not null default '',        -- e.g. '20%' or '15–20 MCQs'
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
  is_canary            boolean not null default false,   -- Anti-scraper watermark item (Spec §7 #16)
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
