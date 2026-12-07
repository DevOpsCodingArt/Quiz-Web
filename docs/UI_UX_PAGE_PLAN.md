# Tayyari — Complete UI/UX & Page Architecture Plan (Candidate + Superadmin)

> **Status:** Complete Research & UI/UX Blueprint (Ready for Review)  
> **Updated:** 7 Dec 2026  
> **Stack:** Next.js 16.5 (`cacheComponents: true`, `partialPrefetching: true`, `reactCompiler: true`, `src/proxy.ts`) · React 19.3 · Tailwind CSS v4 (`@theme inline` semantic tokens) · Supabase (Auth + TOTP MFA + Postgres RLS + `SECURITY DEFINER` RPCs)  
> **Authorities:**  
> - [docs/PRODUCT_RESEARCH_UX_SPEC.md](./PRODUCT_RESEARCH_UX_SPEC.md) — Learning loops, formulas, personas, performance budgets  
> - [docs/UI_UX_DESIGN_LANGUAGE.md](./UI_UX_DESIGN_LANGUAGE.md) — *"Kashi & Kaghaz"* aesthetic, typography, surfaces, motion  
> - [docs/SUPABASE_ISOLATION_SUPERADMIN_SPEC.md](./SUPABASE_ISOLATION_SUPERADMIN_SPEC.md) — 4-layer isolation, roles, MFA, User-360, audit trail  
> - `db/migrations/0001`–`0010` — Live PostgreSQL tables, RLS grants, and RPC signatures on project `kgofyjdnichaolvqqctz`  
> - `AGENTS.md` — Mandatory repository engineering rules

---

## Contents

