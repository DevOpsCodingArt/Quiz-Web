# IntelPrep PK — Production Architecture, UI/UX & Engineering Research Blueprint (Next.js + Supabase)

> **Purpose:** Complete technical and product blueprint to rebuild the current `IntelPrep PK` local prototype into a secure, high-performance, multi-exam web application on **Next.js (App Router, TypeScript)** + **Supabase (Auth, PostgreSQL, RLS, RPCs, Storage)** for public internet launch.

---

## 1. Executive Summary & Audit of the Current Prototype

Across the two active prototype workspaces (`Web Pages` and `Past Papers`), you have already validated core product-market features and curated a strong initial dataset:

### 1.1 Validated Assets Ready to Carry Forward
- **Live Question Bank (`Web Pages` SQLite DB — `3,375` verified MCQs across `2` exam tracks):**
  - **PPSC Intelligence Officer (`BS-16`):** `2,154` MCQs across `10` syllabus subjects (`2,150` explanations, `1,762` Urdu translations, `100`-MCQ / `90`-minute mock with `-0.25` negative marking).
  - **PSCA Police Communication Officer (`PCO 2026`):** `1,221` deduplicated MCQs across `7` subjects (`254` IT & Networking, `613` Basic Computer/MS Office, `118` English, `79` Pakistan & Current Affairs, `63` Data Sciences, `56` Artificial Intelligence, `38` IQ & Analytical Reasoning; `1,221` explanations, `132` Urdu translations, `100`-MCQ / `90`-minute mock with `0.00` negative marking).
- **Study & Concept Guides (`Past Papers/Concept_Guides/` — `6` structured Markdown guides):**
  - `PSCA_Safe_City_PCO_2026_Syllabus_Guide.md`
  - `Computer_Science_One_Liner_Masterclass.md`
  - `PSCA_PCO_Past_Papers_2021_2025_Solved.md`
  - `PSCA_TestPoint_Past_Papers_MCQs.md`
  - `English_Concepts_Masterclass.md`
  - `Mathematics_Concepts_Masterclass.md`
- **Proven Data Ingestion & Deduplication Patterns (`scripts/import_testpoint_psca.py` & `scripts/import_psca_safe_city.py`):**
  - Automated TestPoint scraper + PDF parser, Unicode/Urdu normalization, intent-compatibility guards (e.g., preventing `"stands for"` acronym questions from merging with `"is a/an"` definition questions, and separating negated `"NOT / except"` stems), plus verified typo/option overrides.

### 1.2 Critical Prototype Gaps Blocking Public Launch
An inspection of the current `Web Pages` codebase (`package.json`, `supabase/schema.sql`, `src/lib/db.js`, `src/lib/auth.js`, `src/lib/supabase.js`, `src/app/api/auth/route.js`, `src/app/api/quiz/*`, `src/app/page.js`) identifies **7 structural blockers** that must be fixed in the production rebuild:

