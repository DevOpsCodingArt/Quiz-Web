# Database Schema & Security Architecture (`db/`)

> **Target Engine:** Supabase (PostgreSQL 15+ · Auth · RLS · `SECURITY DEFINER` RPCs · `pg_cron`)
> **Aligned Specs:** [PRODUCT_RESEARCH_UX_SPEC.md](../docs/PRODUCT_RESEARCH_UX_SPEC.md) · [SUPABASE_ISOLATION_SUPERADMIN_SPEC.md](../docs/SUPABASE_ISOLATION_SUPERADMIN_SPEC.md) · [UI_UX_DESIGN_LANGUAGE.md](../docs/UI_UX_DESIGN_LANGUAGE.md)

---

## 1. Directory Layout & Execution Order

Run migrations strictly in numeric order (`0001` → `0010`), followed by the seed script:

```text
db/
├── README.md                                  # Architecture, ER diagram, RPC catalog & deployment guide
├── migrations/
│   ├── 0001_extensions_and_types.sql          # pgcrypto, pg_trgm, non-exposed `private` schema, enums, PKT day helpers
│   ├── 0002_profiles_and_auth.sql             # profiles, `auth.users` auto-provision trigger, Custom Access Token Hook
│   ├── 0003_catalog_and_content.sql           # agencies, exams (jobs), subjects, mcqs (composite FKs + FTS), revisions, guides, announcements
│   ├── 0004_enrollments_and_entitlements.sql  # user_exam_enrollments (roll_seq), active_exam_id guard, entitlements, webhooks, notifications, rate limits
│   ├── 0005_sessions_progress_and_rollups.sql # quiz_sessions, session_items, quiz_attempts, user_mcq_progress (5-state), fast <50ms rollup tables, reports, audit log
│   ├── 0006_rls_and_grants.sql                # `private` role/MFA helpers, strict REVOKE/GRANT matrix, column grants, `(select auth.uid())` RLS policies
│   ├── 0007_core_engine_helpers.sql           # Option shuffler, 5-state mastery + spaced repetition, Readiness formula (§7.3), shared `build_job_progress`
│   ├── 0008_candidate_rpcs.sql                # All candidate RPCs (Enroll, My Jobs, Prepare, Mock, Resume, Review, Bank Search, Bookmarks, Notes, Reports, Reset)
│   ├── 0009_superadmin_and_staff_rpcs.sql     # Superadmin User-360, Platform & Job Analytics, Retroactive Key Re-grader (`admin_fix_mcq_key`), CMS, Audit Log
│   └── 0010_analytics_views_and_cron.sql      # Concurrent Materialized Views, psychometric wrong-key auto-flagger, expired-mock auto-grader (`pg_cron`)
├── seed/
│   └── 0001_initial_catalog_seed.sql          # Agencies (PPSC, PSCA, FPSC, NTS) + PPSC IO (BS-16) & PSCA PCO (2026) syllabus allocations
└── tests/
    └── 0001_isolation_and_security.test.sql   # 15-case pgTAP verification suite (`supabase test db`)
```

---

## 2. Entity-Relationship & Composite Isolation Diagram

Every cross-table link uses **composite foreign keys** `(mcq_id, subject_id, exam_id)` and `(user_id, exam_id)` so PostgreSQL itself guarantees zero cross-job or cross-user leakage:

```mermaid
erDiagram
    AGENCIES ||--o{ EXAMS : "administers"
    EXAMS ||--o{ SUBJECTS : "(id, exam_id)"
    SUBJECTS ||--o{ MCQS : "(subject_id, exam_id)"
    MCQS ||--o{ MCQ_REVISIONS : "(mcq_id, exam_id)"
    MCQS ||--o{ MCQ_REPORTS : "(mcq_id, exam_id)"
    EXAMS ||--o{ CONCEPT_GUIDES : "optional"
    EXAMS ||--o{ JOB_ANNOUNCEMENTS : "announces"

    PROFILES ||--o{ USER_EXAM_ENROLLMENTS : "enrolls in"
    EXAMS ||--o{ USER_EXAM_ENROLLMENTS : "(user_id, exam_id)"

    USER_EXAM_ENROLLMENTS ||--|| USER_EXAM_STATS : "(user_id, exam_id)"
    USER_EXAM_ENROLLMENTS ||--o{ USER_SUBJECT_STATS : "(user_id, exam_id)"
    USER_EXAM_ENROLLMENTS ||--o{ USER_DAILY_ACTIVITY : "(user_id, exam_id, day)"
    USER_EXAM_ENROLLMENTS ||--o{ USER_MCQ_PROGRESS : "(user_id, exam_id)"
    MCQS ||--o{ USER_MCQ_PROGRESS : "(mcq_id, subject_id, exam_id)"

    USER_EXAM_ENROLLMENTS ||--o{ QUIZ_SESSIONS : "(id, user_id, exam_id)"
    QUIZ_SESSIONS ||--o{ SESSION_ITEMS : "(session_id, user_id, exam_id)"
    MCQS ||--o{ SESSION_ITEMS : "(mcq_id, subject_id, exam_id)"
    QUIZ_SESSIONS ||--o| QUIZ_ATTEMPTS : "grades into"

    PROFILES ||--o{ ENTITLEMENTS : "holds pass"
    PROFILES ||--o{ USER_NOTIFICATIONS : "receives"
    PROFILES ||--o{ ADMIN_AUDIT_LOG : "actor / target"
```

