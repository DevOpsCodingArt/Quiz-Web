# Documentation Index — Job Test Prep Platform

This folder contains the complete research, architecture, security, and UI/UX specification suite for the platform (**Next.js 16.5 + Supabase**).

## Authoritative Specifications (Read First)

| Order | Document | Scope & Authority |
|---|---|---|
| **1** | [PRODUCT_RESEARCH_UX_SPEC.md](./PRODUCT_RESEARCH_UX_SPEC.md) | **Product Strategy & UX Flows:** Market & competitor research, learning-science principles, user journeys, **Prepare** (Unseen / Wrong / Mix pools, custom MCQ count, custom time presets + pause-on-reveal, instant correct answer + Why + Extra Info), **Mock Test** (post-submit review with reasons), per-job **Progress**, readiness formula, business model, and roadmap. |
| **2** | [SUPABASE_ISOLATION_SUPERADMIN_SPEC.md](./SUPABASE_ISOLATION_SUPERADMIN_SPEC.md) | **Database, Isolation & Superadmin Console:** Strict **User ↔ User** and **Job ↔ Job** isolation (composite foreign keys `(mcq_id, exam_id)`, RLS, zero client writes, `SECURITY DEFINER` RPCs), **Superadmin User-360** detailed progress inspector (`aal2` MFA + audit logging), MCQ item psychometrics, answer-key re-grading, and `pgTAP` security test plan. |
| **3** | [UI_UX_DESIGN_LANGUAGE.md](./UI_UX_DESIGN_LANGUAGE.md) | **Visual System & Typography ("Kashi & Kaghaz"):** Anti-"AI slop" cultural design system inspired by Lahori tile-work and official exam stationery — `Rozha One`, `Literata`, `Atkinson Hyperlegible Next`, `Martian Mono`, and `Gulzar` (all verified in `next/font/google`), WCAG AA/AAA `Kaghaz` (light) & `Lalten` (dark) tokens, OMR bubbles, bilingual examiner stamps, admit-card job cards, and CSS/Motion choreography. |

## Legacy Prototype Audit (Reference Only)

| Document | What Still Applies |
|---|---|
| [NEXTJS_SUPABASE_PRODUCTION_BLUEPRINT.md](./NEXTJS_SUPABASE_PRODUCTION_BLUEPRINT.md) | Source data inventory (`3,375` verified MCQs across PPSC IO BS-16 & PSCA PCO 2026 + `6` Markdown Concept Guides) and Python/Node ETL deduplication rules. Where schema, Next.js version (`proxy.ts`), or UI tokens differ, the three specs above take precedence. |
| [AI_BUILDER_MASTER_PROMPT.md](./AI_BUILDER_MASTER_PROMPT.md) | Prototype prompt draft. Superseded by the three authoritative specs above. |