1. [Core UX Philosophy & Mandatory Engineering Rules](#1-core-ux-philosophy--mandatory-engineering-rules)
2. [Complete Sitemap & Access Matrix (26 Routes)](#2-complete-sitemap--access-matrix-26-routes)
3. [The 5 Layout Shells & Responsive Navigation](#3-the-5-layout-shells--responsive-navigation)
4. [Public & Candidate Pages — Screen-by-Screen UI/UX Plan (16 Routes)](#4-public--candidate-pages--screen-by-screen-uiux-plan-16-routes)
5. [Superadmin & Staff Pages — Screen-by-Screen UI/UX Plan (10 Routes)](#5-superadmin--staff-pages--screen-by-screen-uiux-plan-10-routes)
6. [Database <-> UI Gap Audit (`0011_ui_support_rpcs.sql`)](#6-database--ui-gap-audit-0011_ui_support_rpcssql)
7. [Modular Component Inventory (`src/components/`)](#7-modular-component-inventory-srccomponents)
8. [Cross-Cutting States: Loading, Empty, Error, Offline & Paywall](#8-cross-cutting-states-loading-empty-error-offline--paywall)
9. [Next.js 16.5 Cache Components, Accessibility & 360px Budget-Android Rules](#9-nextjs-165-cache-components-accessibility--360px-budget-android-rules)
10. [Phased Build Order & Open Decisions](#10-phased-build-order--open-decisions)

---

## 1. Core UX Philosophy & Mandatory Engineering Rules

### 1.1 Aesthetic Metaphor: *"Kashi & Kaghaz"*
Every screen is built from physical Pakistani exam-stationery memories rather than generic SaaS cards:
- **Admit Card (`AdmitJobCard`):** Each enrolled job is an official slip with an agency top accent bar (`3px`), perforated right stub, and monotonic per-job roll number (`PPSC-IO-00001`).
- **Ruled Exam Sheet (`.sheet-ruled`):** Question screens sit on warm paper (`--paper-raised`) with subtle horizontal rules and a faded red left margin rule (`--margin-rule`) where `Q07` sits in `Martian Mono`.
- **OMR Bubble (`OmrOptionRow`):** Selecting an option fills a circular OMR ring from the center (`180ms`), never a generic checkbox.
- **Examiner's Rubber Stamp (`ExaminerStamp`) + Margin Note (`MarginNote`):** Instant Prepare feedback lands a rotated (`-6deg`) double-bordered stamp (`✓ CORRECT` / `✗ INCORRECT`) followed `+120ms` later by a sunken paper note with a `3px` turmeric left bar (`WHY` + `EXTRA INFO` + `Ref`).
- **Wax Seal (`ReadinessSeal`) & Ledger (`.ink-bar`):** Readiness is an embossed circular seal; subject breakdowns are ruled ledgers with `4px` ink-soak bars—never rainbow donut charts.

### 1.2 Strict Repository & Design Rules (Non-Negotiable)
1. **Semantic CSS Tokens Only (`AGENTS.md` Rule 1):** Raw Tailwind palettes are disabled at compile time (`--color-*: initial` in `src/app/globals.css`). Use only semantic utilities (`bg-paper`, `bg-sheet`, `bg-sunk`, `text-ink`, `text-ink-soft`, `text-ink-muted`, `text-lapis`, `bg-lapis`, `bg-turmeric`, `text-turmeric-ink`, `text-sabz`, `text-sindoor`, `border-rule`, `border-rule-strong`, `rounded-sheet`, `shadow-sheet`, etc.).
2. **The One-Turmeric Rule (`UI_UX_DESIGN_LANGUAGE.md` §3.2):** `--turmeric` is reserved for **at most ONE focal element per view** (e.g., primary `"Begin Paper"` CTA on Prepare Setup, active tab indicator in nav/review, `<10 min` timer warning, or `"marked for review"` dot). Never use raw `--turmeric` as text on paper—always use `text-turmeric-ink` (WCAG AA `5.01:1`).
3. **English LTR Layout Only (`AGENTS.md` Rule 3):** Build one English (`lang="en" dir="ltr"`) interface across all navigation, headings, stamps, labels, and tables. No `/ur` routes, no RTL page chrome, and no bilingual UI headers. *(Only when an MCQ row itself contains Urdu subject text in `question_urdu`, render that isolated stem paragraph with `lang="ur" dir="rtl" className="font-urdu text-urdu"` inside the LTR sheet.)*
4. **Typography Discipline:**
   - `font-display` (`Rozha One`): **only ≥ 28px** (`text-display-m`, `text-display-l`, `text-display-xl`) for mastheads, page titles, and big result scores. Never on buttons or body copy.
   - `font-read` (`Literata`): question stems (`text-stem`, ≥ `17px` on mobile) and explanations/guides (`text-read`).
   - `font-ui` (`Atkinson Hyperlegible Next`): MCQ options (`text-option`), buttons, form controls, navigation, and labels (`l / I / 1` and `O / 0` never collide).
   - `font-mono` (`Martian Mono`, `tabular-nums slashed-zero`): every number, timer (`mono-wide`), roll number, table metric (`mono-condensed`), percentage, and date badge.
5. **Color + Glyph + Word Accessibility:** Every correctness, readiness, or account state must display **color + icon/glyph + text label** (e.g. `✓` + `sabz` + `"Correct"`, `✗` + `sindoor` + `"Your answer"`).
6. **Strict Job-to-Job UI Isolation:** Inside a job (`/jobs/[slug]/*`), every number, session, pool count, mock list, and cache key includes `exam_id` / `slug`. Switching jobs swaps the entire job context cleanly without leaking or altering another job's state.
7. **No Emoji in Production UI:** Replace all wireframe emoji with crisp `1.75px`-stroke inline SVG icons (Lucide-compatible geometry + 12 custom Kashi & Kaghaz SVG marks).

---

## 2. Complete Sitemap & Access Matrix (26 Routes)

```mermaid
flowchart TD
    subgraph Public["1. Public Gazette Shell (anon + auth)"]
      L["/  Landing Gazette"]
      JD["/jobs  All Jobs Directory"]
      JP["/jobs/[slug]  Public Job Syllabus + 10 Samples"]
      GD["/guides & /guides/[slug]  Concept Guides"]
      LG["/login  Login-Only Portal"]
    end

    subgraph CandGlobal["2. Candidate Global Shell (authenticated)"]
      MJ["/my-jobs  My Jobs Deck + Add Job Picker"]
      HI["/history  Cross-Job Session History"]
      PR["/profile  Profile, Theme, Export, Reset"]
    end

    subgraph CandJob["3. Job-Scoped Shell (/jobs/[slug]/* — enrolled)"]
      JH["/jobs/[slug]/home  Job Hub"]
      PS["/jobs/[slug]/prepare  Prepare Slip Setup"]
      ML["/jobs/[slug]/mock  Mock Lobby"]
      PG["/jobs/[slug]/progress  Per-Job Progress Ledger"]
      BK["/jobs/[slug]/bank  Secondary Question Bank"]
    end

    subgraph Focus["4. Distraction-Free Focus Shell (session owner)"]
      PRUN["/prepare/session/[id]  Prepare Runner"]
      PSUM["/prepare/session/[id]/summary  Prepare Summary + Review"]
      MRUN["/mock/[id]  Strict Timed Mock Runner"]
      MRES["/mock/[id]/result  Gazette Result Card + Forensic Review"]
    end

    subgraph Admin["5. Superadmin Control Room (/admin/* — staff + MFA)"]
      AMFA["/admin/mfa  TOTP Enroll & Step-Up Gate"]
      AOV["/admin  Platform Overview"]
      AUS["/admin/users  Users Directory"]
      AU360["/admin/users/[id]  User-360 Case File + Session Drilldown"]
      AJB["/admin/jobs  Jobs Catalog & Config"]
      AJA["/admin/jobs/[slug]  Job Cohort Analytics & Syllabus Editor"]
      AMCQ["/admin/mcqs  MCQ Bank, Editor & Revisions"]
      AREP["/admin/mcqs/reports  Moderation Queue + Key Re-grader"]
      APSY["/admin/mcqs/psychometrics  Item Difficulty & Auto-Flags"]
      AAUD["/admin/audit  Immutable Audit Log"]
    end

    L --> LG --> MJ
    LG --> AOV
    MJ --> JH
    JH --> PS --> PRUN --> PSUM --> JH
    JH --> ML --> MRUN --> MRES --> JH
    JH --> PG
    JH --> BK
    AOV --> AUS --> AU360
    AOV --> AJB --> AJA
    AOV --> AMCQ --> AREP
    AMCQ --> APSY
```

### Route-by-Route Guard, Shell & Surface Matrix

| # | Route | Route Group | Shell | Access Guard | Surface Layer Recipe | Primary Data Source (RPC / Table) |
|---|---|---|---|---|---|---|
| 1 | `/` | `(public)` | Gazette | Public (`use cache`) | `.bg-kashi .grain` | `exams` + `agencies` + `subjects` |
| 2 | `/jobs` | `(public)` | Gazette | Public (`use cache`) | `.bg-kashi .grain` | `exams` + `agencies` + `subjects` |
| 3 | `/jobs/[slug]` | `(public)` | Gazette | Public (`use cache`) | `.bg-kashi-faint .grain` | `exams`, `subjects`, `job_announcements`, `get_public_job_samples(slug)` |
| 4 | `/guides` | `(public)` | Gazette | Public (`use cache`) | `.bg-kashi-faint .grain` | `concept_guides` + `exams` |
| 5 | `/guides/[slug]` | `(public)` | Gazette | Public (`use cache`) | `bg-paper .grain` (`max-w-reading`) | `concept_guides` |
| 6 | `/login` | `login` | Minimal Auth | Public (`Suspense`) | `.bg-kashi .grain` | `supabase.auth.signInWithPassword` |
| 7 | `/dashboard` | `dashboard` | Redirector | Auth required | — | Redirects staff -> `/admin`, candidate -> `/my-jobs` |
| 8 | `/my-jobs` | `(candidate)` | Candidate Global | Auth required | `.bg-kashi .grain` | `get_my_jobs()`, `exams`, `enroll_in_job()` |
| 9 | `/history` | `(candidate)` | Candidate Global | Auth required | `.bg-kashi-faint .grain` | `quiz_sessions` + `quiz_attempts` + `exams` (RLS own) |
| 10 | `/profile` | `(candidate)` | Candidate Global | Auth required | `bg-paper .grain` | `profiles`, `entitlements`, `export_my_data()`, `reset_my_job_progress()`, `request_account_deletion()` |
| 11 | `/jobs/[slug]/home` | `(job)` | Job-Scoped | Auth + enrolled in `slug` | `.bg-kashi .grain` | `get_job_progress(exam_id)`, `job_announcements` |
| 12 | `/jobs/[slug]/prepare` | `(job)` | Job-Scoped | Auth + enrolled | `.bg-kashi-faint .grain` | `get_prepare_pool_counts()`, `create_prepare_session()` |
| 13 | `/jobs/[slug]/mock` | `(job)` | Job-Scoped | Auth + enrolled | `.bg-kashi-faint .grain` | `exams`, `quiz_attempts` (mocks), `quiz_sessions` (active mock), `create_mock_session()` |
| 14 | `/jobs/[slug]/progress` | `(job)` | Job-Scoped | Auth + enrolled | `.bg-kashi-faint .grain` | `get_job_progress(exam_id)` |
| 15 | `/jobs/[slug]/bank` | `(job)` | Job-Scoped | Auth + enrolled (no active mock) | `bg-paper .grain` | `search_job_bank_paginated()`, `toggle_mcq_bookmark()`, `save_mcq_note()` |
| 16 | `/prepare/session/[id]` | `(focus)` | Exam Focus | Auth + session owner | `bg-paper .grain` + `.sheet-ruled` | `get_session_state()`, `check_prepare_answer()`, `finish_prepare_session()` |
| 17 | `/prepare/session/[id]/summary` | `(focus)` | Exam Focus | Auth + session owner | `.bg-kashi-faint .grain` | `finish_prepare_session()`, `get_session_review()` |
| 18 | `/mock/[id]` | `(focus)` | Exam Focus | Auth + session owner | `bg-paper .grain` + `.sheet-ruled` | `get_session_state()`, `save_mock_draft()`, `submit_mock_session()` |
| 19 | `/mock/[id]/result` | `(focus)` | Exam Focus | Auth + submitted session | `.bg-kashi-faint .grain` + `.gazette-frame` | `get_session_review(id, filter)` |
| 20 | `/admin/mfa` | `(admin)` | Admin Gate | Staff role (`404` otherwise) | `bg-paper` (dense, no grain) | `admin_whoami()`, `supabase.auth.mfa.*` |
| 21 | `/admin` | `(admin)` | Control Room | `superadmin` + `aal2` *(redirect mod -> `/admin/mcqs`, support -> `/admin/users`)* | `bg-paper` | `admin_get_platform_overview()` |
| 22 | `/admin/users` | `(admin)` | Control Room | `superadmin`/`support` + `aal2` | `bg-paper` | `admin_list_users(...)` |
| 23 | `/admin/users/[id]` | `(admin)` | Control Room | `superadmin`/`support` + `aal2` | `bg-paper` | `admin_get_user_360()`, `admin_get_user_job_progress()`, `admin_list_user_sessions()`, `admin_get_session_detail()` |
| 24 | `/admin/jobs` | `(admin)` | Control Room | `superadmin` + `aal2` | `bg-paper` | `admin_get_platform_overview()`, `admin_upsert_exam()` |
| 25 | `/admin/jobs/[slug]` | `(admin)` | Control Room | `superadmin` + `aal2` | `bg-paper` | `admin_get_job_analytics()`, `admin_get_exam_config()`*, `admin_upsert_exam()`, `admin_upsert_subject()` |
| 26 | `/admin/mcqs` (+ `/reports`, `/psychometrics`) | `(admin)` | Control Room | `moderator` or (`superadmin` + `aal2`) | `bg-paper` | `staff_list_mcqs()`*, `staff_get_mcq_detail()`*, `staff_upsert_mcq()`, `staff_list_reports()`, `staff_resolve_report()`, `admin_fix_mcq_key()`, `admin_list_item_psychometrics()` |
| 27 | `/admin/audit` | `(admin)` | Control Room | `superadmin` + `aal2` | `bg-paper` | `admin_list_audit_logs()` |

*(Items marked `*` are covered in Section 6: `0011_ui_support_rpcs.sql`.)*

---

## 3. The 5 Layout Shells & Responsive Navigation

### 3.1 Shell 1 — Public Gazette Shell (`src/components/layout/GazetteHeader.tsx` + `GazetteFooter.tsx`)
- **Already built on `/`;** extend nav links cleanly to: `Open Jobs (/jobs)` · `Guides (/guides)` · `How It Works (/#how-it-works)`.
- **Right controls:** `ThemeToggle` + `Candidate Login` (`btn-lapis`). *(Keep header 100% static so public pages stay `○ Static` under `cacheComponents` without reading `cookies()` in the header!)*

### 3.2 Shell 2 — Candidate Global Shell (`src/app/(candidate)/layout.tsx`)
Used when the user is **outside** a specific job (`/my-jobs`, `/history`, `/profile`):
- **Sticky Top Bar (`h-topbar`, `max-w-app`):**
  - Left: `BrandLogo` (`/my-jobs`) + Desktop links: `My Jobs` · `History` · `Profile`.
  - Right:
    - **Active Job Quick-Jump Chip** (if `active_exam_id` is set, e.g. `Resume PPSC IO -> /jobs/ppsc-intelligence-officer-bs16/home`).
    - **Streak Chip** (`Martian Mono`: flame SVG + `6d` when `streak_days > 0`).
    - **Notification Bell (`NotificationPopover`)**: unread badge count from `user_notifications` (`key_regraded`, `report_resolved`, `entitlement`, `announcement`); clicking opens a paper popover with `"Mark all read"`.
    - `ThemeToggle` + `SignOutButton`.
- **Mobile Bottom Nav (`md:hidden`, `h-bottomnav`):** 3 equal `>=48px` tabs (`My Jobs`, `History`, `Profile`) with `2px` top turmeric border on active tab.

### 3.3 Shell 3 — Candidate Job-Scoped Shell (`src/app/(job)/jobs/[slug]/layout.tsx`)
Used whenever studying **inside one job** (`home`, `prepare`, `mock`, `progress`, `bank`):
- **Agency Top Hairline (`3px`):** Top edge of viewport wears the current job's agency color (`border-t-3` in `agency-ppsc` lapis, `agency-psca` firoza, `agency-fpsc` sabz, or `agency-nts` turmeric) so the user always feels anchored in *this* job's space.
- **Sticky Top Bar (`h-topbar`):**
  - Left: **Job Switcher (`JobSwitcherDropdown`)** — displays `[PPSC] Intelligence Officer ▾`. Clicking opens a crisp paper menu listing all active enrolled jobs (with readiness `%` in `Martian Mono`) + `"Manage / Add Job -> /my-jobs"`. Switching navigates to the equivalent sub-tab of the newly selected job (e.g. `/jobs/ppsc-.../progress` -> `/jobs/psca-.../progress`) and updates `profiles.active_exam_id`.
  - Right: Free-quota or Pass badge (`FREE · 18/30 TODAY` or `JOB PASS`), `NotificationPopover`, `ThemeToggle`, user avatar link to `/profile`.
- **Desktop Left Sidebar (`hidden lg:flex w-60 shrink-0 flex-col`, sticky below topbar):**
  - Top mini admit-stub showing `ROLL NO PPSC-IO-00001`, countdown (`41d left`), and compact readiness pill (`62%`).
  - **Primary 4 Study Links:**
    1. `Home` (`/jobs/[slug]/home`)
    2. `Prepare` (`/jobs/[slug]/prepare`)
    3. `Mock Test` (`/jobs/[slug]/mock`)
    4. `Progress` (`/jobs/[slug]/progress`)
  - **Secondary Links (below hairline rule):**
    - `Question Bank` (`/jobs/[slug]/bank`)
    - `All My Jobs` (`/my-jobs`)
- **Mobile Bottom Nav (`lg:hidden fixed bottom-0 inset-x-0 h-bottomnav`):**
  - Exactly 4 thumb-zone tabs (`Home` · `Prepare` · `Mock` · `Progress`). Active tab uses `border-t-2 border-turmeric text-ink font-semibold`.

### 3.4 Shell 4 — Distraction-Free Exam Focus Shell (`src/app/(focus)/...`)
Used for `/prepare/session/[id]`, `/mock/[id]`, and their post-finish summary/result screens:
- **Hides all global headers, sidebars, footers, and bottom bars.**
- **Runner Top Bar (`h-topbar`, `bg-sheet border-b border-rule`):**
  - Left: `✕` Exit button (triggers non-destructive confirmation dialog) + Job short badge (`PPSC IO`).
  - Center: `7 / 20` (`Martian Mono`) + current subject tag (`Pakistan Studies`).
  - Right: `InvigilatorClock` + Bookmark button (Prepare) or OMR Palette drawer button `63/100` (Mock mobile).
  - Bottom edge of header: `2px` full-width progress thread (`bg-sunk` track, `bg-turmeric` fill proportional to answered/current question).

### 3.5 Shell 5 — Superadmin & Staff Control-Room Shell (`src/app/(admin)/layout.tsx`)
- **Mandatory Top Security Bar (`28px`, `bg-sindoor text-on-sindoor font-mono text-caption uppercase`):**
  - `"STAFF VIEW · ACCESS IS LOGGED"` on left; `"ROLE: SUPERADMIN · MFA: AAL2"` on right.
- **MFA Gate Enforcement in Layout:**
  - Calls `admin_whoami()`.
  - If `requires_mfa === true` (`superadmin` or `support` currently at `aal1`) and pathname is not `/admin/mfa`, renders the inline `<AdminMfaGate />` (or redirects to `/admin/mfa`) so no `admin_*` RPC fails mid-render.
  - Role-based default landing & nav items:
    - **`superadmin`:** `Overview (/admin)` · `Users (/admin/users)` · `Jobs (/admin/jobs)` · `MCQs (/admin/mcqs)` · `Reports (/admin/mcqs/reports)` · `Psychometrics (/admin/mcqs/psychometrics)` · `Audit Log (/admin/audit)`.
    - **`moderator`:** `MCQs (/admin/mcqs)` · `Reports (/admin/mcqs/reports)` · `Psychometrics (/admin/mcqs/psychometrics)`. *(Visiting `/admin` auto-redirects moderator to `/admin/mcqs`.)*
    - **`support`:** `Users (/admin/users)`. *(Visiting `/admin` auto-redirects support to `/admin/users`.)*
- **Dense Control-Room Mode:** `max-w-admin` (`1440px`), `text-admin` (`14px`), `mono-condensed` numbers, sticky table headers, zero `.bg-kashi` background pattern, zero decorative motion.

---

## 4. Public & Candidate Pages — Screen-by-Screen UI/UX Plan (16 Routes)

---

### Page 4.1 — Landing Page: *"The Gazette Front Page"* (`/`)
- **Status:** Built (`HeroGazette`, `SampleMcqCard`, `OpenJobsRail`, `HowItWorksStrip`, `GazetteHeader`, `GazetteFooter`).
- **Planned Refinements (M5 polish):**
  - Wire `AdmitJobCard` links on Landing to `/jobs/[slug]` (Public Job Page) as secondary `"Syllabus & Sample"` link alongside primary `"Prepare -> /login?job=[slug]"`.
  - Add Gazette Masthead dateline strip (`Pakistan Competitive Exam Gazette · English Edition`) and pricing/plan transparency strip (`Free Starter` vs `Job Pass` — fake-door validation ready, zero dark patterns).
  - **Turmeric focus (1 max):** Primary `"Sign In to Prepare"` hero CTA (`btn-turmeric`).

---

### Page 4.2 — Public Jobs Directory (`/jobs`)
- **Purpose:** SEO-indexed catalog of all published government job tracks so organic candidates can browse by testing agency (`PPSC`, `PSCA`, `FPSC`, `NTS`) or category.
- **Layout (`max-w-app`):**
  - **Header Masthead:** `Rozha One` `display-l` `"Open Competitive Job Tracks"`, subtitle explaining strict per-job question banks and negative-marking mock simulations.
  - **Filter Strip (URL searchParams inside `<Suspense>` or instant client filter over cached list):**
    - Agency filter pills: `All` · `PPSC` · `PSCA` · `FPSC` · `NTS`.
    - Search input (`Search post title, BS scale, or department...`).
  - **2-Column Admit-Card Grid (`grid-cols-1 lg:grid-cols-2 gap-5`):**
    - Reuses `AdmitJobCard` (`agencyShort`, `bpsScale`, `title`, `department`, `totalMcqs`, `mockQuestions`, `mockMinutes`, `negativePenalty`, `subjectsCount`).
    - Clicking a card opens `/jobs/[slug]`.
- **Data:** Cached `"use cache"` query (`cacheLife("hours")`, `cacheTag("catalog-jobs")`) on `exams` (`is_published = true`) joined with `agencies` and `subjects(id)`.

---

### Page 4.3 — Public Job Detail & Sample Paper (`/jobs/[slug]`)
- **Purpose:** High-converting SEO landing page for a specific post (e.g. *PPSC Intelligence Officer BS-16*): shows official test pattern, syllabus weight ledger, official announcements, and **up to 10 interactive sample MCQs** (`get_public_job_samples`).
- **Layout (`max-w-app`, 12-col desktop grid):**
  - **Top Admit-Card Hero Banner (`sheet-card` with agency top border):**
    - Agency name, post title (`Rozha One`), BS scale, department, official test date countdown (if `official_test_date` set).
    - 4-cell Exam Pattern Strip (`Martian Mono`): `100 Questions` · `90 Minutes (54s/Q)` · `-0.25 Negative Marking` · `40% Passing`.
    - Primary CTA (`btn-turmeric`): `"Start Preparing for This Job ->"` (if signed in: enrolls/opens `/jobs/[slug]/home`; if signed out: `/login?job=[slug]`).
  - **Left Column (7 cols) — Interactive 10-MCQ Sample Paper:**
    - Renders up to 10 real verified MCQs returned by `get_public_job_samples(slug)` on `.sheet-ruled` cards.
    - Visitor can tap any option to experience the real `OmrOptionRow` fill -> `ExaminerStamp` -> `MarginNote` (`Why` + `Extra Info`) loop right on the page!
    - Footer callout after Q10: `"Unlock all {total_mcqs} verified MCQs, mistake spaced-repetition, and full 90-minute mocks."`
  - **Right Column (5 cols, sticky) — Official Syllabus Weight Ledger & Updates:**
    - Ruled table of `subjects` (`name`, `syllabus_weight_label`, `mock_allocation`, `question_count`, ink-proportion bar).
    - `cutoff_guidance_md` & `syllabus_summary_md` notes if populated.
    - Latest `job_announcements` (`test_date`, `syllabus`, `admit_card`, `result`) with official source links.
- **Data:** `exams` + `subjects` + `job_announcements` (`"use cache"`, `cacheTag("job:" + slug)`) + `get_public_job_samples(slug)`.

---

### Page 4.4 — Concept & Syllabus Guides (`/guides` & `/guides/[slug]`)
- **Purpose:** Clean, distraction-free study guides (e.g., *PPSC Negative Marking Strategy*, *PSCA Networking Fundamentals*) without ad clutter.
- **`/guides` Directory (`max-w-app`):**
  - Filter by Job (`All Jobs`, `PPSC IO`, `PSCA PCO`) and Category (`Syllabus`, `Strategy`, `Subject Notes`).
  - Editorial index cards (`title`, `summary`, `read_minutes` in `Martian Mono`, associated job badge).
- **`/guides/[slug]` Reader (`max-w-reading` `736px` + desktop floating TOC):**
  - Newspaper-grade reading sheet: `Rozha One` title, `Martian Mono` read time + updated date, `Literata` body copy (`1rem`, line-height `1.7`, `text-wrap: pretty`).
  - Bottom CTA card linking directly to the matching job's Prepare setup (`/jobs/[slug]/prepare`).
- **Data:** `concept_guides` (`is_published = true`) via `"use cache"` (`cacheLife("days")`).

---

### Page 4.5 — Candidate Sign-In (`/login`)
- **Status:** Built (`LoginPage` + `LoginCard` with password show/hide, forgot-password recovery flow, `?job=` track badge, `?next=` open-redirect-safe return, role-aware redirect to `/admin` vs `/my-jobs`).
- **Planned Addition:** When `?enroll=[slug]` arrives on `/my-jobs` after login, auto-open the 1-click enrollment sheet for that job.

---

### Page 4.6 — My Jobs Home & Onboarding Job Picker (`/my-jobs`)
- **Purpose:** Candidate's central home deck showing one admit-card per enrolled job, plus frictionless job enrollment (`<60 seconds` to first MCQ).
- **Data:** `get_my_jobs()` RPC + published `exams` catalog (`agencies`, `subjects(id)`).
- **Case A — First-Time User (`get_my_jobs()` returns `[]`) -> Inline Onboarding Picker:**
  1. Step 1: `"Which job test are you preparing for?"` — Search bar + agency filter pills + selectable Admit Cards for all published jobs.
  2. Step 2 (inline drawer/modal upon picking a job):
     - Optional **Test Date** date-picker (pre-filled if `official_test_date` exists, or `"Not announced yet"` checkbox).
     - **Target Score** slider/chips (`75%`, `80%`, `85%`, `90%`; default `80`).
     - Primary button (`btn-turmeric`): `"Issue Roll Number & Open Job Hub ->"` -> calls `enroll_in_job(exam_id, test_date, target_score)` -> redirects straight to `/jobs/[slug]/home?onboarding=1`.
- **Case B — Returning User (`1+` enrolled jobs):**
  - **Header Row:** `"My Job Tracks"` (`Rozha One` `display-l`) + `"+ Add Another Job"` button (`btn-lapis` outline).
  - **Active Enrolled Admit-Cards Grid (`1 col` mobile, `2 cols` desktop if 2+ jobs):**
    - Left face of Admit Card:
      - `3px` agency top bar + `[PPSC]` badge + `BS-16` scale.
      - Job title (`Rozha One` `display-m`).
      - `ROLL NO PPSC-IO-00001` (`Martian Mono` condensed) · Test countdown (`Test in 41 days` or `Set test date`).
      - Mini progress ledger: `Seen 742 / 2,154` · `Wrong due: 14` · `Last mock: 58.8%` · `Streak: 6d`.
    - Perforated Right Stub (semicircle top/bottom notches + dashed border):
      - `ReadinessSeal` mini (`62%`) + `"Continue ->"` (`links to /jobs/[slug]/home`).
    - Card overflow menu (`⋯`): `"Edit test date & target"`, `"Archive job"` (sets `active_exam_id` away first, then updates `user_exam_enrollments.status = 'archived'` — keeps 100% of history).
  - **Archived Jobs Accordion (if any):** Collapsed section at bottom with `"Restore"` action (`enroll_in_job` reactivates seamlessly).
  - **Free-Plan Multi-Job Guard:** If `enroll_in_job` returns `free_plan_job_limit`, show a calm upgrade/archive sheet: `"Free accounts keep 1 active job at a time. Archive your current job (zero progress lost) or unlock All-Access."`

---

### Page 4.7 — Job Hub: *"Your Admit Card"* (`/jobs/[slug]/home`)
- **Purpose:** Daily command center for **one specific job**. Gets the user into a Prepare drill or resumed session in **one tap**.
- **Data:** `get_job_progress(exam_id)` (returns `job`, `enrollment`, `readiness`, `coverage`, `accuracy`, `activity`, `subjects`, `mock_trend`, `active_prepare_session` in `<50ms`!) + latest `job_announcements` (limit 2).
- **Choreographed Entrance (`.reveal-stagger`, `UI_UX_DESIGN_LANGUAGE.md` §8.3):**
  1. **Zone 1 — Full Admit-Card Header (`--i: 0`):**
     - Left: Agency header, Job Title (`Rozha One`), Roll Number (`PPSC-IO-00001`), Target Score (`Target 85%`), Test countdown (`41 days left · ~35 unseen/day needed` or inline `"Set exam date"` trigger).
     - Right: **`ReadinessSeal` (`112px` scalloped wax seal)**:
       - If `< 20` total answers (`is_unlocked === false`): shows hollow seal `12 / 20` + `"Answer 8 more MCQs to unlock Readiness"`.
       - If unlocked: animated SVG ring fill + `Rozha One` score (`62`) + band pill (`Getting started` / `Building` / `Almost ready` / `Exam ready` with embossed khatam star) + `"How is this calculated?"` info popover showing exact live `M_w`, `S_mock`, `A_recent` breakdown!
  2. **Zone 2 — Resume Strip (`--i: 1`, rendered ONLY when `active_prepare_session !== null` or onboarding):**
     - **If `active_prepare_session` exists:** High-visibility paper ticket (`border-l-3 border-l-turmeric bg-sheet`):
       `"Unfinished Session: Prepare · Mix — 12 of 30 answered"` with primary button `"Resume Question 13 ->"` (`/prepare/session/[session_id]`).
     - **If `?onboarding=1` & `answers_total === 0`:** `"Start Your First 10 MCQs (Untimed)"` button (`btn-turmeric`) that calls `create_prepare_session(exam_id, { pool: 'unseen', count: 10, time_mode: 'none' })` immediately!
  3. **Zone 3 — The Two Asymmetric Study Doors (`--i: 2`, `UI_UX_DESIGN_LANGUAGE.md` §9.2):**
     - **Left Door (7 cols desktop, primary `sheet-card` with subtle corner khatam ornament): `Prepare Mode`**
       - Heading: `"Prepare"` (`Rozha One`) · `"Unseen, Wrong & Mix drills with instant Why + Extra Info after every MCQ."`
       - Live pool micro-pills (`Martian Mono`): `1,412 Unseen` · `47 Wrong` · `14 Due Today`.
       - CTA: `"Configure Prepare Paper ->"` (`/jobs/[slug]/prepare`).
     - **Right Door (5 cols desktop, inverted `bg-paper-inverted text-ink-inverted`): `Mock Test`**
       - Heading: `"Mock Hall"` (`Rozha One`) · `"Official 100-MCQ · 90m timed paper. Strict negative marking. Answers revealed after submit."`
       - Meta: `Last Mock: 58.8%` · `Best: 64.0%`.
       - CTA: `"Enter Mock Lobby ->"` (`/jobs/[slug]/mock`).
  4. **Zone 4 — Today's Ledger & Smart Examiner Shortcuts (`--i: 3`):**
     - **Today Strip (`Martian Mono` 4-stat bar):** `Today: 18 / 30 goal` · `Job Streak: 6 days` · `7d Accuracy: 71.4%` · `Coverage: 34.4%`.
     - **Examiner Action Notes (1-click pre-filled Prepare launchers):**
       - If `wrong_pool_count > 0`: `"47 wrong answers are waiting in your recovery pool (14 due today)."` -> `[Fix 20 Wrong Now ->]` (navigates to `/jobs/[slug]/prepare?pool=wrong&count=20`).
       - Weakest high-weight subject (`subjects[0]` from `get_job_progress`, already sorted weakest mastery first!): `"Weakest high-weight subject: Pakistan Studies (38% mastery · 15% exam weight)."` -> `[Drill Pakistan Studies ->]` (`/jobs/[slug]/prepare?subject=[id]&pool=mix&count=20`).
  5. **Zone 5 — Official Job Updates (if `job_announcements` exist):** Compact 1–2 line ticker at bottom.

---

### Page 4.8 — Prepare Setup: *"The Official Exam Slip"* (`/jobs/[slug]/prepare`)
- **Purpose:** UWorld-inspired single-screen session builder styled like a crisp official exam slip with dotted leader lines (`UI_UX_DESIGN_LANGUAGE.md` §9.3).
- **Data:**
  - Server loads initial `get_prepare_pool_counts(exam_id, null)` + user's saved `prepare_defaults` from `user_exam_enrollments` + active `subjects` list.
  - Accepts URL query overrides (`?pool=wrong&count=20&subject=3`) from Job Hub / Progress shortcuts.
  - When the user changes selected `subject_ids`, client re-calls `get_prepare_pool_counts(exam_id, selectedSubjectIds)` (debounced `150ms`) so available counts update live!
- **Layout (`max-w-narrow` `928px`, single `.gazette-frame` slip):**
  1. **Row 1 — `1. Which MCQs?` (Radio cards with OMR bubbles & live `Martian Mono` counts):**
     - `(•) Mix` *(Recommended tag in `text-turmeric-ink`)* — `{mix_available} available`
       - Expandable inline ratio bar when `Mix` is active: `[50/50]` · `[70% Unseen / 30% Wrong (Default)]` · `[90/10]`.
     - `( ) Unseen` — `{unseen} available` (disabled with struck ring + `"Bank completed!"` note if `0`).
     - `( ) Wrong Recovery` — `{wrong} available ({due_today} due)` (disabled with `"No wrong MCQs yet"` if `0`).
     - `( ) Full Revision` — `{total} available` (includes Mastered items for final-week cramming).
     - Checkbox below: `[ ] Prioritize Bookmarked ({bookmarked})`.
  2. **Row 2 — `2. How many MCQs?` (Ticket-stub chips):**
     - `[10]` `[20]` `[30]` `[50]` `[100]` + `[Custom: ___]` (`1–200`).
     - **Smart Pool Fallback Banner (never blocks user!):**
       - If user picks `Wrong` + `20` when only `12` wrong exist: shows inline margin banner:
         `"Only 12 wrong MCQs available. Start with 12, or top up remaining 8 from Unseen?"` -> toggle `[Fill with Unseen (20 total)]` vs `[Just 12]`.
       - If free user has `< requested` free daily Prepare MCQs remaining (`free_daily_mcq_limit - today_answers`): shows transparent notice `"12 free Prepare MCQs remaining today (resets midnight PKT)"` and caps/offers Job Pass info without trapping.
  3. **Row 3 — `3. Time & Pace`:**
     - Segmented chips: `No limit` · `Relaxed (1.5x)` · `Exam pace (1x)` · `Speed (0.75x)` · `Custom (__ min)`.
     - Live calculated readout in `Martian Mono`: `"= 18 min 00 sec for 20 MCQs (54s / MCQ official pace)"`.
     - Toggle (ON by default): `[✓] Pause clock while reading explanation` *(measures honest thinking time, doesn't punish studying the Margin Note)*.
     - Secondary Disclosure (`Advanced`): `[ ] Reveal answers only at end of session` (`reveal_at_end`).
  4. **Row 4 — `4. Syllabus Subjects`:**
     - Default: `All 10 Subjects` pill; expanding reveals multi-select subject checkboxes with syllabus weight (`15%`) and subject question count.
  5. **Slip Tear-Off Footer:**
     - Checkbox: `[✓] Remember as my default slip for this job` (`p_remember_defaults`).
     - Single Turmeric CTA (`btn-turmeric`, `w-full sm:w-auto`, `min-h-13`):
       **`"Begin Paper · 20 MCQs · 18 min ->"`**
     - Calls `create_prepare_session(exam_id, config, remember)` -> navigates to `/prepare/session/[session_id]`.

---

### Page 4.9 — Prepare Session Runner: *"The Ruled Sheet"* (`/prepare/session/[id]`)
- **Purpose:** Core learning loop. Calm, fast, zero-clutter single-column sheet (`max-w-reading` `736px`).
- **Data:**
  - Initial load / reload: `get_session_state(session_id)` restores exact `current_seq_no`, `items` (with shuffled `options` `{label, key, text}`), already-answered reveals, bookmarks, and timer budget.
  - On option tap: `check_prepare_answer(session_id, seq_no, selectedKey, timeSpentMs, confidence)`.
- **Screen Zones (Mobile `360px` & Desktop `736px`):**
  1. **Minimal Focus Top Bar (`h-topbar`):**
     - `✕` Exit -> confirmation sheet (`"Leave session? Your {answeredCount} answers are saved. Resume anytime from Job Hub."` `[Stay]` `[Save & Exit -> /jobs/[slug]/home]`).
     - `Q 07 / 20` (`Martian Mono`) + Subject pill (`Pakistan Studies`).
     - `InvigilatorClock`:
       - Untimed: quiet count-up elapsed stopwatch (`04:18`).
       - Timed: countdown (`11:42`); when answer is revealed and `pause_on_reveal === true`, clock pauses immediately, dims to `60%`, and displays `⏸ PAUSED` badge! Under `10:00` -> turmeric chip; under `02:00` -> sindoor pulse.
     - Bookmark paper-tab button (`toggle_mcq_bookmark(mcq_id)` — optimistic toggle).
     - `2px` bottom turmeric progress thread (`width: (answered / total) * 100%`).
  2. **The Ruled Question Sheet (`.sheet-ruled`):**
     - Left margin (inside `3.5rem` indent, left of red vertical margin line): `Q07` in faded sindoor `Martian Mono`.
     - Top-right slot reserved for `ExaminerStamp` (`min-h-9` so layout never jumps when stamp lands!).
     - **Question Stem (`Literata`, `text-stem`, `17px–19px`):** crisp serif stem. If `question_urdu` is non-empty, optional compact `[Show Urdu stem]` pill reveals `<p lang="ur" dir="rtl" className="font-urdu text-urdu mt-3">` below English stem.
     - **Optional P1 Confidence Strip (subtle, non-blocking, toggled in settings):** `[Sure]` / `[Guess]` selector before or alongside answer; remember `confidence = 'guess'` prevents lucky guesses from advancing mastery in `0007`!
     - **OMR Option List (`role="radiogroup"`, `space-y-2.5`):**
       - 4 (or 5) `OmrOptionRow` buttons (`min-h-option` `56px`).
       - **One tap = check answer** (optimistically fills selected bubble in `lapis` + disables rows while `check_prepare_answer` resolves in `<300ms`; `navigator.vibrate?.(8)` subtle pencil tap on Android).
  3. **Choreographed Instant Reveal (`<700ms` total, when `reveal_at_end === false`):**
     - `OmrOptionRow` transitions:
       - If correct: selected row turns `correct` (`sabz` bubble with `✓`, `3px` left sabz bar, `"Correct"` label).
       - If wrong: user's row turns `wrong` (`sindoor` bubble with `✗`, `3px` left sindoor bar, `"Your answer"` label) AND the true answer row turns `correct` (`sabz` bubble with `✓`, `"Correct"` label). Remaining rows dim (`muted`).
     - `ExaminerStamp` (`✓ CORRECT` or `✗ INCORRECT`) stamps top-right (`420ms` `--ease-stamp`). If `newly_mastered === true`, a subtle khatam-star `"MASTERED (2x)"` badge appears beside the stamp!
     - Screen-reader `aria-live="polite"` announces: `"Incorrect. Correct answer C: Quaid-e-Azam. Why: ..."`.
     - `+120ms`: **`MarginNote` unfolds below options** (`3px` turmeric left border on `bg-sunk`):
       - **`WHY`:** `explanation_why_md` (if empty: `"Explanation coming soon — flag to prioritize"` with 1-click report trigger).
       - **`EXTRA INFO`:** `explanation_extra_md` (auto-collapsed behind `"Read more"` dotted link if `> 320` chars).
       - **`Ref`:** `source_label` in `Martian Mono`.
       - **Utility Footer inside Margin Note:** `Report MCQ` (opens compact inline drawer: `wrong_answer | typo | unclear | no_explanation | duplicate | other` + details -> `submit_mcq_report`) · `Add Personal Note` (inline textarea autosaving via `save_mcq_note`).
  4. **Sticky Thumb-Zone Bottom Bar (`bg-paper/95 border-t border-rule`):**
     - Before answering: subtle `"Skip Question ->"` ghost button (leaves item `unseen`!) + keyboard hint on desktop (`Press 1–4 or A–D to answer`).
     - After reveal: full-width (mobile) / right-aligned (desktop) **`"Next Question ->"`** (`btn-lapis`, or `"Finish Paper ->"` in `btn-turmeric` on final question).
  5. **Keyboard Shortcuts (Desktop):** `1–4` / `A–D` select option · `Enter` / `ArrowRight` next question · `B` toggle bookmark · `N` focus personal note.
  6. **Offline Resilience:** If `check_prepare_answer` fails due to network drop, keep selected bubble in `"Syncing..."` pill state with local retry button + automatic reconnect retry so the user never loses their place.
  7. **When Timer Hits `00:00`:** Non-punitive paper modal: `"Time's up! You answered {answered} of {total} MCQs."` -> `[Finish & View Summary]` (unanswered items stay `unseen`, never marked wrong!) or `[Continue Remaining Untimed]`.

---

### Page 4.10 — Prepare Session Summary & Review (`/prepare/session/[id]/summary`)
- **Purpose:** Closes the retrieval loop by showing mastery movement (`Newly Mastered` vs `Added to Wrong Pool`) and per-subject performance.
- **Data:** `finish_prepare_session(session_id)` + lazy/tabbed `get_session_review(session_id, filter)`.
- **Layout (`max-w-narrow` `928px`):**
  1. **Summary Sheet (`.gazette-frame`):**
     - Top: `"Prepare Paper Complete"` + Job title + Session title (`Prepare · Mix`).
     - Big Score (`Rozha One` `display-xl`): `14 / 20` (`70.0%`) + Pace comparison (`Avg 38s / MCQ vs 54s exam pace`).
     - **Mastery Loop Delta Cards (2 prominent paper wells):**
       - `sabz` well: **`+3 Newly Mastered`** *(cleared 2x in a row)*.
       - `sindoor` well: **`+6 In Wrong Recovery Pool`** *(scheduled for spaced review tomorrow)*.
     - **Per-Subject Mini Ledger:** `subject_name`, `correct / total`, `.ink-bar`.
     - **3 Action Buttons:**
       - Primary (`btn-turmeric`, if `wrong > 0`): **`"Drill Wrong Pool Now"`** (`/jobs/[slug]/prepare?pool=wrong&count=20`).
       - Secondary (`btn-lapis`): **`"New Prepare Paper"`** (`/jobs/[slug]/prepare`).
       - Ghost: **`"Back to Job Hub"`** (`/jobs/[slug]/home`).
  2. **Checked Paper Review Below (Paper Index Filter Tabs):**
     - Tabs: `Wrong ({wrong})` *(default active if `wrong > 0`, else `All`)* · `Skipped ({skipped})` · `Correct ({correct})` · `All ({total})`.
     - Renders each question on a `.sheet-ruled` card with non-animated inline `ExaminerStamp`, marked `OmrOptionRow`s, open `MarginNote`, Bookmark toggle, and Report trigger.

---

### Page 4.11 — Mock Test Lobby (`/jobs/[slug]/mock`)
- **Purpose:** Serious exam-hall anteroom where the candidate chooses Full Official Mock vs Mini Mock, reads strict invigilator rules, or reviews past mock attempts.
- **Data:** `exams` row + active unsubmitted mock check (`quiz_sessions` where `mode in ('mock_full','mock_mini') and status = 'active'`) + past `quiz_attempts` (`mode in ('mock_full','mock_mini')`).
- **Layout (`max-w-app`):**
  1. **Active Mock Resume Banner (if an unsubmitted, unexpired mock exists):**
     - Prominent `turmeric` border alert: `"Mock in progress — clock is still running ({remaining} left)."` -> **`"Re-enter Exam Hall ->"`** (`/mock/[session_id]`).
  2. **Mock Selection Cards (3 cards on desktop, stacked on mobile):**
     - **Card 1 (Featured `gazette-frame`): Official Full Mock (`100 MCQs · 90 Min`)**
       - Exact syllabus allocation (`10 subjects weighted`), negative marking (`-0.25 per wrong`, `0 for skipped`), freshness guarantee (`prioritizes MCQs never seen in a mock`).
       - Free-tier indicator if unpaid (`1 Free Full Mock included` or `"Upgrade to Job Pass for unlimited Full Mocks"` if `free_mock_limit` reached).
       - Primary CTA (`btn-turmeric`): **`"Start Official Full Mock ->"`** (opens Invigilator Rules Confirmation modal before starting clock!).
     - **Card 2 (`sheet-card`): Mini Mock — Half Paper (`50 MCQs · 45 Min`)**
       - Same syllabus proportions & negative marking, scaled to 45 minutes.
     - **Card 3 (`sheet-card`): Quick Sprint Mock (`25 MCQs · 22.5 Min`)**
       - Ideal for weeknight speed checks under real marking pressure.
  3. **Invigilator Rules Confirmation Modal (before `create_mock_session` fires):**
     - Bullet list of real exam rules:
       1. Clock runs continuously on the server (`expires_at`) and **cannot be paused**.
       2. **Zero answers or hints** are transmitted until you press Submit (or time expires).
       3. Wrong answers deduct `{negative_marking_penalty}` marks; **unanswered questions deduct `0.00`** (use `"Clear Answer"` strategically!).
       4. Answers autosave every few seconds; if 4G drops or tab closes, reload resumes right where you left off.
     - Confirm button (`btn-turmeric`): `"I Understand — Start Clock"` -> calls `create_mock_session(exam_id, kind)` -> `/mock/[session_id]`.
  4. **Past Mock Attempts Ledger:**
     - Ruled table of previous mocks (`Full Mock Nº 3`, date, `final_score / max_score`, `percentage`, delta badge `▲ +6.5%`, `correct / wrong / skipped`, duration, **`[Forensic Review ->]`** linking to `/mock/[session_id]/result`).

---

### Page 4.12 — Mock Test Runner: *"The Exam Hall"* (`/mock/[id]`)
- **Purpose:** Authentic, zero-distraction competitive exam simulation. **Zero correctness colors, zero stamps, zero explanations in UI or network payload.**
- **Data:**
  - `get_session_state(session_id)` on mount/reconnect.
  - Local state + `IndexedDB`/`sessionStorage` mirror + debounced `save_mock_draft(session_id, dirtyItems, current_seq_no)` every `4s` on changes and immediately on page visibility hide.
  - `submit_mock_session(session_id, finalItems)` on manual submit or `00:00` countdown.
- **Desktop Layout (`70% / 30%` 2-Column Split inside `max-w-app`, `UI_UX_DESIGN_LANGUAGE.md` §9.5) & Mobile Layout:**
  - **Left Column (`70%` desktop, `100%` mobile) — The Exam Sheet (`.sheet-ruled`):**
    - Margin number `Q42`, Subject tag (`Current Affairs`), Marks rule tag (`+1.00 / -0.25`).
    - Question stem (`Literata` `text-stem`) + optional Urdu stem if present on item.
    - `OmrOptionRow` list (`idle` or `selected` in `lapis` ONLY — tapping an already-selected option or clicking `"Clear Answer"` deselects it back to `null`!).
    - **Sheet Action Bar (below options, thumb-reachable):**
      - Left: `[⚑ Mark for Review]` toggle (adds `turmeric` ring/dot in palette) + `[Clear Answer]` button (enabled when an option is selected).
      - Right: `[← Prev]` and `[Next →]` (`btn-lapis`).
  - **Right Column (`30%` desktop sticky panel; Mobile: slide-up Bottom Drawer with paper-tab handle):**
    - Top: **`InvigilatorClock`** (`num-xl` wide `Martian Mono` synced to server `expires_at`; amber `<10:00`, sindoor pulse `<02:00`; `aria-live` announces only at `10m`, `5m`, and `1m` remaining) + subtle `"Saved"` / `"Saving..."` sync indicator.
    - Live Counter Strip (`Martian Mono`): `Answered 63` · `Marked 5` · `Unanswered 37`.
    - **10 × 10 OMR Question Palette Grid (`OmrPaletteGrid`, `36px` circular bubbles `1–100`):**
      - *Unvisited / Unanswered:* hollow `border-rule-strong` ring.
      - *Answered:* solid `bg-lapis text-on-lapis`.
      - *Marked (unanswered):* `border-2 border-turmeric text-turmeric-ink`.
      - *Answered + Marked:* solid `bg-lapis text-on-lapis` with a `turmeric` corner dot.
      - *Current question:* `2px` `ink` outer focus ring.
    - Bottom of Panel: **`"Submit Paper"`** button (`btn-turmeric`).
- **Submit Confirmation & Auto-Submit Choreography:**
  - Clicking `"Submit Paper"` opens confirmation sheet:
    `"Submit Full Mock Nº 4?"` showing `Answered: 63`, `Unanswered: 37 (0 penalty)`, `Marked for Review: 5` (clickable chips to jump back to marked items!) -> `[Return to Paper]` · `[Submit Final Paper]`.
  - On submit (or `expires_at` reached): shows `600ms` minimum `"Checking your OMR sheet..."` pen-rule transition (`UI_UX_DESIGN_LANGUAGE.md` §8.3), calls `submit_mock_session`, and replaces URL with `/mock/[id]/result`.

---

### Page 4.13 — Mock Result & Forensic Review: *"The Gazette Result Card & Checked Paper"* (`/mock/[id]/result`)
- **Purpose:** High-trust official score card + deep mistake analysis (`UI_UX_DESIGN_LANGUAGE.md` §6.10 & §9.6).
- **Data:** `get_session_review(session_id, filter)` (enforces anti-cheat `42501` if unsubmitted!).
- **Layout (`max-w-app`):**
  1. **Zone 1 — Double-Ruled Gazette Result Card (`.gazette-frame`, `max-w-narrow` centered):**
     - Header: `"OFFICIAL MOCK RESULT CARD"` · Job Title · Candidate Name & Roll No (`PPSC-IO-00001`) · Attempt Title (`Full Mock Nº 4`) · Date.
     - **Hero Score Block:**
       - Final Score in `Rozha One` `display-xl`: **`58.75`** `/ 100.00` (`58.8%`).
       - Delta badge vs previous mock (`▲ +6.5%` in `sabz` or `▼ -2.0%` in `sindoor`) + Passing/Target badge (`Target: 85% · Passing: 40%`).
     - **Marking Breakdown Strip (`Martian Mono`):**
       - `✓ 65 Correct (+65.00)` · `✗ 25 Wrong (-6.25 negative)` · `⏭ 10 Skipped (0.00)` · `Time: 84m 10s / 90m`.
     - **Negative-Marking & Answer-Change Forensic Insight (`insights.wrong_after_changing_answer`):**
       - Callout margin note: `"You lost 6.25 marks to negative marking, and 4 wrong answers were changed from an earlier pick."`
     - **Subject-Wise Marks Ledger (`by_subject`):**
       - Ruled table: `Subject`, `Correct`, `Wrong`, `Skipped`, `Net Marks`, `.ink-bar`.
     - **Primary Recovery CTA (`btn-turmeric`):**
       - **`"Practice My Wrong Pool ({wrong} items) ->"`** (`/jobs/[slug]/prepare?pool=wrong&count=25`).
  2. **Zone 2 — The Checked Paper (Paper Index Filter Tabs):**
     - Folder-style index tabs flush with top edge of paper (`turmeric` top border on active tab):
       **`✗ Wrong (25)` *(Default Tab!)* · `⏭ Skipped (10)` · `✓ Correct (65)` · `⚑ Marked (5)` · `All (100)`**.
     - Each question renders on `.sheet-ruled`:
       - Inline non-animated `ExaminerStamp` + marks delta (`+1.00`, `-0.25`, or `0.00 Skipped`) + time spent (`42s`) + `"Changed answer"` badge if `answer_changes > 0`.
       - `OmrOptionRow`s showing user's choice (`Your answer`) + true key (`Correct`) + full open `MarginNote` (`Why` + `Extra Info` + `Bookmark` + `Note` + `Report`).

---

### Page 4.14 — Per-Job Progress Dashboard: *"The Ledger"* (`/jobs/[slug]/progress`)
- **Purpose:** Transparent, `<50ms` readiness & syllabus mastery ledger strictly scoped to `[slug]` (`UI_UX_DESIGN_LANGUAGE.md` §9.7).
- **Data:** `get_job_progress(exam_id)` (single RPC returns every metric below from indexed rollups!).
- **Layout (`max-w-app`, top-to-bottom):**
  1. **Zone 1 — Wax Seal & Plain-English Narrative Header (`sheet-card`):**
     - Left: `ReadinessSeal` (`128px`) + Band (`Almost ready · 68.4`) + Target (`85%`).
     - Center: Human sentence summary generated from stats:
       *"You have covered **34.4%** of the **PPSC Intelligence Officer** bank, mastered **230** MCQs, and have **14** mistakes due for review today."*
     - **Formula Transparency Disclosure / Popover:**
       - Shows exact live formula: `0.45 × Weighted Mastery (61.2%) + 0.35 × Last-3 Mock Avg (64.0%) + 0.20 × Recent-200 Accuracy (74.5%) = 64.8` (or `0.65 / 0.35` formula with `"Take 1 Full Mock to unlock mock weighting"` prompt if `has_full_mock === false`).
     - Right: **Exam Countdown & Pace Box** (`41 days left` · `1,412 unseen` -> **`~35 unseen MCQs/day`** to finish bank before test date; inline edit button for `test_date` & `target_score`).
  2. **Zone 2 — 4-Tone Syllabus Coverage Strip & Accuracy Cards:**
     - Stacked horizontal ink bar (`Mastered` `sabz` · `Correct Once` `firoza` · `Wrong Pool` `sindoor` · `Unseen` `sunk`) with exact counts & percentages in `Martian Mono`.
     - Quick-launch chips under counts:
       - `Wrong Pool (47)` -> `[Fix in Prepare ->]` or `[Browse in Bank ->]`
       - `Due Today (14)` -> `[Clear Due ->]`
       - `Bookmarked (12)` -> `[View Bookmarked ->]`
     - Accuracy Card: `Overall: 71.2%` · `Last 7 Days: 76.8%` · `Last 200 Answers: 74.5%`.
  3. **Zone 3 — Syllabus Subject Ledger (`UI_UX_DESIGN_LANGUAGE.md` §6.7):**
     - Ruled table sorted **weakest mastery first, weighted by syllabus weight**:
       - Columns: `Subject` · `Exam Weight (15%)` · `Coverage (seen/total)` · `Accuracy %` · `Mastery %` (+ `.ink-bar` soak animation) · `Wrong` · **`[Practice ->]`** button (`/jobs/[slug]/prepare?subject=[id]`).
     - Weakest high-weight subject row carries a `3px` left `turmeric` tick.
  4. **Zone 4 — Hand-Ruled Mock Score Trend Chart (SVG, zero heavy chart library!):**
     - Lightweight custom `<MockTrendChart />` SVG (`<3 KB`):
       - Thin `ink` polyline connecting `mock_trend` percentages chronologically; solid `lapis` dots for `mock_full`, hollow rings for `mock_mini`.
       - Dashed horizontal `turmeric` target line (`Target 85%`) and subtle `rule-strong` passing line (`Pass 40%`), right-labelled in `Martian Mono`.
       - Clicking any point navigates to `/mock/[session_id]/result`.
  5. **Zone 5 — 12-Week Kashi Tile Activity Heatmap (`84 days`, PKT calendar):**
     - `12 × 7` grid of rounded-xs tiles (`heat-0` `--paper-sunk` -> `heat-1..4` `firoza` intensities, with a tiny center `turmeric` dot on days hitting `daily_goal_mcqs`).
     - Footer stats: `Job Streak: 6 days` · `Total Study Time: 14h 25m` · `Prepare Sessions: 19` · `Full Mocks: 4`.

---

### Page 4.15 — Secondary Question Bank Browse & Search (`/jobs/[slug]/bank`)
- **Purpose:** Reference lookup for bookmarked items, personal notes, and already-practiced MCQs—deliberately secondary to Prepare Mode so candidates learn by retrieval first.
- **Data:** `search_job_bank_paginated(exam_id, subject_id, state_filter, query, 20, offset)`.
- **Anti-Cheat & Retrieval Rules (already enforced in `0008` RPC!):**
  - **Locked During Active Mock:** If the user has an unsubmitted active Mock in this job, RPC returns `bank_locked_during_active_mock` -> UI shows calm Exam Hall lock notice with button `"Return to Active Mock ->"`.
  - **Unseen Protection:** For `state === 'unseen'` items, the RPC intentionally returns `correct_option: null` and `explanation_why_md: null`! The card lets the user either **"Try this MCQ inline"** or **"Start a Prepare drill on this subject"** rather than passively reading answers before attempting.
- **Layout (`max-w-app`):**
  - Filter Bar: Search box (full-text + trigram) · Subject dropdown · State pills (`All` · `Wrong Pool` · `Bookmarked` · `Mastered` · `Unseen`).
  - Paginated list (`20` per page) of compact sheet cards showing stem, options, mastery state badge (`Mastered`, `Wrong`, `Correct 1x`, `Unseen`), Bookmark toggle, and expandable `MarginNote` + personal note editor (for seen items).

---

### Page 4.16 — Cross-Job Session History (`/history`) & Candidate Profile (`/profile`)

#### A. `/history` (All Sessions Across Enrolled Jobs)
- **Data:** Direct RLS `SELECT` on `quiz_sessions` left-joined with `quiz_attempts` and `exams` (`order by started_at desc`, paginated 25/page).
- **UI (`max-w-app`):**
  - Filter pills: Job (`All Jobs` + enrolled jobs) · Mode (`All` · `Prepare` · `Full Mock` · `Mini Mock`) · Status (`Active` · `Completed`).
  - Ruled ledger rows:
    - Date/time (PKT) · Job badge (`PPSC IO`) · Title (`Full Mock Nº 4` / `Prepare · Mistake Recovery`) · Score/Progress (`58.8%` or `12/30 active`) · Duration · Action:
      - If `status === 'active'`: **`[Resume ->]`** (`/prepare/session/[id]` or `/mock/[id]`).
      - If completed Prepare: **`[Summary & Review ->]`** (`/prepare/session/[id]/summary`).
      - If completed/expired Mock: **`[Result & Review ->]`** (`/mock/[id]/result`).

#### B. `/profile` (Account, Preferences, Per-Job Reset & Legal Data Tools)
- **Data:** `profiles` (own row `SELECT` + safe-column `UPDATE`), `entitlements` (own passes), `export_my_data()`, `reset_my_job_progress(exam_id, confirm_slug)`, `request_account_deletion()`.
- **UI (`max-w-narrow` `928px`, 4 clean paper sections):**
  1. **Candidate Identity Card:** `full_name`, `username` (`^[a-z0-9_]+$`), `email` (read-only), `phone`, `city`, global `streak_days` & `longest_streak_days`. Save button updates `profiles`.
  2. **Study & Appearance Preferences:**
     - Theme preference: `System` · `Kaghaz (Light Paper)` · `Lalten (Dark Lantern)` (syncs both `localStorage` + `profiles.preferred_theme`).
     - Default Urdu stem visibility (`show_urdu_default` boolean, for jobs where `has_urdu = true`).
     - Password update trigger (`supabase.auth.updateUser({ password })`).
  3. **Active Passes & Plan Status (`entitlements`):**
     - Shows `Free Plan` limits (`30 Prepare MCQs/day · 1 Full Mock`) or active `Job Pass` / `All-Access` validity dates (`valid_until` in PKT).
  4. **Data, Per-Job Reset & Account Privacy Zone (`border-sindoor-border`):**
     - **Reset One Job's Progress:** Select an enrolled job -> modal requires typing exact job slug (e.g. `ppsc-intelligence-officer-bs16`) -> calls `reset_my_job_progress(exam_id, slug)` (wipes only that job's sessions/progress; other jobs untouched!).
     - **Download My Data (JSON):** Calls `export_my_data()` (rate-limited 3/hr) -> downloads `tayyari-data-export.json`.
     - **Request Account Deletion:** Confirmation dialog -> calls `request_account_deletion()`, displays recorded timestamp & support contact note.

---

## 5. Superadmin & Staff Pages — Screen-by-Screen UI/UX Plan (10 Routes)

> **Design Character (`UI_UX_DESIGN_LANGUAGE.md` §9.8):** *"Control Room"* — same Kashi & Kaghaz color tokens in dense `14px` (`text-admin`) typography, `Martian Mono` condensed (`mono-condensed`, `wdth 87`) for every number, sticky ruled ledger headers, `max-w-admin` (`1440px`), zero decorative `.bg-kashi` pattern, and persistent top `sindoor` security ribbon `"STAFF VIEW · ACCESS IS LOGGED"`.  
> **Security Rule (`SUPABASE_ISOLATION_SUPERADMIN_SPEC.md` §1 & §6):** Non-staff hitting `/admin/*` receive HTTP `404` at `src/proxy.ts`. Every `superadmin` and `support` action requires live TOTP MFA (`aal2`) and writes an immutable row to `private.admin_audit_log`. **Zero user-impersonation tokens**—User-360 renders the exact candidate dashboard read-only via `admin_get_user_job_progress`.

---

### Page 5.1 — Staff TOTP MFA Setup & Step-Up Gate (`/admin/mfa`)
- **Why This Screen Must Exist First:** In `0006_rls_and_grants.sql`, `private.is_superadmin()` and `private.is_support_or_superadmin()` require `auth.jwt() ->> 'aal' = 'aal2'`. Freshly seeded or newly logged-in staff sessions start at `aal1`. Without this screen, every `admin_*` RPC returns `42501 forbidden: superadmin with MFA (aal2) required`.
- **Data & Auth Calls:**
  - Server calls `admin_whoami()` (permitted at `aal1` for any staff role).
  - Client checks `supabase.auth.mfa.listFactors()`.
- **Two Modes on One Clean Card (`max-w-md` centered inside Control Room shell):**
  1. **Mode A — First-Time TOTP Enrollment (`totp.length === 0`):**
     - Calls `supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Tayyari Control Room' })`.
     - Displays crisp SVG QR code + copyable manual Base32 secret (`Martian Mono`) for Google Authenticator / Authy / 1Password.
     - 6-digit numeric input (`inputMode="numeric"`, `autoComplete="one-time-code"`).
     - Submit calls `mfa.challengeAndVerify({ factorId, code })` -> refreshes session cookie (`aal2`) -> redirects to `/admin`.
  2. **Mode B — Returning Session Step-Up (`verified TOTP factor exists`, current `aal === 'aal1'`):**
     - Shows `"MFA Verification Required · Superadmin Session"` + 6-digit code input -> `mfa.challengeAndVerify` -> redirects to intended `/admin/*` route.

---

### Page 5.2 — Platform Overview Dashboard (`/admin`)
- **Audience:** `superadmin` (`aal2`). *(Moderators auto-redirect to `/admin/mcqs`; Support auto-redirects to `/admin/users`.)*
- **Data:** `admin_get_platform_overview()` (audited automatically as `'view_platform_overview'`).
- **Layout (`max-w-admin`, 3 dense zones):**
  1. **Zone 1 — Live Operations KPI Grid (2 rows × 6 compact paper metric tiles, `mono-condensed`):**
     - **Live Online (5m):** `online_last_5m` *(with subtle sabz live dot)*
     - **Active Candidates:** `total_candidates`
     - **Signups:** `signups_today` / `7d: {signups_7d}` / `30d: {signups_30d}`
     - **Engagement (PKT):** `DAU {dau_today}` · `WAU {wau_7d}` · `MAU {mau_30d}`
     - **Today's Volume:** `{answers_today} answers` · `{mocks_today} mocks`
     - **Commercial & Queue:** `{active_paid_users} paid passes` · `PKR {revenue_total_pkr}` · **`{open_mcq_reports} open reports`** *(sindoor badge if `> 0`, links to `/admin/mcqs/reports`)*.
  2. **Zone 2 — Per-Job Health Ledger (`jobs` array from RPC):**
     - Sticky-header ruled table across all jobs (published + draft):
       - Columns: `Job Title` (`Published` / `Draft` pill) · `Verified MCQs` · `Active Enrolled` · `7d Active Users` · `Cohort Avg Readiness` (`.ink-bar`) · `Mocks Taken` · `Open Reports` · **Quick Actions:** `[Analytics -> /admin/jobs/[slug]]` · `[MCQs -> /admin/mcqs?exam=[id]]` · `[Users -> /admin/users?exam=[id]]`.
  3. **Zone 3 — Fast Operational Shortcuts Bar:**
     - `[+ Create New Job Track]` · `[+ Author MCQ]` · `[Review Flagged Answer Keys]` · `[Inspect Audit Trail]`.

---

### Page 5.3 — Users Directory & Cohort Filter (`/admin/users`)
- **Audience:** `superadmin` (unmasked email/phone + CSV export) and `support` (masked `a***@domain.com` / `03****567`, read-only). Both require `aal2`.
- **Data:** `admin_list_users(p_query, p_exam_id, p_status, p_paid_only, p_readiness_min, p_readiness_max, p_sort_by, 25, offset)`.
- **Layout (`max-w-admin`):**
  1. **Filter & Search Control Strip (`sheet-card`, URL-synced searchParams inside `<Suspense>`):**
     - Search input (`300ms` debounce): searches `username`, `full_name`, `email`, `phone`, `city` (backed by GIN trigram indexes!).
     - Dropdowns / toggles:
       - **Job Filter:** `All Jobs` or specific job (`PPSC IO`, `PSCA PCO`).
       - **Readiness Band:** `All` · `0–39 (Getting started)` · `40–64 (Building)` · `65–79 (Almost ready)` · `80–100 (Exam ready)`.
       - **Account Status:** `All` · `Active` · `Suspended` · `Deleted`.
       - **Plan Toggle:** `[ ] Paid Passes Only`.
       - **Sort By:** `Last Active` · `Top Readiness` · `Total Answers` · `Newest Signup`.
     - Right side (`superadmin` only): `[Export Cohort CSV]` (audited export stamped with exporting admin username + ISO timestamp header).
  2. **Dense Users Ledger (`25 rows/page`):**
     - Columns:
       - `Candidate` (`full_name`, `@username`, `city`, role badge if staff)
       - `Contact` (`email` + `phone` — automatically masked by SQL for `support`)
       - `Enrolled Jobs` (compact chips showing each job's `short_title` + `readiness_score%` + `last_mock_pct`)
       - `Top Readiness` (`Martian Mono` + mini `.ink-bar`)
       - `Total Answers` & `Streak`
       - `Plan` (`PASS` `lapis` chip vs `FREE`) & `Status` (`ACTIVE` `sabz` / `SUSPENDED` `sindoor`)
       - `Last Active` (PKT date)
       - Action: **`[Open User 360 ->]`** (`/admin/users/[user_id]`).

---

### Page 5.4 — User-360 Case File & Session Forensic Inspector (`/admin/users/[id]`)
- **Audience:** `superadmin` (full governance actions) & `support` (read-only view).
- **Purpose:** Flagship admin requirement (`SUPABASE_ISOLATION_SUPERADMIN_SPEC.md` §0 & §6.2): inspect **any candidate's exact per-job progress dashboard** plus question-by-question session timelines, weak items, mock answer-changing habits, passes, reports, and audit logs.
- **Data:**
  - `admin_get_user_360(user_id)` (header profile, enrollments list, entitlements, reports filed, recent audit trail).
  - `admin_get_user_job_progress(user_id, exam_id)` (returns **the exact same `private.build_job_progress` JSON the candidate sees** + `admin_diagnostics: { weakest_mcqs, behavior }`!).
  - `admin_list_user_sessions(user_id, exam_id, mode, 25, offset)`.
  - `admin_get_session_detail(session_id)` (slide-over drawer for question-by-question drilldown).
- **Layout (`max-w-admin`):**
  1. **Zone 1 — "Case File" Folder Header (`UI_UX_DESIGN_LANGUAGE.md` §9.8):**
     - Styled with a top folder-ear tab showing `@username` + `UUID` copy button.
     - Rubber-stamp status badges: `ACTIVE` / `SUSPENDED` · Role badge (`CANDIDATE` / `MODERATOR` / `SUPERADMIN`) · `PASS ACTIVE` · `DELETION REQUESTED` (if `deletion_requested_at` non-null).
     - Metadata grid: `Full Name`, `Email`, `Phone`, `City`, `Timezone`, `Global Streak`, `Joined Date`, `Last Active Date`.
     - **Governance Action Toolbar (`superadmin` only — every button opens a Reason-Required Confirmation Modal!):**
       - `[Grant / Extend Pass]` -> `admin_grant_entitlement(user_id, plan, exam_id, valid_days, reason)`
       - `[Reset One Job's Progress]` -> `admin_reset_user_job_progress(user_id, exam_id, reason)`
       - `[Change Role]` -> `admin_set_user_role(user_id, new_role, reason)` *(DB blocks self-demotion & removing last superadmin)*
       - `[Suspend / Restore Account]` -> `admin_set_user_status(user_id, new_status, reason)` *(DB blocks self-suspension)*.
  2. **Zone 2 — Primary Case-File Index Tabs:**
     - **One Tab per Enrolled Job** (e.g. `[Job: PPSC IO · 62%]`, `[Job: PSCA PCO · 18%]`) + **`[Sessions & Forensics]`** + **`[Passes & Entitlements]`** + **`[MCQ Reports Filed]`** + **`[Audit Trail]`** (`superadmin` only).
  3. **Inside an Enrolled Job Tab (`"Read-Only View as Candidate"` + Admin Diagnostics):**
     - **Top Half — Exact Candidate Progress Reuse:** Passes `admin_get_user_job_progress` payload directly into the **exact same `<JobProgressDashboard readOnly />` components** used on `/jobs/[slug]/progress` (`ReadinessSeal`, formula breakdown, 4-tone coverage bar, Subject Ledger, `MockTrendChart`, 84-day Kashi Heatmap)! Zero duplicate UI code, 100% fidelity to what the user sees.
     - **Bottom Half — Admin-Only Diagnostic Panels (`admin_diagnostics`):**
       - **Behavior & Pacing Card:** `Avg Answer Time (s)` · `Guess-Tagged Count` · `Mock Changed -> Wrong` (`changed_to_wrong`) vs `Changed -> Correct` (`changed_to_correct`).
       - **Top 15 Most-Failed MCQs Table (`weakest_mcqs`):** `MCQ #`, `Subject`, `Question Stem`, `Current State`, `Attempts`, `Times Wrong`, `Last Answered` + `[Inspect MCQ ->]`.
  4. **Inside `[Sessions & Forensics]` Tab + Question-by-Question Slide-Over Drawer:**
     - Filter by `Job` and `Mode` (`Prepare` · `Full Mock` · `Mini Mock`).
     - Paginated table (`25/page`): `Started At`, `Job`, `Mode`, `Title`, `Status` (`active` / `completed` / `expired` / `abandoned`), `Attempted`, `Correct / Wrong / Skipped`, `Score %`, `Duration`, `Auto-Submitted?`, **`[Inspect Paper ->]`**.
     - **Question-by-Question Slide-Over (`admin_get_session_detail(session_id)`):**
       - Shows every `seq_no` (`1..N`): Question stem, exact `option_layout` order the user saw, `first_selected_option` -> final `selected_option` (`answer_changes` count), `correct_option`, `✓/✗`, `confidence` (`sure`/`guess`), `is_marked`, `time_spent_ms` (`18.4s`), and `answered_at` timestamp!

---

### Page 5.5 — Jobs Catalog & Configuration (`/admin/jobs`)
- **Audience:** `superadmin` (`aal2`).
- **Data:** `admin_get_platform_overview()` + `agencies` + `admin_upsert_exam(payload)`.
- **Layout (`max-w-admin`):**
  - Header with **`[+ New Job Track]`** button (opens `ExamConfigDrawer` form).
  - Full Jobs Table: `Order` · `Agency` · `Title & Short Title` · `Slug` · `Roll Prefix` · `Pattern (100Q · 90m · -0.25)` · `Free Limits (30/day · 1 mock)` · `Official Test Date` · `Total Verified MCQs` · `Status (Published / Draft)` · Actions: **`[Cohort & Syllabus -> /admin/jobs/[slug]]`** · **`[Edit Config]`**.
  - **Never Delete Rule:** Archiving/hiding a job toggles `is_published = false` via `admin_upsert_exam` so historical candidate enrollments remain intact.

---

### Page 5.6 — Per-Job Cohort Analytics & Syllabus Weights Editor (`/admin/jobs/[slug]`)
- **Audience:** `superadmin` (`aal2`).
- **Data:** `admin_get_job_analytics(exam_id)` + `admin_get_exam_config(slug)` (from `0011`) + `admin_upsert_exam` + `admin_upsert_subject`.
- **Layout (`max-w-admin`, 2 tabs: `[Cohort Analytics]` & `[Syllabus & Pattern Config]`):**
  1. **Tab 1 — Cohort Analytics (`admin_get_job_analytics`):**
     - **Activation Funnel Strip (5 stepped stages with conversion `%`):**
       `Enrolled` -> `1+ Answer` -> `Unlocked Readiness (20+ MCQs)` -> `1+ Full Mock` -> `3+ Full Mocks`.
     - **Readiness Distribution Histogram (5 ruled vertical/horizontal ink bars):**
       `0–19` · `20–39` · `40–59` · `60–79` · `80–100`.
     - **Cohort Subject Difficulty Table (`subjects_cohort`):**
       Sorted hardest (lowest `avg_accuracy`) first: `Subject`, `Verified MCQs`, `Cohort Avg Accuracy %`, `Cohort Avg Mastery %` — immediately reveals subjects where candidates struggle or more MCQs are needed.
     - **Internal Top 50 Candidates Leaderboard (`top_candidates`):**
       `Rank`, `@username / Name`, `City`, `Readiness Score`, `Mastered Count`, `Answers Total`, `Full Mocks`, `Best Mock %`, link to `/admin/users/[user_id]`.
  2. **Tab 2 — Syllabus Subjects & Exam Pattern Editor:**
     - **Exam Pattern Form (`admin_upsert_exam`):** Edit `title`, `short_title`, `bps_scale`, `department`, `mock_total_questions`, `mock_duration_minutes`, `marks_per_correct`, `negative_marking_penalty`, `passing_percentage`, `free_daily_mcq_limit`, `free_mock_limit`, `official_test_date`, `has_urdu`, `syllabus_summary_md`, `cutoff_guidance_md`, `is_published`.
     - **Syllabus Subjects Table (`admin_upsert_subject`):**
       - Inline or drawer editing of each subject: `display_order`, `name`, `slug`, `syllabus_weight_label` (`15%`), `weight_pct` (`15.00`), `mock_allocation` (`15`), `question_count` (read-only trigger-maintained), `is_active`.
       - Live sum footer validating `Σ weight_pct = 100%` and `Σ mock_allocation = mock_total_questions`!

---

### Page 5.7 — MCQ Bank, Authoring Editor & Revision History (`/admin/mcqs`)
- **Audience:** `moderator` and `superadmin` (`aal2`).
- **Sub-Navigation Tabs shared across `/admin/mcqs*`:**
  **`[Question Bank]`** (`/admin/mcqs`) · **`[Report Queue]`** (`/admin/mcqs/reports`) · **`[Item Psychometrics]`** (`/admin/mcqs/psychometrics`).
- **Data:** `staff_list_mcqs(...)` & `staff_get_mcq_detail(mcq_id)` (from `0011`) + `staff_upsert_mcq(payload)` + `admin_fix_mcq_key(...)`.
- **Layout (`max-w-admin`):**
  1. **Filter Bar:** `Job` selector (required, defaults to first job) · `Subject` filter · `Status` (`verified` · `needs_review` · `archived`) · `Missing Explanation` quick filter · Full-text search box · **`[+ New MCQ]`** button.
  2. **Dense MCQ Table (`30 rows/page`):**
     - `ID (#)` · `Subject` (`#seq`) · `Question Stem` (truncated 2 lines) · `Key (A–E)` · `Why/Extra?` (`✓` or `⚠ Missing` badge) · `Sample?` · `Status` · `[Edit / History]`.
  3. **MCQ Authoring & Revision Slide-Over Drawer (`McqEditorDrawer`):**
     - **Split or Live-Preview Form:**
       - `Subject`, `Question Stem`, optional `Question Urdu` (`Gulzar` RTL input), `Options A, B, C, D, E`, `Correct Option (A–E)`.
       - Structured Markdown fields matching `PRODUCT_RESEARCH_UX_SPEC.md` §6.3.2 template: `Explanation — Why` (`explanation_why_md`), `Explanation — Extra Info` (`explanation_extra_md`), `Source Label` (`PPSC Past Paper 2023`), `Public SEO Sample` toggle, `Status` (`verified` / `needs_review` / `archived` — **never hard-delete!**).
       - **Live Candidate Preview Toggle:** Renders the exact `.sheet-ruled` + `OmrOptionRow` + `ExaminerStamp` + `MarginNote` right inside the drawer so staff preview typography before saving!
     - **Critical Key-Change Safety Guard:**
       - When editing an *existing* MCQ and changing `correct_option` (e.g. `B -> C`):
         - For **`superadmin`**: highlights a prominent `turmeric` notice `"Changing the official answer key will retroactively re-grade all past candidate sessions, recalculate readiness, and notify affected candidates"` -> requires a `Reason` string and routes the save through **`admin_fix_mcq_key`** instead of `staff_upsert_mcq`!
         - For **`moderator`**: disables direct key change on attempted items and provides `"Flag for Superadmin Key Re-grade"` (`needs_review` + report note) since `admin_fix_mcq_key` is Superadmin-only.
     - **Revision History Tab inside Drawer (`mcq_revisions`):**
       - Chronological diff timeline: `change_type` (`create`, `edit`, `key_fix`, `archive`), editor `@username`, timestamp, `reason`, `regraded_users` badge, and before/after field diff.

---

### Page 5.8 — Crowdsourced & Auto-Flagged Report Queue (`/admin/mcqs/reports`)
- **Audience:** `moderator` and `superadmin` (`aal2`).
- **Data:** `staff_list_reports(p_status, p_exam_id, 30, offset)`, `staff_resolve_report(report_id, status, resolution_note)`, `staff_upsert_mcq`, `admin_fix_mcq_key`.
- **Layout (`max-w-admin`, Master-Detail Triage View):**
  - **Top Filter Pills:** `Open ({count})` *(default — sorted `is_auto_flagged DESC, created_at ASC` so psychometric wrong-key alerts sit at the very top!)* · `Resolved` · `Dismissed` · Job filter dropdown.
  - **Left List (`40%` desktop) — Report Tickets:**
    - Ticket badges: `AUTO-FLAGGED PSYCHOMETRIC` (`sindoor` solid chip) vs user reason (`wrong_answer`, `no_explanation`, `typo`, `unclear`, `duplicate`, `other`), reporter `@username`, job/subject, age (`4h ago`).
  - **Right Workspace (`60%` desktop) — One-Screen Fix & Resolve Panel:**
    - Displays reporter's `details` + full MCQ stem, options A–E, current keyed option, and current `Why` / `Extra Info`.
    - **3 Fast Resolution Flows:**
      1. **`[Fix Typo / Add Explanation & Resolve]`** -> saves via `staff_upsert_mcq` + calls `staff_resolve_report(id, 'resolved', note)` (automatically sends `'Thank you! Your MCQ report was resolved'` notification to reporter!).
      2. **`[Correct Answer Key & Re-grade All Users]`** (`superadmin` only) -> calls `admin_fix_mcq_key(mcq_id, new_opt, reason, new_why, new_extra)` -> displays toast `"Key updated. Re-graded {regraded_attempts} attempts across {regraded_users} users & resolved open tickets."`
      3. **`[Dismiss Ticket]`** -> calls `staff_resolve_report(id, 'dismissed', note)`.

---

### Page 5.9 — Item Psychometrics & Suspect-Key Inspector (`/admin/mcqs/psychometrics`)
- **Audience:** `moderator` and `superadmin` (`aal2`).
- **Data:** `admin_list_item_psychometrics(p_exam_id, p_suspect_only, 50, offset)` (backed by `private.mv_item_psychometrics`, refreshed every 15m by `pg_cron`).
- **Layout (`max-w-admin`):**
  - **Filter Bar:** `Job` selector · Toggle **`[✓] Suspect Wrong Keys Only`** (`attempts >= 20 AND p_value < 0.20 AND max_wrong_distractor > 50%`).
  - **Psychometric Ledger (`50 rows/page`):**
    - `MCQ #` · `Subject` · `Question Stem` · `Keyed` · `Attempts` · **`Difficulty (p-value)`** (`<0.20` highlighted in `sindoor`, `>0.90` subtle muted) · **Distractor Share Distribution (`A% · B% · C% · D%` mini 4-segment bar with keyed option outlined in `sabz` and >50% wrong distractor highlighted in `sindoor`!)** · `Avg Time (s)` · `Suspect Flag` · `[Inspect / Fix Key ->]`.

---

### Page 5.10 — Immutable Security Audit Log (`/admin/audit`)
- **Audience:** `superadmin` (`aal2`) ONLY.
- **Data:** `admin_list_audit_logs(p_actor_id, p_target_user_id, p_action, 50, offset)`.
- **Layout (`max-w-admin`):**
  - **Filter Strip:** Action dropdown (`All Actions`, `view_user_360`, `view_user_job_progress`, `view_user_session_detail`, `fix_mcq_key`, `change_user_role`, `change_user_status`, `grant_entitlement`, `reset_user_job_progress`, `upsert_exam`, `upsert_subject`, `staff_edit_mcq`) · Actor filter · Target User UUID filter.
  - **Read-Only Chronological Ledger (`50 rows/page`):**
    - `Timestamp (PKT + UTC tooltip)` · `Actor (@username + role)` · `Action` · `Target User` (links to `/admin/users/[id]`) · `Exam / MCQ ID` · `Typed Reason` · expandable JSON `details` diff (`old_option -> new_option`, `regraded_users`, etc.).

---

## 6. Database <-> UI Gap Audit (`0011_ui_support_rpcs.sql`)

Cross-checking every planned screen above against `db/migrations/0001`–`0010` verified that **all candidate screens are 100% covered by existing RPCs and RLS grants**, while **3 small staff read helpers** are needed because `public.mcqs` and `public.mcq_revisions` have `REVOKE ALL` and `public.exams`/`subjects` RLS filters `is_published = true`:

| Helper RPC to Add in `0011_ui_support_rpcs.sql` | Guard | Purpose |
|---|---|---|
| `public.staff_list_exams_and_subjects()` | `private.is_content_staff()` | Returns all `agencies`, `exams` (including `is_published = false` drafts), and `subjects` (including `is_active = false`) for `/admin/jobs/[slug]` and `/admin/mcqs` dropdowns. |
| `public.staff_list_mcqs(p_exam_id int, p_subject_id int, p_status mcq_status, p_missing_why bool, p_query text, p_limit int, p_offset int)` | `private.is_content_staff()` | Paginated staff MCQ browser across `verified`, `needs_review`, and `archived` items with answer keys & explanation completeness flags. |
| `public.staff_get_mcq_detail(p_mcq_id bigint)` | `private.is_content_staff()` | Returns full editable `mcqs` row + ordered `mcq_revisions` array (with editor `@username`) for `McqEditorDrawer`. |

*(Optional nice-to-have in `0011`: `p_role public.app_role default null` parameter on `admin_list_users` to filter staff members in 1 click, plus `staff_upsert_guide` / `admin_upsert_announcement` when we reach M5 SEO authoring.)*

---

## 7. Modular Component Inventory (`src/components/`)

Following `AGENTS.md` Rule 2 (**No Monolithic Files** — route `page.tsx` files stay thin server composers `< 60` lines; interactive islands and domain UI live in focused files):

### 7.1 Existing Reusable Primitives (Keep & Reuse)
- `src/components/ui/Button.tsx` (`lapis`, `turmeric`, `outline`, `ghost`)
- `src/components/ui/BrandLogo.tsx` (Khatam star + `Tayyari` wordmark + optional badge)
- `src/components/ui/ThemeToggle.tsx` (`Kaghaz` <-> `Lalten` sync without flash)
- `src/components/ui/OmrOptionRow.tsx` (`idle`, `selected`, `correct`, `wrong`, `muted`)
- `src/components/ui/ExaminerStamp.tsx` (`correct`, `wrong`, `animated` toggle)
- `src/components/ui/MarginNote.tsx` (`why`, `extraInfo`, `sourceLabel`)
- `src/components/ui/AdmitJobCard.tsx` (agency accent top bar + perforated ticket stub)
- `src/components/auth/LoginCard.tsx` & `SignOutButton.tsx`
- `src/components/layout/GazetteHeader.tsx`, `GazetteFooter.tsx`, `AppNavShell.tsx`, `AuthNavShell.tsx`, `NavLinks.tsx`

### 7.2 New Modular Components to Build (Grouped by Domain)
- **`src/components/ui/` (Signature Stationery Primitives):**
  - `ReadinessSeal.tsx` — Scalloped SVG wax seal (`sm | md | lg`), animated ring draw, locked `<20 answers` state, `Exam ready` khatam star, formula breakdown popover.
  - `InvigilatorClock.tsx` — Wide `Martian Mono` ticket-stub timer (`stopwatch | countdown`), pause indicator (`⏸`), `<10m` turmeric state, `<2m` sindoor pulse, polite screen-reader milestones.
  - `PaperIndexTabs.tsx` — Top-edge folder index tabs (`turmeric` top edge on active tab) reused on Mock Review, Prepare Summary, User-360, and `/admin/mcqs*`.
  - `InkProgressBar.tsx` — `4px` `.ink-bar` + multi-segment 4-tone coverage bar (`mastered`, `correct1`, `wrong`, `unseen`).
  - `KashiHeatmap.tsx` — `12 × 7` 84-day activity tile grid with hover/tap day tooltip (`answers`, `accuracy`, `study minutes`).
  - `JaaliEmptyState.tsx` — Single-line `firoza` geometric arch SVG illustration + calm heading + 1 clear action button.
  - `ConfirmDialog.tsx` — Accessible `<dialog>` paper modal (supports standard confirm + typed-slug / typed-reason admin confirmation).
- **`src/components/layout/` (Navigation & Chrome):**
  - `JobScopedShell.tsx` & `JobSwitcherDropdown.tsx` — Agency top rule, job switcher, desktop sidebar with mini admit-stub, 4-tab mobile bottom bar.
  - `FocusSessionBar.tsx` — Distraction-free top bar + `2px` turmeric progress thread + exit confirmation guard.
  - `NotificationPopover.tsx` — Bell icon with unread dot + `user_notifications` dropdown.
  - `AdminControlShell.tsx` — `STAFF VIEW · ACCESS IS LOGGED` sindoor bar, `admin_whoami()` role-filtered nav, MFA status badge.
- **`src/components/jobs/`:**
  - `EnrolledAdmitCard.tsx` — Admit card variant with `roll_number`, `ReadinessSeal` stub, countdown, and archive/edit menu.
  - `JobOnboardingPicker.tsx` — Searchable job selector + test-date/target-score enrollment sheet.
  - `JobHubDoors.tsx` & `JobTodayShortcuts.tsx` — Asymmetric Prepare/Mock doors + smart examiner shortcuts.
- **`src/components/prepare/`:**
  - `PrepareExamSlip.tsx` — Dotted-leader setup form (`PoolRadioList`, `CountStubChips`, `PaceSelector`, `SubjectFilterAccordion`).
  - `PrepareRunner.tsx` — State coordinator for instant answer check, pause-on-reveal timer, keyboard shortcuts, and offline retry queue.
  - `McqReportDrawer.tsx` & `McqPersonalNote.tsx` — Inline report & note tools reused across Prepare, Mock Review, and Question Bank.
- **`src/components/mock/`:**
  - `MockLobbyCards.tsx` & `MockRulesModal.tsx` — Full/Mini mock cards + invigilator pre-start checklist.
  - `MockExamHall.tsx` & `OmrPaletteGrid.tsx` — `70/30` desktop split + mobile bottom drawer `10 × 10` OMR bubble navigator + debounced `save_mock_draft`.
  - `GazetteResultCard.tsx` — Double-ruled official score sheet with negative-marking & answer-change insights.
- **`src/components/progress/` & `src/components/review/`:**
  - `JobProgressDashboard.tsx` — Shared `<50ms` dashboard rendered identically for Candidates (`/jobs/[slug]/progress`) AND Superadmin User-360 (`readOnly` prop!).
  - `SubjectLedgerTable.tsx` & `MockTrendChart.tsx` — Weakest-first ruled subject table + lightweight hand-ruled SVG score chart.
  - `CheckedPaperReview.tsx` — Filtered post-session MCQ list (`Wrong`, `Skipped`, `Correct`, `Marked`, `All`).
- **`src/components/admin/`:**
  - `AdminMfaGate.tsx` — TOTP QR enrollment + 6-digit `aal2` challenge form.
  - `PlatformKpiGrid.tsx` & `JobsHealthTable.tsx` — `/admin` overview widgets.
  - `UsersDirectoryTable.tsx` & `UsersFilterBar.tsx` — `/admin/users` search & cohort filters.
  - `User360Header.tsx`, `UserSessionsTable.tsx`, `SessionForensicDrawer.tsx`, `AdminGovernanceModal.tsx` — `/admin/users/[id]` case file & reason-audited actions.
  - `JobCohortCharts.tsx`, `ExamConfigForm.tsx`, `SyllabusSubjectsEditor.tsx` — `/admin/jobs/[slug]`.
  - `McqBankTable.tsx`, `McqEditorDrawer.tsx`, `ReportTriageWorkspace.tsx`, `PsychometricsTable.tsx`, `AuditLogTable.tsx`.

---

## 8. Cross-Cutting States: Loading, Empty, Error, Offline & Paywall

1. **Deterministic Skeletons (Zero CLS under `<Suspense>`):**
   - Every `<Suspense>` fallback matches the exact outer geometry of the resolved sheet (`h-topbar`, `AdmitJobCard` height, `.sheet-ruled` min-height) using subtle `bg-sunk/60` paper blocks—never centered spinning wheels that collapse page height.
2. **Empty States (`JaaliEmptyState`):**
   - *No jobs enrolled (`/my-jobs`):* Opens inline `JobOnboardingPicker` directly—no dead empty screen.
   - *Readiness locked (`< 20` answers):* Shows `12 / 20` seal ring + `"Answer 8 more MCQs to unlock your Readiness Score"` + 1-tap Prepare button.
   - *Zero wrong MCQs:* `"Your mistake pool is clean"` + jaali arch line-art + `"Discover new Unseen MCQs ->"`.
   - *Zero mocks taken:* Hand-ruled chart frame with dashed target line + `"Take Full Mock Nº 1 to plot your baseline"`.
3. **Patchy 4G & Offline Tolerance (`PRODUCT_RESEARCH_UX_SPEC.md` §2.1 & §9.5):**
   - Full question text & options for an active Prepare or Mock session are held in memory + mirrored to `sessionStorage`/`IndexedDB` on `create_*_session`.
   - **Prepare:** If `check_prepare_answer` fails mid-commute on 4G drop, show a calm inline `"Connection dropped — tap to retry reveal"` pill without losing the user's selected bubble.
   - **Mock:** Question-to-question navigation is **100% client-instant (`<16ms`)** over the loaded deck; `save_mock_draft` queues dirty answers and flushes automatically when online, plus sends final full answer array inside `submit_mock_session`.
4. **Transparent Free-Limit & Upgrade Drawer (Never Hostile):**
   - Free limits (`30 Prepare MCQs/day`, `1 Full Mock/job`, `1 active job`) are shown upfront in quiet `Martian Mono` counters—never as a surprise wall *after* answering a question, and **explanations are never paywalled**.

---

## 9. Next.js 16.5 Cache Components, Accessibility & 360px Budget-Android Rules

1. **Next.js 16.5 `cacheComponents: true` + `partialPrefetching: true` Compliance:**
   - All server cookie/auth reads go through `createSupabaseServerClient()` (which awaits `io()` before `cookies()` so `GoTrueClient`'s `Date.now()` never crashes runtime App Shell prerenders).
   - **Page-Level `<Suspense>` Rule:** Every dynamic `page.tsx` wraps its async data reader inside `<Suspense fallback={<...Skeleton />}>` **within `page.tsx` itself** so sibling client navigations (where `layout.tsx` stays mounted) never block!
   - **Client Timer Rule:** `InvigilatorClock` computes remaining seconds inside `useEffect` / `setInterval` after mount (initial SSR snapshot renders static `time_limit_seconds` formatted `90:00`), never calling `Date.now()` inline during React render.
2. **360px Mobile-First Ergonomics:**
   - Every layout is tested at **`360 × 640` CSS px** first: no horizontal overflow at `200%` zoom, `>= 48px` (`min-h-tap`) buttons, `>= 56px` (`min-h-option`) OMR rows, primary `"Next"` / `"Begin"` buttons positioned in the bottom thumb zone, and `background-attachment: scroll` on touch devices (already handled in `globals.css`).
3. **JS & Asset Budgets:**
   - Zero heavy chart libraries (`Recharts` / `Chart.js` skipped): `ReadinessSeal`, `MockTrendChart`, `KashiHeatmap`, and `InkProgressBar` are pure semantic SVG/CSS (`< 5 KB` combined), keeping session route JS well under `170 KB` gzipped.

---

## 10. Phased Build Order & Open Decisions

### 10.1 Recommended Implementation Sequence (Vertical Slices, Always Buildable)

| Phase | Deliverables | Verification Gate |
|---|---|---|
| **Phase 1 — DB Helpers + Job-Scoped Shell & My Jobs** | Migration `0011_ui_support_rpcs.sql` · `/my-jobs` (enrolled admit cards + `JobOnboardingPicker` + archive/restore) · `JobScopedShell` (`JobSwitcherDropdown`, desktop sidebar, mobile 4-tab bar) · `/jobs/[slug]/home` (`ReadinessSeal`, Prepare/Mock doors, smart shortcuts, resume card). | `candidate@tayyari.pk` logs in -> sees PPSC IO Admit Card -> enters Job Hub -> switches/enrolls cleanly. |
| **Phase 2 — Prepare Loop (Core Product)** | `/jobs/[slug]/prepare` (`PrepareExamSlip` with live `get_prepare_pool_counts`) · `/prepare/session/[id]` (`FocusSessionBar`, `.sheet-ruled`, `OmrOptionRow`, `ExaminerStamp`, `MarginNote`, `InvigilatorClock`, bookmark/note/report) · `/prepare/session/[id]/summary` (`CheckedPaperReview`). | Complete Unseen -> Wrong -> Mix cycle; reload mid-session resumes at exact question; `tsc` + `lint` + `build` green. |
| **Phase 3 — Mock Exam Hall & Gazette Result** | `/jobs/[slug]/mock` (`MockLobbyCards`, `MockRulesModal`, past attempts) · `/mock/[id]` (`70/30` split, `10×10` `OmrPaletteGrid`, debounced `save_mock_draft`, auto-submit) · `/mock/[id]/result` (`GazetteResultCard` + `PaperIndexTabs` forensic review). | Network payload during active mock contains zero `correct_option`/`explanation`; post-submit review defaults to `Wrong` tab. |
| **Phase 4 — Per-Job Progress, Bank, History & Profile** | `/jobs/[slug]/progress` (`JobProgressDashboard`, `SubjectLedgerTable`, `MockTrendChart`, `KashiHeatmap`) · `/jobs/[slug]/bank` · `/history` · `/profile` (preferences, per-job slug-confirmed reset, JSON export, deletion request, `NotificationPopover`). | Readiness & coverage numbers match `user_exam_stats` 1:1; bank locks during active mock. |
| **Phase 5 — Superadmin Control Room & MFA** | `/admin/mfa` (TOTP QR enroll + `aal2` step-up) · `/admin` (`PlatformKpiGrid`, `JobsHealthTable`) · `/admin/users` + `/admin/users/[id]` (User-360 reusing `JobProgressDashboard` + `SessionForensicDrawer` + reason-audited governance modals) · `/admin/jobs` + `/admin/jobs/[slug]` · `/admin/mcqs` + `/reports` (with `admin_fix_mcq_key` re-grader) + `/psychometrics` · `/admin/audit`. | `superadmin@tayyari.pk` enrolls TOTP -> reaches `aal2` -> inspects candidate's exact paper & fixes a key with retroactive re-grade + audit log entry. |
| **Phase 6 — Public SEO Catalog, Guides & E2E Polish** | `/jobs` · `/jobs/[slug]` (10 live sample MCQs + syllabus ledger) · `/guides` & `/guides/[slug]` · ETL import of full PPSC IO + PSCA PCO verified MCQ banks · Mobile Lighthouse & contrast check. | All static/PPR routes build cleanly; zero `Date.now()` or RLS advisories. |

---

### 10.2 Open Decisions for Your Sign-Off Before Phase 1 Coding

1. **MCQ Bank Seeding Timing:** Right now live Supabase has `2` exams and `17` subjects seeded, and `0` rows in `public.mcqs`. Should we seed a **starter batch of ~50–100 verified MCQs per job** (or run your full ETL bank import) in **Phase 1** so Prepare, Mock, Progress, and Admin Psychometrics/Reports have real questions to interact with immediately?
2. **Optional Urdu Stem Toggle Inside English Cards:** UI chrome and layout stay strictly **English LTR** (`AGENTS.md` Rule 3). For jobs with `has_urdu = true`, do you want the optional `[Show Urdu stem]` toggle inside the question card when `mcqs.question_urdu` is present, or keep stems 100% English-only as well?
3. **Superadmin MFA in Local Dev:** `admin_*` RPCs currently enforce `aal2` TOTP MFA in Postgres (`private.is_superadmin()`). Should we build `/admin/mfa` TOTP QR setup right at the start of Phase 5 (recommended—takes 30 seconds to scan once in Google Authenticator and keeps production-grade security), or anything different?
4. **Which Phase to Build First:** Start sequentially with **Phase 1 (`/my-jobs` + Job-Scoped Nav + `/jobs/[slug]/home`)**, or jump to Superadmin (`/admin`) first?
