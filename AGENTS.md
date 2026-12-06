<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

---

## Project Engineering Rules (Mandatory)

Follow every rule below strictly across all code, refactors, and scripts in this repository.

### 1. Styling & CSS Variables Only (No Hardcoded Tailwind)
- **Never** hardcode raw color values (e.g., `bg-[#0F172A]`, `text-[#FFFFFF]`) or raw Tailwind palette utilities (e.g., `bg-slate-900`, `text-emerald-500`, `border-gray-200`) in JSX/TSX components.
- **Always** use semantic theme tokens/variables defined in `src/app/globals.css` (via `@theme inline` and CSS custom properties — e.g., `bg-paper`, `bg-sheet`, `text-ink`, `text-lapis`, `border-rule`, `text-sabz`, `text-sindoor`, `bg-turmeric`).
- If a new color, spacing, radius, shadow, or typography token is needed, define it first as a CSS variable in `src/app/globals.css` (or an imported theme CSS file) and reference that semantic token in components.

### 2. Modular & Reusable Components (No Monolithic Files)
- **Never** dump an entire page, feature, or workflow into a single large file.
- Break UI and logic into small, focused, reusable components under `src/components/` (organized by domain/feature, e.g., `src/components/ui/`, `src/components/quiz/`, `src/components/prepare/`, `src/components/progress/`, `src/components/layout/`).
- Keep route files (`page.tsx`, `layout.tsx`) thin—compose reusable components and move shared logic/helpers into `src/lib/`.

### 3. Single Language Layout Only (English LTR)
- Build **only one website layout: English (`lang="en"`, `dir="ltr"`)**.
- **Do not** create multi-language layouts, RTL page layouts, locale-based routing (`/ur`, `/en`), or translated UI chrome/navigation/headings.

### 4. Code Discovery via `codebase-memory-mcp` First
- Always use **`codebase-memory-mcp`** (`index_repository`, `search_graph`, `trace_path`, `get_code_snippet`, `get_architecture`, `check_index_coverage`) to inspect, navigate, and understand the codebase.
- **Do not** read project files one-by-one to explore the repository; only read exact files or missed-coverage ranges after querying the knowledge graph.

### 5. Dev Scripts & Temporary Files Folder Structure (`dev-scripts/`)
All scripts and temporary files must live inside a single top-level **`dev-scripts/`** directory with two strict subfolders:
- **`dev-scripts/scripts/`** — Reusable scripts used across multiple places or workflows (e.g., ETL pipelines, DB seeders, QA verifiers, build helpers).
- **`dev-scripts/temp-files/<topic-or-date>/`** — One-time-use scripts, scratch files, debug dumps, and temporary outputs, always organized inside a descriptive subdirectory under `dev-scripts/temp-files/`.
- **Never** leave one-off scripts or temporary files in the repository root, `src/`, or `docs/`.

### 6. Activate `ponytail` & `caveman` Before Coding
- Before writing, editing, or refactoring code, load and apply the workspace skills:
  - **`ponytail`** (`.agents/skills/ponytail/SKILL.md`) — build the smallest complete change, avoid over-engineering/bloat, reuse existing components/helpers, and never cut security, validation, or accessibility.
  - **`caveman`** (`.agents/skills/caveman/SKILL.md`) — keep coding responses terse and token-efficient (answer first, zero fluff, keep code/paths/errors/facts verbatim).
- Use specialized sibling skills (`surgical-patch`, `safe-refactor`, `lean-build`, `ponytail-review`, `verify-and-stop`) when they fit the task.

### 7. Authoritative Project Specs
Before implementing features, schema, or UI, follow the specs in `docs/`:
- [docs/PRODUCT_RESEARCH_UX_SPEC.md](./docs/PRODUCT_RESEARCH_UX_SPEC.md)
- [docs/SUPABASE_ISOLATION_SUPERADMIN_SPEC.md](./docs/SUPABASE_ISOLATION_SUPERADMIN_SPEC.md)
- [docs/UI_UX_DESIGN_LANGUAGE.md](./docs/UI_UX_DESIGN_LANGUAGE.md)

