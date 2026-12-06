# Supabase Data Isolation, Roles and Superadmin Spec

> **Version:** 1.1 · **Date:** 6 Dec 2026 · **Backend:** Supabase (Auth + Postgres + RLS + RPC + pg_cron + Storage)
> **Read with:** [PRODUCT_RESEARCH_UX_SPEC.md](./PRODUCT_RESEARCH_UX_SPEC.md) (product & flows) · [UI_UX_DESIGN_LANGUAGE.md](./UI_UX_DESIGN_LANGUAGE.md) (visual & typography)
> **Authority:** Single source of truth for the PostgreSQL schema, RLS policies, RPCs, Superadmin console, and source data migration.

---

## 0. Summary

| Requirement | How we guarantee it |
|---|---|
| **User ↔ User isolation:** nobody sees another person's answers or progress | RLS on every user table (`user_id = auth.uid()`). **No client writes at all.** Every write goes through `SECURITY DEFINER` RPCs that take the user from `auth.uid()`, never from a parameter. |
| **Job ↔ Job MCQ isolation:** a PPSC MCQ can never appear in a PSCA session | Each MCQ belongs to exactly **one job**. **Composite foreign keys** `(mcq_id, exam_id)` on every table that references an MCQ, so the database itself rejects a cross-job mix. |
| **Job ↔ Job progress isolation:** each job has its own separate progress | Every progress, stats, session and attempt row is keyed by **`(user_id, exam_id)`**. Nothing is shared between jobs (this settles open question 3 in the product spec). |
| **A user can easily see one job's progress** | One RPC, `get_job_progress(exam_id)`, returns the whole dashboard from pre-computed stats tables in under 50 ms. The UI has a job context, so every screen and cache key is scoped to one job. |
| **Superadmin sees everyone's progress in detail** | `admin_*` RPCs, gated by `role = 'superadmin'` **and MFA (`aal2`)**. They reuse **the exact same progress builder** the user sees. **Every view is written to an audit log.** |

---

## 1. Roles and Permissions

### 1.1 Roles
| Role | Who | Purpose |
|---|---|---|
| `candidate` | Every signup (default) | Prepare, Mock, own Progress |
| `moderator` | Content team | MCQ editing, report queue, guides. **Cannot see user progress or personal data.** |
| `superadmin` | Founders / ops (2–3 people max) | Everything, including **all users' detailed progress**, analytics, payments, role management |
| `support` *(P1)* | Customer support | Read-only User 360 (masked email/phone), no exports, no role changes |

### 1.2 Permission matrix
| Action | candidate | moderator | support (P1) | superadmin |
|---|:-:|:-:|:-:|:-:|
| Read own profile / jobs / progress | ✅ | ✅ | ✅ | ✅ |
| Read other users' progress | ❌ | ❌ | ✅ masked, audited | ✅ audited |
| Read MCQ answer key directly | ❌ (only via answer-check RPC) | ✅ | ❌ | ✅ |
| Create / edit / archive MCQs | ❌ | ✅ | ❌ | ✅ |
| Resolve MCQ reports | ❌ | ✅ | ❌ | ✅ |
| Create / edit jobs, syllabus weights, mock pattern | ❌ | ❌ | ❌ | ✅ |
| Platform and per-job analytics | ❌ | content stats only | ❌ | ✅ |
| Reset a user's job progress, extend a pass, suspend | ❌ | ❌ | ❌ | ✅ audited |
| Change roles | ❌ | ❌ | ❌ | ✅ audited, cannot demote self |
| Export CSV of users / progress | ❌ | ❌ | ❌ | ✅ audited |
| Read audit log | ❌ | ❌ | ❌ | ✅ |

**Rules:**
- Superadmin accounts **must use MFA (TOTP)** through Supabase Auth MFA. Every admin RPC checks `auth.jwt()->>'aal' = 'aal2'`.
- **No "log in as user" impersonation.** Use a read-only **"View as user"** instead. It renders the user's own progress page from admin RPC data, so the admin never acts with the user's identity.
- `service_role` key: **server-only** (ETL, webhooks, cron). Never in the browser, never in `NEXT_PUBLIC_*`.

---

## 2. Isolation Architecture

```mermaid
flowchart LR
    subgraph Client["Browser - anon key + user JWT"]
      UI[Next.js app]
    end
    subgraph API["PostgREST exposed: public schema"]
      T1["Read-only tables via RLS: exams, subjects, own progress"]
      R1["User RPCs: create_prepare_session, check_prepare_answer, get_job_progress..."]
      R2["Admin RPCs: admin_* - superadmin + aal2 + audit"]
    end
    subgraph Private["private schema - NOT exposed"]
      H["Helpers: is_superadmin, has_job_access, build_job_progress"]
      A[admin_audit_log]
    end
    subgraph Locked["No client grants"]
      M["mcqs - answer key"]
    end
    UI --> T1
    UI --> R1
    UI --> R2
    R1 --> H
    R2 --> H
    R2 --> A
    R1 --> M
```