| Category | Current Prototype Implementation | Why It Fails on Public Internet | Production Fix |
|---|---|---|---|
| **Authentication & Passwords** | Custom HMAC-SHA256 hash (`db.js`) + fallback secret `"intelprep-ppsc-super-secret-key-2026"` + unsigned-expiration cookie (`auth/route.js`). | If `AUTH_SECRET` is omitted, cookies can be forged; passwords lack salted adaptive KDF (`bcrypt`/`argon2`); no password reset, email verification, or OAuth. | Replace entirely with **Supabase Auth** (`@supabase/ssr`), Email/Password + Google OAuth, `auth.users` PKCE sessions, middleware token refresh. |
| **Row-Level Security (RLS)** | `supabase/schema.sql` creates `public.users`, `mcqs`, `user_mcq_progress`, `user_quiz_attempts` with **no RLS enabled**. | Any client with `NEXT_PUBLIC_SUPABASE_ANON_KEY` could read/write other users' attempts, user emails/hashes, or scrape all MCQ answers directly via PostgREST. | Enable `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` on every table; restrict sensitive answer fields during live mocks; drop custom `password_hash`. |
| **Database Scalability** | `queryPaginatedMcqs` (`src/lib/supabase.js`) calls `fetchAllSupabaseRows()` to pull **all `mcqs` and all `user_mcq_progress`** into Node memory on every search/filter/page load; `getAdminOverview` computes `O(users × jobs)` summaries in JS loops. | High latency, excessive egress, and server OOM once MCQs reach `25,000+` or concurrent users pass a few hundred. | Move filtering, full-text search (`tsvector`), pagination, quiz generation, grading, and analytics into **indexed PostgreSQL RPC functions**. |
| **Exam Integrity & Anti-Cheat** | `POST /api/quiz/generate` returns full MCQ payloads including `correct_option`, `correct_answer`, and `explanation_text`; `POST /api/quiz/submit` trusts client-supplied `duration_seconds` and raw responses. | Users can inspect DevTools Network JSON to see every answer during a timed mock, or forge elapsed time. | Introduce a `quiz_sessions` table: `generate` stores server-side `expires_at` + option order and withholds answers in `mock` mode; `submit` grades atomically in Postgres. |
| **Frontend Architecture** | Single ~2,100-line `"use client"` SPA (`src/app/page.js`) behind auth wall. | Poor Google SEO (search engines cannot index public exam tracks, syllabus weights, or sample papers); large initial JS bundle; hard to maintain UI components. | Split into **Next.js App Router multi-route architecture** with SSR public pages (`/exams/[slug]`, `/guides/[slug]`) + modular client workspaces (`/study`, `/mock`, `/admin`). |
| **XSS & Content Safety** | Stores and renders raw `explanation_html` from scraped sources. | External HTML tags/scripts pose XSS risk if rendered unsanitized. | Store clean **Markdown** (`explanation_md`) and render safely via `react-markdown` + `rehype-sanitize`. |
| **Feature Split Across Two Folders** | `Concept_Guides` + `ConceptReaderView` only live in `Past Papers`; updated `1,221` Safe City bank + `85` live attempts live in `Web Pages`. | Duplicated maintenance and divergence between folders. | Unify everything into a single clean repository seeded cleanly from one canonical Postgres schema. |

---

## 2. Production Tech Stack & Infrastructure

### 2.1 Application Stack
- **Framework:** Next.js 15+ (App Router, **TypeScript** strict mode, Server Components + Route Handlers + Server Actions).
- **UI System:** Tailwind CSS v4 + **shadcn/ui** (Radix UI accessible primitives) + **Lucide React** icons.
- **Validation & Forms:** **Zod** (shared schemas between forms and API endpoints) + **React Hook Form**.
- **Rich Content:** `react-markdown`, `remark-gfm`, `rehype-sanitize` for Concept Guides and MCQ explanations.
- **Charts & Analytics:** **Recharts** (or Tremor) for readiness radar, accuracy trends, and admin cohorts.
- **State & Fetching:** **TanStack Query** (client caching/optimistic bookmarks) + URL search params (`nuqs` or Next `useSearchParams`) for shareable study-bank filters.

### 2.2 Supabase Stack
- **Supabase Auth:** Email/Password (with email confirmation + forgot password flow), Google OAuth (essential for high conversion in Pakistan mobile traffic), PKCE cookie sessions via `@supabase/ssr`.
- **Supabase PostgreSQL:** Primary transactional DB with `pg_trgm` + `tsvector` full-text search, triggers, and `SECURITY DEFINER` RPCs.
- **Supabase Storage:** Private/public buckets (`exam-pdfs`, `avatars`, `guide-assets`, `import-staging`).
- **Automated Daily Backups:** Supabase Point-in-Time Recovery (PITR) or scheduled `pg_dump` backups prior to any bulk import.

### 2.3 Hosting, Edge Security & Ops
- **Hosting:** **Vercel** (seamless Next.js SSR, Preview Deployments per PR, Edge Middleware) or containerized Next.js behind **Cloudflare** (great DNS/WAF/DDoS protection).
- **Rate Limiting:** **Upstash Redis** (`@upstash/ratelimit`) on `/api/auth`, `/api/quiz/generate`, `/api/mcqs` (prevents automated scraper bots from harvesting your verified MCQ bank), and `/api/reports`.
- **Transactional Email:** **Resend** + custom SMTP configured in Supabase Auth (`noreply@yourdomain.com`) so verification emails do not land in spam.
- **Monitoring & Product Analytics:** **Sentry** (Next.js server + client error tracking) and **PostHog** / Vercel Analytics (funnel tracking: Landing → Sign Up → First Quiz → Mock Completed).

---

## 3. Professional UI/UX Design & Multi-Page SaaS Architecture