---

## 3. Four-Layer Isolation & Anti-Cheat Guarantees

| Layer | Mechanism | What It Prevents |
|---|---|---|
| **1. Table & Column Grants (`0006`)** | `REVOKE ALL ON public.mcqs`; `REVOKE INSERT/UPDATE/DELETE` on all progress/session/stats tables; column-level `SELECT` on `session_items` omits `is_correct`; column-level `UPDATE` on `profiles` omits `role`/`status` | Stops answer-key scraping, direct score tampering, unsubmitted mock peeking, and self-promotion to `superadmin`. |
| **2. Optimized RLS (`0006`)** | `ENABLE ROW LEVEL SECURITY` on all 19 `public` tables; policies wrap `(select auth.uid())` so Postgres evaluates JWT identity once per query | Prevents User A from reading any row belonging to User B at `O(log N)` index speed. |
| **3. Composite Foreign Keys (`0003`–`0005`)** | `mcqs(id, subject_id, exam_id)` + `user_exam_enrollments(user_id, exam_id)` referenced by `session_items`, `user_mcq_progress`, and all rollup tables | Makes it **physically impossible** at the database engine level for a PSCA MCQ or stat to enter a PPSC session/dashboard, even via `service_role`. |
| **4. Hardened RPCs (`0007`–`0009`)** | All `SECURITY DEFINER` functions enforce `SET search_path = ''`, fully-qualified `public.*` / `private.*` names, DB-backed rate limits, live role + `aal2` MFA verification, and immutable `private.admin_audit_log` writes | Blocks `search_path` privilege escalation, stale-JWT access, un-audited staff lookups, and mock cheating (`get_session_review` blocks unsubmitted mocks; `search_job_bank_paginated` locks while an active mock is running). |

---

## 4. Complete RPC Reference

### 4.1 Candidate & Public RPCs (`0008_candidate_rpcs.sql`)

| Function | Access | Purpose |
|---|---|---|
| `get_public_job_samples(exam_slug)` | `anon`, `authenticated` | Returns up to 10 verified sample MCQs with explanations for SEO `/jobs/[slug]` & landing interactive card. |
| `enroll_in_job(exam_id, test_date, target_score)` | `authenticated` | Enrolls user in a job, assigns admit-card `roll_seq` (`PPSC-IO-00001`), seeds 0-row stats, sets `active_exam_id`. |
| `get_my_jobs()` | `authenticated` | Powers `/my-jobs` admit-card deck with readiness, unseen/wrong counts, days left, and streak per job. |
| `get_job_progress(exam_id)` | `authenticated` | Returns the complete `<50 ms` Progress dashboard for **one job** via `private.build_job_progress`. |
| `get_prepare_pool_counts(exam_id, subject_ids[])` | `authenticated` | Live counts (`unseen`, `wrong`, `due_today`, `mix_available`, `bookmarked`, `mastered`) for Prepare Setup. |
| `create_prepare_session(exam_id, config, remember)` | `authenticated` | Builds an `Unseen` / `Wrong` / `Mix` / `Revision` session with custom count, time preset (`none`/`relaxed`/`exam`/`speed`/`custom`), `pause_on_reveal`, syllabus weighting, and subject interleaving. |
| `check_prepare_answer(session_id, seq_no, opt, ms, conf)` | `authenticated` | Saves answer immediately, updates 5-state mastery (`1d→3d→7d→14d`), recomputes readiness, and reveals `correct_option` + `explanation_why_md` + `explanation_extra_md`. |
| `finish_prepare_session(session_id)` | `authenticated` | Marks Prepare session completed, writes `quiz_attempts`, and returns summary (`newly_mastered`, `added_to_wrong`, pace vs exam pace). |
| `create_mock_session(exam_id, kind)` | `authenticated` | Generates `full`, `mini_50`, or `mini_25` mock prioritizing unseen-in-mock freshness + server `expires_at` (zero answers in payload). |
| `save_mock_draft(session_id, items, current_seq)` | `authenticated` | Debounced autosave of answers, review marks, and answer-change counters before `expires_at`. |
| `submit_mock_session(session_id, final_items)` | `authenticated` | Atomically grades mock with negative marking (`15s` network grace window), updates mastery & stats, returns Result Card summary. |
| `get_session_state(session_id)` | `authenticated` | Reload/reconnect resume payload with remaining server time and safe partial reveals. |
| `get_session_review(session_id, filter)` | `authenticated` | Post-submit forensic review filtered by `wrong` / `skipped` / `correct` / `marked` / `all` with reasons under every MCQ. |
| `search_job_bank_paginated(...)` | `authenticated` | Secondary Question Bank search (`tsvector` + trigram), rate-limited and locked during active mocks. |
| `toggle_mcq_bookmark` / `save_mcq_note` / `submit_mcq_report` | `authenticated` | 1-click bookmarking, personal notes, and crowdsourced error reporting. |
| `reset_my_job_progress` / `export_my_data` / `request_account_deletion` | `authenticated` | Typed-slug single-job reset and self-service data export / deletion request. |