**Four layers of defense (any one of them alone blocks a leak):**
1. **Grants:** `anon` and `authenticated` get **no** privileges on `mcqs` or on any write path. Only `SELECT` on safe tables.
2. **RLS:** row filters on every exposed table (`user_id = (select auth.uid())`).
3. **Composite foreign keys:** the database **physically cannot** store a PSCA MCQ under a PPSC session or progress row.
4. **RPC guards:** each function re-checks ownership, job access and session state, and takes the user ID only from `auth.uid()`.

---

## 3. Canonical PostgreSQL Schema (Standalone)

### 3.1 Extensions, Private Schema, Profiles & Catalog
```sql
create extension if not exists pg_trgm;

create schema if not exists private;              -- NEVER added to PostgREST exposed schemas
revoke all on schema private from anon, authenticated;

create type public.app_role as enum ('candidate','moderator','support','superadmin');

-- 1. User Profiles (1:1 synced via AFTER INSERT trigger on auth.users)
create table public.profiles (
  id                uuid primary key references auth.users(id) on delete cascade,
  username          text unique not null,
  full_name         text not null default '',
  role              public.app_role not null default 'candidate',
  status            text not null default 'active' check (status in ('active','suspended','deleted')),
  phone             text,
  city              text default 'Lahore',
  timezone          text not null default 'Asia/Karachi',
  preferred_theme   text not null default 'system' check (preferred_theme in ('system','kaghaz','lalten')),
  show_urdu_default boolean not null default true,
  active_exam_id    integer,
  streak_days       integer not null default 0,
  last_active_date  date,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- 2. Agencies & Exam (Job) Tracks
create table public.agencies (
  id         serial primary key,
  slug       text unique not null,                -- 'ppsc', 'psca', 'fpsc', 'nts'
  name       text not null,
  short_name text not null
);

create table public.exams (
  id                       serial primary key,
  agency_id                integer not null references public.agencies(id) on delete restrict,
  slug                     text unique not null,  -- e.g. 'ppsc-intelligence-officer-bs16'
  title                    text not null,
  short_title              text not null,
  bps_scale                text not null default '',
  category                 text not null default 'General',
  description              text not null default '',
  mock_total_questions     integer not null default 100,
  mock_duration_minutes    integer not null default 90,
  negative_marking_penalty numeric(4,2) not null default 0.25,
  has_urdu                 boolean not null default false,
  total_mcqs               integer not null default 0,
  official_test_date       date,
  is_published             boolean not null default true,
  display_order            integer not null default 1,
  created_at               timestamptz not null default now()
);

alter table public.profiles
  add constraint fk_profiles_active_exam
  foreign key (active_exam_id) references public.exams(id) on delete set null;

-- 3. Job-Scoped Syllabus Subjects (Composite key enforces Job <-> Subject isolation)
create table public.subjects (
  id              serial primary key,
  exam_id         integer not null references public.exams(id) on delete restrict,
  name            text not null,
  slug            text not null,
  syllabus_weight text not null default '',
  mock_allocation integer not null default 0,
  question_count  integer not null default 0,
  display_order   integer not null default 1,
  unique (exam_id, name),
  unique (exam_id, slug),
  unique (id, exam_id)
);
create index idx_subjects_exam_order on public.subjects(exam_id, display_order);

-- 4. MCQs (Composite FK guarantees subject belongs to the exact same job)
create table public.mcqs (
  id                   bigserial primary key,
  exam_id              integer not null references public.exams(id) on delete restrict,
  subject_id           integer not null,
  subject_seq          integer not null,
  external_source_id   integer,
  content_hash         text not null,             -- SHA-256 of normalized stem + correct answer
  question             text not null,
  question_urdu        text not null default '',
  option_a             text not null,
  option_b             text not null,
  option_c             text not null default '',
  option_d             text not null default '',
  option_e             text not null default '',
  correct_option       char(1) not null check (correct_option in ('A','B','C','D','E')),
  correct_answer       text not null,
  explanation_why_md   text not null default '',
  explanation_extra_md text not null default '',
  source_label         text not null default '',
  source_url           text not null default '',
  occurrence_count     integer not null default 1,
  status               text not null default 'verified' check (status in ('verified','needs_review','archived')),
  search_tsv           tsvector generated always as (
    setweight(to_tsvector('english', coalesce(question, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(correct_answer, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(explanation_why_md, '')), 'C')
  ) stored,
  created_at           timestamptz not null default now(),
  unique (id, exam_id),
  unique (exam_id, external_source_id),
  unique (exam_id, content_hash),
  foreign key (subject_id, exam_id) references public.subjects(id, exam_id) on delete restrict
);
create index idx_mcqs_exam_subj_seq on public.mcqs(exam_id, subject_id, subject_seq) where status = 'verified';
create index idx_mcqs_search_tsv    on public.mcqs using gin(search_tsv);
create index idx_mcqs_question_trgm on public.mcqs using gin(question gin_trgm_ops);

-- 5. Concept & Syllabus Guides
create table public.concept_guides (
  id            serial primary key,
  exam_id       integer references public.exams(id) on delete set null, -- null = cross-job guide
  slug          text unique not null,
  title         text not null,
  summary       text not null default '',
  category      text not null default 'Syllabus',
  content_md    text not null,
  read_minutes  integer not null default 10,
  is_published  boolean not null default true,
  display_order integer not null default 1,
  updated_at    timestamptz not null default now()
);
```