### 3.1 Brand Identity & Visual Design System
Competitive exam candidates in Pakistan spend 1–3 hours per session on a mix of **budget Android phones (`360px–412px`)** and **laptops (`1280px+`)**, frequently reading long English + Urdu stems side-by-side. Design tokens should optimize legibility and reduce eye fatigue:

- **Theme Support:**
  - **Midnight Study (Dark Default):** Deep slate canvas (`#0B1120`), elevated cards (`#111827`), crisp hairline borders (`#1F2937`), high-contrast slate text (`#F8FAFC` / `#94A3B8`).
  - **Paper Exam (Light Mode Toggle):** Warm off-white paper canvas (`#F8FAFC`), crisp white question sheets (`#FFFFFF`), ink-slate text (`#0F172A`) — many candidates prefer light mode during 90-minute mocks.
- **Color Semantics:**
  - Primary Brand: Emerald / Indigo (`#10B981` or `#4F46E5`) — avoid neon gradients on body text; reserve accent color for primary CTAs and active states.
  - Status Tokens: Correct (`Emerald-500`), Wrong (`Rose-500`), Flagged/Marked (`Amber-500`), Unseen (`Slate-500`).
- **Typography:**
  - UI & English Stems: `Plus Jakarta Sans` or `Inter` (`15px–16px` question body, `1.6` line-height).
  - Numeric Stats & Timers: `JetBrains Mono` with `tabular-nums` (prevents timer jitter).
  - Urdu Translations: `Noto Nastaliq Urdu` with explicit `dir="rtl"` and generous `line-height: 2.15` so diacritics/ligatures never clip.

### 3.2 Information Architecture & App Router Sitemap

```text
/                         -> Public SaaS Landing (Hero, Live Exam Catalog Preview, Features, Social Proof)
/exams                    -> Searchable Directory of Competitive Exams (PPSC, PSCA, FPSC, NTS...)
/exams/[slug]             -> Public SEO Exam Page (Syllabus Breakdown, Sample 10 MCQs, Cutoffs, CTA)
/guides                   -> Public/Freemium Study Guides Hub
/guides/[slug]            -> SEO-indexed Markdown Concept Guide (TOC sidebar + reading progress)

/login | /signup          -> Clean Auth Flows (Google OAuth + Email/Password, NO cluttered app shell)
/forgot-password          -> Supabase Auth Recovery Flow

/(app) [Protected Layout with Top Nav + Active Exam Switcher + Mobile Bottom Nav]
  /dashboard              -> Personalized Overview (Readiness Ring, Streak, Subject Mastery Bars, Quick Resume)
  /study                  -> Filterable Study Bank (Subject, Status, Search, Urdu toggle, Tutor Instant-Check)
  /mock                   -> Exam Configurator & Distraction-Free Timed Exam Runner
  /attempts               -> Attempt History + Score Progression Chart
  /attempts/[id]          -> Full Question-by-Question Post-Exam Forensic Review + Mistake Retake CTA
  /review                 -> Spaced Repetition & Mistake / Bookmark Deck
  /profile                -> Account Settings, Target Score, Target Exam Switcher, Urdu/Theme Preferences

/admin [Role-Gated: role = 'superadmin' | 'moderator']
  /admin                  -> Platform KPIs, Cohort Funnel, Hardest Subjects
  /admin/exams            -> Create/Edit Exams, Syllabus Allocations, Negative Marking Rules
  /admin/mcqs             -> Search/Edit MCQs, Bulk CSV/JSON Import, Duplicate Scanner
  /admin/reports          -> User-Submitted Error/Typo Moderation Queue
  /admin/guides           -> Markdown Concept Guide Editor + Preview
```

### 3.3 Key UX Upgrades Over the Prototype
1. **Distraction-Free Timed Mock Interface (`/mock`):**
   - Hide top marketing links and global clutter while a mock is active.
   - **Desktop 2-Column Split:** Left (`70%`) displays Question `N of 100`, Urdu toggle, `A–D` keyboard-selectable options (`1–4`), **"Mark for Review"** toggle, **"Report Issue"** button, and `Previous / Next`. Right (`30%`) displays the **100-Question Status Palette** (color-coded Answered / Marked / Unanswered) + sticky countdown timer synced to server `expires_at`.
   - **Mobile Exam Bar:** Sticky header with timer + expandable question drawer, and thumb-friendly sticky footer (`Prev` · `Mark` · `Next`).