### 4.2 Superadmin & Content Staff RPCs (`0009` & `0010`)

| Function | Required Role | Audited | Purpose |
|---|---|:---:|---|
| `admin_whoami()` | `moderator` / `support` / `superadmin` | — | Verifies DB role + live JWT `aal2` MFA status for `/admin` layout guard. |
| `admin_get_platform_overview()` | `superadmin` + `aal2` | ✅ | Platform KPIs (DAU/WAU/MAU, online now, signups, answers, mocks, paid passes, revenue, per-job health). |
| `admin_list_users(...)` | `support` / `superadmin` + `aal2` | ✅ | Searchable/filterable candidate directory with per-job readiness chips (PII masked for `support`). |
| `admin_get_user_360(user_id)` | `support` / `superadmin` + `aal2` | ✅ | User-360 case file header, enrollments, passes, filed reports, and staff access trail. |
| `admin_get_user_job_progress(user_id, exam_id)` | `support` / `superadmin` + `aal2` | ✅ | Renders exact candidate Progress dashboard + top 15 weakest MCQs & answer-change diagnostics. |
| `admin_list_user_sessions` / `admin_get_session_detail` | `support` / `superadmin` + `aal2` | ✅ | Question-by-question drilldown into any Prepare or Mock session of any user. |
| `admin_get_job_analytics(exam_id)` | `superadmin` + `aal2` | ✅ | Cohort funnel, readiness histogram, subject accuracy, and top 50 candidates. |
| `admin_list_item_psychometrics(...)` | `moderator` / `superadmin` | — | Item difficulty (`p_value`), distractor shares (`A–E`), and auto-flagged wrong-key suspects. |
| `admin_fix_mcq_key(...)` | `superadmin` + `aal2` | ✅ | Updates answer key, logs `mcq_revisions`, **retroactively re-grades** all historical attempts/progress, and notifies affected users. |
| `staff_upsert_mcq` / `staff_list_reports` / `staff_resolve_report` | `moderator` / `superadmin` | ✅ | MCQ authoring with SHA-256 content hash + moderation queue resolution. |
| `admin_upsert_exam` / `admin_upsert_subject` | `superadmin` + `aal2` | ✅ | Create/configure jobs, syllabus weights, mock durations, and negative marking penalties. |
| `admin_set_user_role` / `admin_set_user_status` / `admin_grant_entitlement` / `admin_reset_user_job_progress` / `admin_list_audit_logs` | `superadmin` + `aal2` | ✅ | Governance controls (with self-demotion & last-superadmin guards) and audit log viewer. |

---

## 5. Applying to Supabase

### Option A: Supabase CLI (Recommended for Staging & Production)
1. Link or initialize Supabase in the repo (or symlink/copy `db/migrations/*.sql` into `supabase/migrations/`):
   ```powershell
   npx supabase db reset          # Local Docker: applies migrations + seed
   npx supabase test db           # Runs db/tests/0001_isolation_and_security.test.sql (15/15 pgTAP)
   npx supabase db push           # Pushes migrations to linked remote Supabase project
   ```
2. In **Supabase Dashboard → Settings → API → Exposed schemas**, keep **only `public`** exposed (**never** expose `private`).
3. In **Supabase Dashboard → Authentication → Hooks**, register `public.custom_access_token_hook` as the **Custom Access Token (JWT) Claims** hook.
4. In **Supabase Dashboard → Integrations → Cron**, enable `pg_cron`, then re-run section 4 of `0010_analytics_views_and_cron.sql` if `pg_cron` was enabled after initial migration.

### Bootstrapping Your First Superadmin Account
1. Sign up normally in the app and enroll in **TOTP Multi-Factor Authentication (MFA)**.
2. Run once in the Supabase SQL Editor (as `postgres`):
   ```sql
   update public.profiles
      set role = 'superadmin'
    where email = 'your-founder-email@yourdomain.com';
   ```