### 3.2 Job Enrollment, Sessions, Progress & Rollups (Strict Job ↔ Job Isolation)
```sql
-- 6. User Job Enrollments ("My Jobs" + per-job roll number & targets)
create table public.user_exam_enrollments (
  user_id          uuid    not null references public.profiles(id) on delete cascade,
  exam_id          integer not null references public.exams(id)    on delete restrict,
  roll_seq         serial  not null,              -- renders admit-card roll no e.g. PPSC-IO-00427
  test_date        date,
  target_score     integer not null default 85 check (target_score between 33 and 100),
  status           text not null default 'active' check (status in ('active','archived')),
  prepare_defaults jsonb not null default '{}'::jsonb,
  enrolled_at      timestamptz not null default now(),
  last_active_at   timestamptz,
  primary key (user_id, exam_id)
);

-- 7. Active & Historical Quiz Sessions (Prepare + Full/Mini Mocks)
create table public.quiz_sessions (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid    not null,
  exam_id            integer not null,
  mode               text    not null check (mode in ('prepare','mock_full','mock_mini')),
  status             text    not null default 'active' check (status in ('active','completed','expired','abandoned')),
  title              text    not null,
  config             jsonb   not null default '{}'::jsonb,
  negative_marking   boolean not null default false,
  time_limit_seconds integer,                     -- null = untimed prepare session
  active_seconds     integer not null default 0,  -- thinking time (supports pause-on-reveal)
  started_at         timestamptz not null default now(),
  expires_at         timestamptz,
  submitted_at       timestamptz,
  unique (id, user_id, exam_id),
  foreign key (user_id, exam_id) references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);
create index idx_quiz_sessions_user_exam on public.quiz_sessions(user_id, exam_id, started_at desc);

-- 8. Session Items (Replaces arrays; composite FK blocks cross-job MCQ leaks)
create table public.session_items (
  session_id      uuid    not null,
  user_id         uuid    not null,
  exam_id         integer not null,
  seq_no          integer not null,
  mcq_id          bigint  not null,
  subject_id      integer not null,
  option_layout   char(1)[] not null,             -- e.g. {C,A,D,B}
  selected_option char(1),
  is_correct      boolean,
  is_marked       boolean not null default false,
  confidence      text check (confidence in ('sure','guess')),
  time_spent_ms   integer,
  answered_at     timestamptz,
  primary key (session_id, seq_no),
  unique (session_id, mcq_id),
  foreign key (session_id, user_id, exam_id) references public.quiz_sessions(id, user_id, exam_id) on delete cascade,
  foreign key (mcq_id, exam_id) references public.mcqs(id, exam_id) on delete restrict
);
create index idx_session_items_user_exam on public.session_items(user_id, exam_id, answered_at desc);

-- 9. Completed Attempt Summaries
create table public.quiz_attempts (
  id                bigserial primary key,
  session_id        uuid unique references public.quiz_sessions(id) on delete set null,
  user_id           uuid    not null,
  exam_id           integer not null,
  mode              text    not null,
  title             text    not null,
  total_questions   integer not null,
  attempted         integer not null,
  correct           integer not null,
  wrong             integer not null,
  skipped           integer not null,
  negative_marking  boolean not null,
  penalty_per_wrong numeric(4,2) not null default 0.25,
  raw_score         numeric(6,2) not null,
  final_score       numeric(6,2) not null,
  percentage        numeric(5,1) not null,
  duration_seconds  integer not null default 0,
  created_at        timestamptz not null default now(),
  foreign key (user_id, exam_id) references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);
create index idx_attempts_user_exam on public.quiz_attempts(user_id, exam_id, created_at desc);

-- 10. Per-User × Per-Job MCQ Mastery & Spaced Repetition
create table public.user_mcq_progress (
  user_id             uuid    not null,
  mcq_id              bigint  not null,
  exam_id             integer not null,
  bookmarked          boolean not null default false,
  times_attempted     integer not null default 0,
  times_correct       integer not null default 0,
  times_wrong         integer not null default 0,
  consecutive_correct integer not null default 0,
  state               text    not null default 'unseen'
                      check (state in ('unseen','correct1','wrong','recovering','mastered')),
  seen_in_mock        boolean not null default false,
  first_seen_at       timestamptz,
  next_review_at      timestamptz,
  user_note           text    not null default '',
  updated_at          timestamptz not null default now(),
  primary key (user_id, mcq_id),
  foreign key (user_id, exam_id) references public.user_exam_enrollments(user_id, exam_id) on delete cascade,
  foreign key (mcq_id, exam_id)  references public.mcqs(id, exam_id) on delete restrict
);
create index idx_ump_user_exam_state on public.user_mcq_progress(user_id, exam_id, state);
create index idx_ump_review_due on public.user_mcq_progress(user_id, exam_id, next_review_at) where next_review_at is not null;

-- 11. Fast Per-Job Rollup Tables (Read in <50ms by get_job_progress & User 360)
create table public.user_exam_stats (
  user_id         uuid    not null,
  exam_id         integer not null,
  seen            integer not null default 0,
  mastered        integer not null default 0,
  wrong_pool      integer not null default 0,
  answers_total   integer not null default 0,
  answers_correct integer not null default 0,
  study_seconds   bigint  not null default 0,
  mocks_taken     integer not null default 0,
  last_mock_pct   numeric(5,1),
  readiness       numeric(5,1) not null default 0,
  updated_at      timestamptz not null default now(),
  primary key (user_id, exam_id),
  foreign key (user_id, exam_id) references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);

create table public.user_subject_stats (
  user_id         uuid    not null,
  exam_id         integer not null,
  subject_id      integer not null,
  seen            integer not null default 0,
  mastered        integer not null default 0,
  answers_total   integer not null default 0,
  answers_correct integer not null default 0,
  primary key (user_id, exam_id, subject_id),
  foreign key (user_id, exam_id)    references public.user_exam_enrollments(user_id, exam_id) on delete cascade,
  foreign key (subject_id, exam_id) references public.subjects(id, exam_id) on delete restrict
);

create table public.user_daily_activity (
  user_id uuid    not null,
  exam_id integer not null,
  day     date    not null,                       -- computed in Asia/Karachi
  answers integer not null default 0,
  correct integer not null default 0,
  seconds integer not null default 0,
  primary key (user_id, exam_id, day),
  foreign key (user_id, exam_id) references public.user_exam_enrollments(user_id, exam_id) on delete cascade
);

-- 12. Crowdsourced MCQ Moderation Queue
create table public.mcq_reports (
  id          bigserial primary key,
  mcq_id      bigint  not null references public.mcqs(id) on delete restrict,
  reporter_id uuid    not null references public.profiles(id) on delete cascade,
  reason      text    not null check (reason in ('wrong_answer','typo','duplicate','unclear','no_explanation','other')),
  details     text    not null default '',
  status      text    not null default 'open' check (status in ('open','resolved','dismissed')),
  resolved_by uuid    references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  resolved_at timestamptz
);
```