2. **Dual Learning Modes:**
   - **Tutor Mode (`/study`):** Instant option reveal, verified answer badge, expandable Markdown explanation, personal study note, and 1-click bookmark.
   - **Strict Exam Mode (`/mock`):** Answers and explanations withheld until submission (enforced both on UI and API).
3. **Smart Mistake & Spaced-Repetition Loop (`/review`):**
   - Instead of static "Wrong" lists, schedule wrong questions for re-review (`1d -> 3d -> 7d -> 14d`) until answered right twice consecutively.
4. **Crowdsourced Quality Feedback ("Report MCQ"):**
   - Every MCQ card gets a lightweight `Report Error` modal (`Wrong Answer Key`, `Typo`, `Duplicate`, `Unclear Option`) feeding `/admin/reports`. Even curated banks need public QA loops once live traffic arrives.

---

## 4. Production Supabase Database Schema & RLS Policies

Drop `public.users.password_hash` entirely and bind user identity directly to **`auth.users(id)` (`UUID`)**.

### 4.1 Core Tables (`supabase/migrations/0001_production_schema.sql`)

```sql
-- Extensions
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. User Profiles (1:1 synced with Supabase auth.users via trigger)
CREATE TABLE public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    username TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'candidate' CHECK (role IN ('candidate', 'moderator', 'superadmin')),
    city TEXT DEFAULT 'Lahore',
    target_score INTEGER NOT NULL DEFAULT 85 CHECK (target_score BETWEEN 33 AND 100),
    active_exam_id INTEGER,
    preferred_theme TEXT NOT NULL DEFAULT 'dark' CHECK (preferred_theme IN ('dark', 'light')),
    show_urdu_default BOOLEAN NOT NULL DEFAULT TRUE,
    streak_days INTEGER NOT NULL DEFAULT 0,
    last_active_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Agencies & Exam Tracks
CREATE TABLE public.agencies (
    id SERIAL PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,           -- e.g., 'ppsc', 'psca', 'fpsc'
    name TEXT NOT NULL,
    short_name TEXT NOT NULL,
    logo_emoji TEXT NOT NULL DEFAULT '🏛️'
);

CREATE TABLE public.exams (
    id SERIAL PRIMARY KEY,
    agency_id INTEGER NOT NULL REFERENCES public.agencies(id) ON DELETE RESTRICT,
    slug TEXT UNIQUE NOT NULL,           -- e.g., 'ppsc-intelligence-officer-bs16'
    title TEXT NOT NULL,
    short_title TEXT NOT NULL,
    bps_scale TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'General',
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT '🎯',
    mock_total_questions INTEGER NOT NULL DEFAULT 100,
    mock_duration_minutes INTEGER NOT NULL DEFAULT 90,
    negative_marking_penalty NUMERIC(4,2) NOT NULL DEFAULT 0.25,
    has_urdu BOOLEAN NOT NULL DEFAULT FALSE,
    total_mcqs INTEGER NOT NULL DEFAULT 0,
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    display_order INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.profiles
    ADD CONSTRAINT fk_profiles_active_exam
    FOREIGN KEY (active_exam_id) REFERENCES public.exams(id) ON DELETE SET NULL;

-- 3. Exam-Scoped Syllabus Subjects
CREATE TABLE public.subjects (
    id SERIAL PRIMARY KEY,
    exam_id INTEGER NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    slug TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '📘',
    syllabus_weight TEXT NOT NULL DEFAULT '',
    mock_allocation INTEGER NOT NULL DEFAULT 0,
    question_count INTEGER NOT NULL DEFAULT 0,
    display_order INTEGER NOT NULL DEFAULT 1,
    UNIQUE(exam_id, name),
    UNIQUE(exam_id, slug)
);
CREATE INDEX idx_subjects_exam_order ON public.subjects(exam_id, display_order);

-- 4. MCQs Table (With Normalized Content Hash + PostgreSQL Full-Text Search)
CREATE TABLE public.mcqs (
    id BIGSERIAL PRIMARY KEY,
    exam_id INTEGER NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    subject_id INTEGER NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
    subject_seq INTEGER NOT NULL,
    external_source_id INTEGER,          -- e.g., TestPoint ID
    content_hash TEXT NOT NULL,          -- SHA-256 of normalized stem + correct answer for dedup
    question TEXT NOT NULL,
    question_urdu TEXT NOT NULL DEFAULT '',
    option_a TEXT NOT NULL,
    option_b TEXT NOT NULL,
    option_c TEXT NOT NULL DEFAULT '',
    option_d TEXT NOT NULL DEFAULT '',
    option_e TEXT NOT NULL DEFAULT '',
    correct_option CHAR(1) NOT NULL CHECK (correct_option IN ('A','B','C','D','E')),
    correct_answer TEXT NOT NULL,
    explanation_md TEXT NOT NULL DEFAULT '',
    source_label TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    occurrence_count INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'verified' CHECK (status IN ('verified', 'needs_review', 'archived')),
    search_tsv TSVECTOR GENERATED ALWAYS AS (
        setweight(to_tsvector('english', COALESCE(question, '')), 'A') ||
        setweight(to_tsvector('english', COALESCE(correct_answer, '')), 'B') ||
        setweight(to_tsvector('english', COALESCE(explanation_md, '')), 'C')
    ) STORED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(exam_id, external_source_id),
    UNIQUE(exam_id, content_hash)
);

CREATE INDEX idx_mcqs_exam_subj_seq ON public.mcqs(exam_id, subject_id, subject_seq) WHERE status = 'verified';
CREATE INDEX idx_mcqs_search_tsv ON public.mcqs USING GIN(search_tsv);
CREATE INDEX idx_mcqs_question_trgm ON public.mcqs USING GIN(question gin_trgm_ops);

-- 5. Exam Concept & Syllabus Guides (Unified from Past Papers prototype)
CREATE TABLE public.concept_guides (
    id SERIAL PRIMARY KEY,
    exam_id INTEGER REFERENCES public.exams(id) ON DELETE SET NULL, -- NULL = shared cross-exam guide (English/Math)
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Syllabus',
    content_md TEXT NOT NULL,
    read_minutes INTEGER NOT NULL DEFAULT 10,
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    display_order INTEGER NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Server-Authoritative Active Quiz / Mock Sessions (Anti-Cheat)
CREATE TABLE public.quiz_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    exam_id INTEGER NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('syllabus_mock', 'subject_drill', 'mistake_review', 'custom_quiz')),
    title TEXT NOT NULL,
    subject_filter TEXT,
    question_ids BIGINT[] NOT NULL,
    -- Maps mcq_id -> shuffled option labels ['B','D','A','C'] rendered for this attempt
    option_layout JSONB NOT NULL DEFAULT '{}'::jsonb,
    draft_answers JSONB NOT NULL DEFAULT '{}'::jsonb,
    negative_marking BOOLEAN NOT NULL DEFAULT TRUE,
    duration_minutes INTEGER NOT NULL DEFAULT 90,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    submitted_at TIMESTAMPTZ
);
CREATE INDEX idx_quiz_sessions_user ON public.quiz_sessions(user_id, started_at DESC);

-- 7. Completed Attempts & Normalized Attempt Items
CREATE TABLE public.quiz_attempts (
    id BIGSERIAL PRIMARY KEY,
    session_id UUID UNIQUE REFERENCES public.quiz_sessions(id) ON DELETE SET NULL,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    exam_id INTEGER NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    title TEXT NOT NULL,
    subject_filter TEXT,
    total_questions INTEGER NOT NULL,
    attempted INTEGER NOT NULL,
    correct INTEGER NOT NULL,
    wrong INTEGER NOT NULL,
    skipped INTEGER NOT NULL,
    negative_marking BOOLEAN NOT NULL,
    penalty_per_wrong NUMERIC(4,2) NOT NULL DEFAULT 0.25,
    raw_score NUMERIC(6,2) NOT NULL,
    final_score NUMERIC(6,2) NOT NULL,
    percentage NUMERIC(5,1) NOT NULL,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_attempts_user_exam ON public.quiz_attempts(user_id, exam_id, created_at DESC);

CREATE TABLE public.quiz_attempt_items (
    attempt_id BIGINT NOT NULL REFERENCES public.quiz_attempts(id) ON DELETE CASCADE,
    seq_no INTEGER NOT NULL,
    mcq_id BIGINT NOT NULL REFERENCES public.mcqs(id) ON DELETE CASCADE,
    selected_option CHAR(1),
    is_correct BOOLEAN,
    is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (attempt_id, seq_no)
);

-- 8. Per-User Progress & Spaced Repetition Metadata
CREATE TABLE public.user_mcq_progress (
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    mcq_id BIGINT NOT NULL REFERENCES public.mcqs(id) ON DELETE CASCADE,
    exam_id INTEGER NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
    bookmarked BOOLEAN NOT NULL DEFAULT FALSE,
    times_attempted INTEGER NOT NULL DEFAULT 0,
    times_correct INTEGER NOT NULL DEFAULT 0,
    times_wrong INTEGER NOT NULL DEFAULT 0,
    consecutive_correct INTEGER NOT NULL DEFAULT 0,
    last_status TEXT NOT NULL DEFAULT 'unseen' CHECK (last_status IN ('unseen', 'correct', 'wrong')),
    next_review_at TIMESTAMPTZ,
    user_note TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, mcq_id)
);
CREATE INDEX idx_ump_user_exam_status ON public.user_mcq_progress(user_id, exam_id, last_status);
CREATE INDEX idx_ump_review_due ON public.user_mcq_progress(user_id, exam_id, next_review_at) WHERE next_review_at IS NOT NULL;

-- 9. Crowdsourced MCQ Moderation Queue
CREATE TABLE public.mcq_reports (
    id BIGSERIAL PRIMARY KEY,
    mcq_id BIGINT NOT NULL REFERENCES public.mcqs(id) ON DELETE CASCADE,
    reporter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    reason TEXT NOT NULL CHECK (reason IN ('wrong_answer', 'typo', 'duplicate', 'unclear', 'other')),
    details TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
    resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);
```

### 4.2 Row-Level Security (RLS) Design Rules
1. **Strict Private User Data:** Enable RLS on `profiles`, `user_mcq_progress`, `quiz_sessions`, `quiz_attempts`, `quiz_attempt_items`, `mcq_reports`.
   - Candidates can only `SELECT`/`UPDATE` rows where `auth.uid() = user_id` (or `id` on `profiles`), and **must never** be allowed to `UPDATE profiles.role`.
2. **Protecting `mcqs` Answer Keys & Paid/Gated Data:**
   - Do **not** grant direct PostgREST `SELECT * FROM mcqs` to `anon` if you want to stop bulk scraping or mock cheating.
   - Instead:
     - Public SEO pages query a safe Server Component / public view (`mcqs_preview_public` capped to 10 sample MCQs per exam).
     - Logged-in `/study` and `/mock` routes call **Next.js Route Handlers / Postgres RPCs** using `@supabase/ssr` authenticated user session + `SECURITY DEFINER` functions that enforce rate limits and strip `correct_option`/`explanation_md` while an active `mock` session is unsubmitted (`submitted_at IS NULL`).
3. **Admin Authorization Helper:**
   ```sql
   CREATE OR REPLACE FUNCTION public.is_staff()
   RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER AS $$
     SELECT EXISTS (
       SELECT 1 FROM public.profiles
       WHERE id = auth.uid() AND role IN ('superadmin', 'moderator')
     );
   $$;
   ```