### 3.3 Never Hard-Delete Content
- FKs to `mcqs`, `subjects`, and `exams` use `ON DELETE RESTRICT` so deleting a content item can **never** cascade-wipe candidate history.
- Retiring an MCQ sets `status = 'archived'` (excluded from new sessions, preserved in past reviews). Retiring a job sets `is_published = false`.

---

## 4. RLS Policies

### 4.1 Helpers (private schema, `search_path = ''`)
```sql
create or replace function private.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.role from public.profiles p where p.id = (select auth.uid()) and p.status = 'active'),
    'candidate'::public.app_role)
$$;

create or replace function private.is_superadmin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_role() = 'superadmin'
     and coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
$$;

create or replace function private.is_content_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_role() in ('moderator','superadmin')
$$;

create or replace function private.has_job_access(p_exam_id int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_exam_enrollments e
    join public.exams x on x.id = e.exam_id and x.is_published
    where e.user_id = (select auth.uid()) and e.exam_id = p_exam_id and e.status = 'active')
$$;
```
> We check the role **in the database**, not from a JWT claim. A JWT claim stays stale until the token refreshes (up to 1 h), so a demoted admin would keep access for that long. An optional Supabase **Custom Access Token Hook** can add `user_role` to the JWT **only for UI routing** in `proxy.ts`. It is never used as a security check.