### 4.3 Essential Postgres RPCs (Fixing Prototype Scaling Bottlenecks)
Replace `fetchAllSupabaseRows()` completely with 4 server-side SQL functions:
1. `search_mcqs_paginated(p_exam_id, p_subject_id, p_status, p_query, p_bookmarked_only, p_limit, p_offset)` — performs indexed `tsvector` + `LEFT JOIN user_mcq_progress` inside Postgres, returning only the exact `20` requested rows plus `COUNT(*) OVER()` total.
2. `create_quiz_session(p_exam_id, p_mode, p_subject_ids, p_status_filter, p_count)` — samples syllabus proportions (`subjects.mock_allocation`), prioritizes `unseen` → `due/wrong` → `mastered`, generates shuffled option order per question, stores a row in `quiz_sessions`, and returns the sanitized question list (omitting `correct_option` for `syllabus_mock`).
3. `submit_quiz_session(p_session_id, p_answers_json)` — verifies `auth.uid() = user_id` and `submitted_at IS NULL`, computes server-side `duration_seconds = LEAST(EXTRACT(EPOCH FROM (NOW() - started_at))::INT, duration_minutes * 60)`, calculates score with `exams.negative_marking_penalty`, inserts `quiz_attempts` + `quiz_attempt_items`, updates `user_mcq_progress` + spaced-repetition `next_review_at` + user streak atomically.
4. `get_exam_overview(p_exam_id)` & `get_admin_analytics(p_exam_id)` — single-query `GROUP BY` summaries (<20ms even with 50,000+ users).