### 4.2 Policies
```sql
-- enable on everything
alter table public.profiles              enable row level security;
alter table public.user_exam_enrollments enable row level security;
alter table public.user_mcq_progress     enable row level security;
alter table public.quiz_sessions         enable row level security;
alter table public.session_items         enable row level security;
alter table public.quiz_attempts         enable row level security;
alter table public.user_exam_stats       enable row level security;
alter table public.user_subject_stats    enable row level security;
alter table public.user_daily_activity   enable row level security;
alter table public.mcq_reports           enable row level security;
alter table public.mcqs                  enable row level security;
alter table public.exams                 enable row level security;
alter table public.subjects              enable row level security;

-- Own-row read policies (pattern; repeat per user table)
create policy own_read on public.user_exam_stats for select to authenticated
  using (user_id = (select auth.uid()));
-- NOTE: no INSERT/UPDATE/DELETE policies on progress/session tables.
--       All writes go through SECURITY DEFINER RPCs.

-- session_items: hide the answer key of an unsubmitted MOCK even from its owner
create policy own_items_read on public.session_items for select to authenticated
  using (user_id = (select auth.uid()));
revoke select on public.session_items from authenticated;
grant  select (session_id, seq_no, mcq_id, subject_id, option_layout, selected_option,
               is_marked, time_spent_ms, answered_at) on public.session_items to authenticated;
-- is_correct is returned only by RPCs (after reveal / submit)

-- Profiles: read own; update only safe columns (role/status can never be self-edited)
create policy own_profile_read on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy own_profile_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
revoke update on public.profiles from authenticated;
grant  update (full_name, username, city, preferred_theme, show_urdu_default, active_exam_id, timezone)
  on public.profiles to authenticated;

-- Enrollments: user can enroll in a published job and archive it
create policy own_enroll_read   on public.user_exam_enrollments for select to authenticated
  using (user_id = (select auth.uid()));
create policy own_enroll_insert on public.user_exam_enrollments for insert to authenticated
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.exams x where x.id = exam_id and x.is_published));
create policy own_enroll_update on public.user_exam_enrollments for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Catalog: public read of published jobs/subjects only
create policy catalog_read on public.exams for select to anon, authenticated using (is_published);
create policy catalog_read on public.subjects for select to anon, authenticated
  using (exists (select 1 from public.exams x where x.id = exam_id and x.is_published));

-- MCQs: NO client access at all (answer key). Content staff use admin RPCs.
revoke all on public.mcqs from anon, authenticated;

-- Reports: insert own, read own
create policy report_insert on public.mcq_reports for insert to authenticated
  with check (reporter_id = (select auth.uid()));
create policy report_read on public.mcq_reports for select to authenticated
  using (reporter_id = (select auth.uid()));
```

**Performance rules (Supabase guidance):**
- Wrap calls as `(select auth.uid())` so Postgres evaluates them **once per query**, not once per row.
- Index every column used in a policy (`user_id`, `exam_id`).
- Add `to authenticated` on every policy so `anon` requests skip evaluation.

### 4.3 `profiles.active_exam_id` must be an enrolled job
```sql
create or replace function private.check_active_exam() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.active_exam_id is not null and not exists (
     select 1 from public.user_exam_enrollments
     where user_id = new.id and exam_id = new.active_exam_id and status = 'active') then
    raise exception 'active job must be one of your enrolled jobs' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger profiles_active_exam_chk before insert or update of active_exam_id
  on public.profiles for each row execute function private.check_active_exam();
```

---

## 5. User RPCs (job-scoped)

Every user RPC follows the same template:
```sql
create or replace function public.get_job_progress(p_exam_id int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'auth required' using errcode = '42501'; end if;
  if not private.has_job_access(p_exam_id) then raise exception 'not enrolled' using errcode = '42501'; end if;
  return private.build_job_progress((select auth.uid()), p_exam_id);  -- same builder admins use
end $$;
revoke execute on function public.get_job_progress(int) from anon;
```