---

## 5. Auth, Security & Anti-Abuse Checklist

- [ ] **Supabase Auth Integration (`@supabase/ssr`):** Create `lib/supabase/client.ts` (browser), `lib/supabase/server.ts` (Server Components & Route Handlers reading cookies), and `lib/supabase/admin.ts` (`SERVICE_ROLE_KEY`, strictly server-only — never imported in `"use client"` files).
- [ ] **Profile Auto-Provisioning Trigger:** Postgres trigger `ON AFTER INSERT ON auth.users` creates the matching row in `public.profiles` automatically (default `role = 'candidate'`).
- [ ] **Middleware Session Refresh (`src/middleware.ts`):** Refreshes Supabase JWT cookies on every request, redirects unauthenticated users away from `/dashboard`, `/study`, `/mock`, `/admin`, and verifies `role IN ('superadmin', 'moderator')` before rendering `/admin/*`.
- [ ] **Rate Limiting (Upstash Redis):**
  - Auth endpoints / report submissions: max `10 requests / min / IP`.
  - Study Bank pagination / search: max `60 requests / min / user` (stops automated scraping of all `3,375+` questions).
  - Quiz generation: max `10 sessions / hour / user`.
- [ ] **Security Headers (`next.config.ts`):** `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, strict `Content-Security-Policy`, and `secure: true` cookies in HTTPS production.
- [ ] **Environment Hygiene:** Strict startup check verifying `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` — zero hardcoded fallback secrets.

---

## 6. Content Ingestion & Data Verification Pipeline

Keep your Python scraping & PDF ingestion scripts cleanly outside Next.js runtime (`etl/` folder), pushing clean validated JSON bundles into Supabase via `SERVICE_ROLE_KEY`:

1. **Canonical Question Schema (`Zod` / Python `pydantic`):**
   - Required fields: `exam_slug`, `subject_slug`, `question`, `options` (`2–5` non-empty cleaned strings), `correct_option`, `correct_answer`, `explanation_md`, `source_label`, `external_source_id` (optional), `question_urdu` (optional).
2. **Ingestion & Deduplication Rules (Carried Forward from `import_testpoint_psca.py`):**
   - Strip boilerplate URLs/headers (`pastpaperspdf.com`, `"Last verified on ..."`, page numbers).
   - Normalize stems with Unicode preservation for Urdu (`a-z0-9\u0600-\u06ff`) to compute deterministic `content_hash`.
   - Apply **Intent-Compatibility Guards** before fuzzy merging (`stands for` vs `is a/an`, positive vs `NOT / except / never`, distinct keyboard shortcut tokens like `Ctrl+C` vs `Ctrl+X`).
   - Run automated pre-upload QA assertions (`0` empty answers, `correct_answer` equals `options[correct_option]`, `0` `"Both"`/`"None"` bare choices lacking context, `0` duplicate `content_hash` within the same exam).
3. **Human Verification Workflow:**
   - Newly scraped batches can enter Supabase with `status = 'needs_review'` so moderators inspect flagged items in `/admin/mcqs` before flipping to `verified`.

---

## 7. Data Migration Plan (Prototype SQLite -> Production Supabase)

Preserve 100% of your verified MCQ bank and Concept Guides when moving from `Web Pages` + `Past Papers`:

1. **Export from Verified Local Sources:**
   - Extract `jobs` (`id = 1` PPSC Intelligence Officer `2,154` MCQs; `id = 2` PSCA PCO `1,221` MCQs), `subjects` (`17` total rows), and all `mcqs` (`3,375` rows) from `Web Pages/ppsc_intelligence_officer_mcqs.db`.
   - Read all `6` Markdown files from `Past Papers/Concept_Guides/` into `concept_guides`.
2. **Idempotent Upsert Script (`etl/migrate_to_supabase.mjs`):**
   - Compute deterministic `content_hash` for all `3,375` MCQs.
   - Insert `agencies` (`ppsc`, `psca`) → `exams` → `subjects` → `mcqs` (batches of `250`, preserving `external_source_id` = `testpoint_id`) → `concept_guides`.
   - Sync `subjects.question_count` and `exams.total_mcqs`.
3. **Optional Beta-User Migration (`seemab`, `bashi`, `superadmin`):**
   - Create Supabase Auth accounts via `supabase.auth.admin.createUser({ email, email_confirm: true })` (trigger password reset on first login since legacy HMAC hashes should not be carried forward).
   - Map old integer `mcqs.id` -> new `mcqs.id` (by `content_hash`) to migrate their `user_mcq_progress` and `user_quiz_attempts` (`85` attempts).

---

## 8. Phased Build & Public Launch Roadmap

| Phase | Deliverables | Exit / Verification Criteria |
|---|---|---|
| **Phase 1: Foundation** | Initialize clean Next.js 15 TypeScript + Tailwind v4 + `shadcn/ui` project; configure Supabase project, migrations (`0001_production_schema.sql`), RLS policies, and `@supabase/ssr` Auth + Middleware. | Unauthenticated requests to `/dashboard` redirect to `/login`; direct anonymous PostgREST query to `profiles`, `mcqs`, or `user_mcq_progress` returns `0` rows / `401/403`. |
| **Phase 2: Data & RPCs** | Implement the 4 Postgres RPCs (`search_mcqs_paginated`, `create_quiz_session`, `submit_quiz_session`, `get_exam_overview`) and run idempotent migration of all `3,375` MCQs + `6` Concept Guides. | SQL count checks confirm `2,154` PPSC + `1,221` PSCA MCQs + `6` guides; `search_mcqs_paginated` responds in `< 50ms`. |
| **Phase 3: Public & Core UI/UX** | Build SEO landing/exam/guide SSR pages, Candidate Dashboard, Study Bank (with Urdu RTL + keyboard shortcuts + Tutor check), Timed Mock Runner (with anti-cheat server timer), and Attempt Forensic Review. | Lighthouse Performance/Accessibility `>= 90`; mobile `375px` and desktop `1440px` layouts verified; mock network responses contain zero answers before submit. |
| **Phase 4: Admin & Trust** | Build `/admin` CMS (`mcqs` editor, report queue `/admin/reports`, exam weights, cohort analytics) and spaced-repetition `/review` queue. | End-to-end "Report MCQ" → Admin fix → Candidate sees corrected question works seamlessly. |
| **Phase 5: Launch Hardening** | Connect custom domain, Upstash rate limiting, Sentry + PostHog, Resend auth emails, sitemap/OpenGraph metadata (`robots.txt`, `sitemap.xml`), and automated Playwright E2E smoke tests. | Zero TypeScript/ESLint/build errors; rate limit returns `429` under burst scraping test; automated backup verified. |

---

## 9. Recommended Repository Folder Structure

```text
intelprep-pk/
├── src/
│   ├── app/
│   │   ├── (public)/              # SSR SEO pages: /, /exams, /exams/[slug], /guides/[slug]
│   │   ├── (auth)/                # /login, /signup, /forgot-password, /auth/callback
│   │   ├── (app)/                 # Protected candidate workspace: /dashboard, /study, /mock, /attempts, /review, /profile
│   │   ├── (admin)/admin/         # Staff CMS: exams, mcqs, reports, analytics
│   │   └── api/                   # Rate-limited route handlers (quiz, study, reports, admin)
│   ├── components/
│   │   ├── ui/                    # shadcn/ui primitives
│   │   ├── quiz/                  # MockRunner, OptionCard, QuestionPalette, ExamTimer
│   │   ├── study/                 # McqStudyCard, FilterBar, UrduToggle, ReportModal
│   │   └── layout/                # Navbar, ExamSwitcher, ThemeToggle, MobileNav
│   ├── lib/
│   │   ├── supabase/              # client.ts, server.ts, admin.ts
│   │   ├── validators/            # Zod schemas
│   │   └── rate-limit.ts          # Upstash Redis limiter
│   └── middleware.ts              # Auth refresh + RBAC route protection
├── supabase/
│   ├── migrations/                # Versioned SQL migrations + RLS + RPCs
│   └── seed.sql
├── etl/                           # Standalone Python/Node scrapers, PDF parsers, QA checks & Supabase uploader
└── tests/                         # Playwright E2E + Vitest unit tests
```