| RPC | Isolation checks |
|---|---|
| `get_prepare_pool_counts(exam_id, subject_ids[])` | Job access. Subject IDs must belong to `exam_id`. |
| `create_prepare_session(exam_id, config)` | Job access. Picks only `mcqs.exam_id = p_exam_id AND status='verified'`. Rate limit. |
| `check_prepare_answer(session_id, seq_no, option, ms, confidence)` | Session owned by caller, mode `prepare`, item not yet answered. Updates progress for **that session's job only**. |
| `create_mock_session(exam_id, kind)` / `save_mock_draft` / `submit_mock_session` | Ownership. `now() < expires_at` for drafts. Grading done on the server. |
| `get_session_review(session_id)` | Ownership. Mock answers are returned **only if `submitted_at` is not null**. |
| `get_job_progress(exam_id)` | Ownership + job access |
| `get_my_jobs()` | Returns one snapshot card per enrollment (readiness, coverage, days left) |
| `reset_my_job_progress(exam_id)` *(P1)* | Re-type the job name to confirm. Clears only that job's rows. |

**Easy one-job view for the user:**
- URL carries the job: `/jobs/[slug]/progress`. The server component resolves `slug → exam_id` and calls `get_job_progress`.
- Client cache keys always include the job: `['progress', examId]`, `['pool-counts', examId, subjectIds]`. Switching jobs can never show stale data from the other job.
- The job switcher in the top bar is always visible, and the active job's name and color tag show on every screen and session.

---

## 6. Superadmin Console (`/admin`)

### 6.1 Access path
1. `proxy.ts` (Next 16): if a user without a staff role requests `/admin/*`, return 404 (don't reveal the route exists).
2. Admin layout server component: calls `admin_whoami()`. If `aal != 'aal2'`, redirect to the MFA challenge.
3. Every data call is an `admin_*` RPC: role check, then audit insert, then data.

```sql
create table private.admin_audit_log (
  id bigserial primary key,
  actor_id uuid not null,
  action text not null,                 -- 'view_user_job_progress', 'export_users', 'reset_progress', 'change_role'...
  target_user_id uuid,
  exam_id integer,
  details jsonb not null default '{}',
  ip inet,
  created_at timestamptz not null default now()
);
create index on private.admin_audit_log (target_user_id, created_at desc);
create index on private.admin_audit_log (actor_id, created_at desc);

create or replace function public.admin_get_user_job_progress(p_user_id uuid, p_exam_id int)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_superadmin() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into private.admin_audit_log(actor_id, action, target_user_id, exam_id)
  values ((select auth.uid()), 'view_user_job_progress', p_user_id, p_exam_id);
  return private.build_job_progress(p_user_id, p_exam_id);   -- identical to what the user sees
end $$;
```

### 6.2 Screens

| Screen | What the superadmin sees |
|---|---|
| **Overview** | Total users, new signups (today/7d/30d), DAU/WAU/MAU, active users **per job**, answers/day, mocks/day, paid users, revenue, report-queue size. Live "online now" (sessions active in the last 5 min). |
| **Users directory** | Search by name, email, phone, city. Filter by **job**, plan, readiness band, last active, status. Sort by readiness, answers, last mock score. Columns: name · jobs (chips) · readiness per job · last active · plan. |
| **User 360** (`/admin/users/[id]`) | **Header:** profile, signup date, auth providers, plan/pass expiry, status, devices and last logins. **Job tabs, one per enrollment:** the same Progress page the user sees (readiness, coverage, subjects, mock trend, heatmap, wrong list) plus admin-only extras: **every session** (filter by mode/date) → **drill down question by question** (their answer, correct answer, time spent, confidence, marked) · pace stats · weakest MCQs · answer-change behaviour in mocks. **Other tabs:** payments · reports they filed · admin notes · audit trail of who viewed this user. **Actions:** reset one job's progress · extend pass · suspend/restore · send a message · delete on request (all audited, with a typed reason). |
| **Job analytics** (`/admin/jobs/[slug]`) | Enrollments over time, funnel (enrolled → first session → first mock → 3+ mocks), **readiness distribution histogram**, mock score distribution vs target, subject-level average accuracy, top 50 users (internal leaderboard), drop-off point. |
| **Item analysis** (per MCQ) | **Difficulty** (p-value = % correct) · **discrimination** (top 27% vs bottom 27% of mock scorers) · **distractor share** (% picking each option) · avg time · report count. **Auto-flag:** p < 0.20 **and** one wrong option > 50% means a probable wrong answer key, which goes to the report queue automatically. |
| **Content** | MCQ editor (with revision history), bulk import, duplicate scanner, report queue, guides (moderators see these screens too). |
| **Jobs config** | Create/edit job, subjects, syllabus weights, mock pattern, negative marking, official test date, publish/archive. |
| **Roles and staff** | Promote/demote (cannot demote yourself; the last superadmin cannot be removed). |
| **Audit log** | Filter by actor, action, target user, date. Read-only. |
| **Exports** | CSV of users or a job cohort. Audited, with a watermark of the exporting admin and time in the file. |

### 6.3 Scale (fast with 100k+ users)
- Directory and overview read from **rollup tables** (`user_exam_stats`) and **materialized views** refreshed by `pg_cron`: `mv_platform_daily` (every 15 min), `mv_job_daily` (every 15 min), `mv_item_stats` (hourly).
- User 360 drill-down queries are indexed on `(user_id, exam_id, …)`. Paginate session lists (25 per page).
- Never compute analytics in Node by downloading tables (that was the prototype's mistake).

### 6.4 Privacy for admin access
- Show only what is needed. Moderators never see emails or phones. Support sees them masked (`m***@gmail.com`, `03**-***-4567`).
- The privacy policy states clearly that staff can review learning progress to support users and improve content.
- Keep the audit log for 1 year. Users can request their data export or account deletion (Section 7).
- Track Pakistan's **Personal Data Protection Bill** status before launch and align retention and consent if it is enacted.

---

## 7. Extra Features I Recommend (necessary for a real launch)

| # | Feature | Why it's necessary | Priority |
|---|---|---|---|
| 1 | **Answer-key correction re-grade** (`admin_fix_mcq_key` creates a revision, re-grades affected attempts, recalculates stats, notifies users) | If a key is wrong, users were marked unfairly. Re-grading builds trust. | **P0** |
| 2 | **MCQ revision history** (`mcq_revisions`: who changed what, when, before/after) | Accountability, rollback, dispute handling | **P0** |
| 3 | **Archive instead of delete** (Section 3.4) | Protects user history | **P0** |
| 4 | **Staging + production Supabase projects**, migrations via Supabase CLI, **PITR backups** | One bad migration must not wipe production | **P0** |
| 5 | **Pakistan time zone for "days"** (streaks, heatmap, daily limits use `Asia/Karachi`) | Without it, a streak breaks at 5 AM PKT (UTC midnight) | **P0** |
| 6 | **Bot protection on signup/login** (Supabase Auth CAPTCHA: Cloudflare Turnstile) + rate limits | Stops fake accounts and scrapers | **P0** |
| 7 | **Custom SMTP (Resend)** for auth emails | Supabase's default mailer is rate-limited and lands in spam | **P0** |
| 8 | **Self-service data export + account deletion** | Legal hygiene, Google OAuth policy expectations, user trust | **P0** |
| 9 | **Legal pages:** Terms, Privacy, Refund policy | Required by payment gateways (Safepay/PayFast onboarding) | **P0** |
| 10 | **Entitlements table + payment webhooks** (`entitlements(user_id, exam_id nullable, plan, valid_until, source)`) | Job Pass / All-Access. `has_job_access` also checks entitlements for paid limits. | P0 for paid launch |
| 11 | **Job announcements feed** (admin posts: test date announced, syllabus changed, result out) + official test date powering countdowns | Users return for news, and it is a strong SEO and retention hook | P1 |
| 12 | **Notification center** (in-app + email + web push; WhatsApp later): "12 wrong MCQs due", "Mock reminder", "Your reported MCQ was fixed" | Retention | P1 |
| 13 | **Concurrent device limit** for paid plans (max 2 active sessions) | Prevents one paid account shared by a whole academy | P1 |
| 14 | **Support inbox** (contact form → admin queue, plus a WhatsApp link) | Users need a human channel | P1 |
| 15 | **Feature flags** (PostHog) | Roll out mock changes to 10% first | P1 |
| 16 | **Canary MCQs** (a few unique, harmless questions per job) | If they appear on another site, the bank was scraped. Evidence for takedowns. | P2 |
| 17 | **Opt-in leaderboard / percentile per mock** (display name only, opt-in) | Motivation without exposing private data | P2 |
| 18 | **Academy / institute accounts** (B2B: a teacher sees *their* students' progress) | New revenue. Uses the same isolation model with an `org_id` scope. | P2 |

```sql
-- #1/#2 sketch
create table public.mcq_revisions (
  id bigserial primary key,
  mcq_id bigint not null references public.mcqs(id) on delete restrict,
  editor_id uuid not null references public.profiles(id),
  change_type text not null check (change_type in ('edit','key_fix','archive','restore')),
  before jsonb not null, after jsonb not null,
  reason text not null default '',
  created_at timestamptz not null default now()
);
alter table public.mcq_revisions enable row level security;  -- staff-only via RPC

-- #10 sketch
create table public.entitlements (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  exam_id integer references public.exams(id),         -- null = all jobs
  plan text not null check (plan in ('job_pass','all_access','manual_grant')),
  valid_from timestamptz not null default now(),
  valid_until timestamptz not null,
  source text not null,                                -- 'safepay:txn_..', 'admin:<uuid>'
  created_at timestamptz not null default now()
);
```

---

## 8. Isolation Test Plan (pgTAP via `supabase test db`, run in CI)

| # | Test | Expected |
|---|---|---|
| 1 | User A `select * from user_exam_stats` | Only A's rows |
| 2 | User A calls `get_job_progress` for a job A is not enrolled in | Error `42501` |
| 3 | User A calls `check_prepare_answer` on User B's session | Error `42501` |
| 4 | Insert a `session_items` row with a PSCA `mcq_id` into a PPSC session (as service role) | **FK violation**: the DB itself blocks it |
| 5 | Insert `user_mcq_progress` with mismatched `exam_id` | FK violation |
| 6 | `authenticated` `select * from mcqs` | Permission denied |
| 7 | `anon` `select * from user_mcq_progress` | 0 rows / denied |
| 8 | User updates own `profiles.role = 'superadmin'` | Permission denied (column grant) |
| 9 | Moderator calls `admin_get_user_job_progress` | Error `forbidden` |
| 10 | Superadmin **without MFA** (`aal1`) calls an admin RPC | Error `forbidden` |
| 11 | Superadmin with `aal2` calls an admin RPC | Data returned **and** an audit row written |
| 12 | `get_session_review` on an unsubmitted mock | No `is_correct`, no correct option, no explanation |
| 13 | Set `active_exam_id` to a job you aren't enrolled in | Check violation |
| 14 | Delete an MCQ that has history | Restrict violation (must archive) |
| 15 | Two jobs, same user: answer in Job 1 | Job 2 stats unchanged |

Also add **Playwright E2E**: two browser contexts (User A, User B). Verify A's progress page never shows B's numbers, and that switching jobs swaps every number on the page.

---

## 9. Source Content Inventory & ETL Pipeline (`etl/migrate_to_supabase.mjs`)

Migrate the verified local SQLite and Markdown assets idempotently using `SUPABASE_SERVICE_ROLE_KEY` (outside Next.js runtime):
1. **Verified Question Bank (`C:\Users\moizs\Videos\Zal pro\Web Pages\ppsc_intelligence_officer_mcqs.db` — `3,375` MCQs):**
   - **PPSC Intelligence Officer (`BS-16`):** `2,154` MCQs across `10` syllabus subjects (`2,150` explanations, `1,762` Urdu translations, `100` mock MCQs, `90` min, `-0.25` negative marking).
   - **PSCA Safe City Police Communication Officer (`PCO 2026`):** `1,221` deduplicated MCQs across `7` subjects (`254` IT & Networking, `613` Basic Computer/MS Office, `118` English, `79` Pakistan & Current Affairs, `63` Data Sciences, `56` Artificial Intelligence, `38` IQ & Analytical Reasoning; `1,221` explanations, `132` Urdu translations, `100` mock MCQs, `90` min, `0.00` negative marking).
   - Map existing explanation text into `explanation_why_md` (sanitized Markdown), compute deterministic SHA-256 `content_hash` (preserving Unicode/Urdu `a-z0-9\u0600-\u06ff`), enforce intent-compatibility dedup guards (`stands for` vs `is a/an`, positive vs `NOT / except`), and assert `0` empty answers + `0` duplicate `content_hash` per job.
2. **Concept & Syllabus Guides (`C:\Users\moizs\Videos\Zal pro\Past Papers\Concept_Guides\` — `6` Markdown guides):**
   - `PSCA_Safe_City_PCO_2026_Syllabus_Guide.md`, `Computer_Science_One_Liner_Masterclass.md`, `PSCA_PCO_Past_Papers_2021_2025_Solved.md`, `PSCA_TestPoint_Past_Papers_MCQs.md`, `English_Concepts_Masterclass.md`, `Mathematics_Concepts_Masterclass.md`.

---

## 10. Build Order (fits into product spec §14)
1. **M1:** schema + `private` schema + helpers + RLS + composite FKs + ETL (`3,375` MCQs + `6` guides) + pgTAP tests 1–8, 13–15 green.
2. **M2–M4:** user RPCs on top (prepare, mock, progress), plus tests 3, 12.
3. **M5:** admin console: MFA enrollment, `admin_*` RPCs, audit log, User 360, item analysis MVs, plus tests 9–11.
4. Before launch: P0 items from Section 7.
