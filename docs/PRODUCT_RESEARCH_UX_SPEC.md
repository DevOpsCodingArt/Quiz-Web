# Job Test Prep Platform: Product Research and UX Spec

> **Version:** 1.1 (Research Edition) · **Date:** 6 Dec 2026 · **Owner:** Product / Design
> **Companion Specs:**
> - **Supabase Isolation, Roles & Superadmin:** [SUPABASE_ISOLATION_SUPERADMIN_SPEC.md](./SUPABASE_ISOLATION_SUPERADMIN_SPEC.md) *(authoritative for DB schema, composite FKs, RLS, RPCs, and Superadmin User-360)*
> - **Visual & Typography Design Language ("Kashi & Kaghaz"):** [UI_UX_DESIGN_LANGUAGE.md](./UI_UX_DESIGN_LANGUAGE.md) *(authoritative for fonts, colors, custom marks, surfaces, and motion)*
> - **Legacy Prototype Audit:** [NEXTJS_SUPABASE_PRODUCTION_BLUEPRINT.md](./NEXTJS_SUPABASE_PRODUCTION_BLUEPRINT.md), [AI_BUILDER_MASTER_PROMPT.md](./AI_BUILDER_MASTER_PROMPT.md) *(ETL & content inventory still apply; Section 12 lists what changed)*

---

## 0. TL;DR (one page)

**What we build:** A mobile-first website for Pakistani government job tests (PPSC, PSCA, FPSC, and more later). A user **picks a Job**, then uses three areas inside it:

| Area | What the user does | When feedback appears |
|---|---|---|
| **Prepare** | Builds a custom session: **Unseen / Wrong / Mix** pool, **how many MCQs**, **how much time**, optional subjects | **Right after each answer**: correct answer, then **"Why"** and **"Extra info"** under the MCQ |
| **Mock Test** | Takes a test in the real exam pattern (e.g. 100 MCQs, 90 min, −0.25), or a shorter mini mock | **Only after Submit**: full review with correct answer and reason under every MCQ |
| **Progress** | Sees progress **for this job only**: coverage, accuracy, mastery, subject strengths, mock trend, readiness | n/a |

**Why this design works (research):**
1. **Practice testing** and **spaced practice** are the only two study methods rated **"high utility"** in the main review of learning techniques (Dunlosky et al., 2013). Prepare covers both.
2. **Feedback is required with MCQs.** Without it, students can learn the wrong options (Butler & Roediger, 2008). So Prepare shows feedback right away.
3. **Delayed feedback** can help long-term retention more than immediate feedback (Butler, Karpicke & Roediger, 2007). It also matches real exam conditions. So Mock holds back answers until Submit.
4. **Mix = interleaving.** Mixing new and wrong questions from different subjects beats studying one block at a time.
5. Global market leaders (UWorld, Testbook, Oliveboard) all use **this same pattern**: pool filters Unused/Incorrect/Marked, then question count, then Tutor vs Timed mode, then a filtered review. Local Pakistani competitors (TestPoint, PakMcqs, TestMarkaz) are **mostly static MCQ lists or PDFs with no personal progress**. That gap is our opening.

**Our edge:** we are the first Pakistani job-test product that **remembers what you got wrong and keeps bringing it back until you master it, job by job.**

---

## 1. Research Method

| Method | Input | Used for |
|---|---|---|
| Doc audit | 2 prototype docs + current repo (`quiz-app`, Next.js **16.5**, React 19.3, Tailwind 4.3) | Gaps, things to keep, tech corrections |
| Competitor teardown | UWorld, Testbook, Oliveboard, Adda247 (global/India); TestPoint, PakMcqs, TestMarkaz, ExamTonight, PrepBee, Ilmkidunya (Pakistan) | Feature benchmark, positioning |
| Learning science review | Dunlosky 2013, Roediger & Karpicke 2006, Butler & Roediger 2007/2008, Cepeda 2006, Rohrer & Taylor 2007, Butterfield & Metcalfe 2001 | Why Prepare and Mock behave differently |
| Market context | PTA telecom indicators, device market, payment rails | Mobile-first rules, performance budgets, payments |

> [!NOTE]
> We have not interviewed users yet. Personas and pricing (Sections 3 and 10) are **hypotheses**. Section 13 lists the validation plan (10 candidate interviews + a prototype test) to run before building the full UI.

---

## 2. Market and Competitor Research

### 2.1 Pakistan context (why mobile-first is required)
- **Broadband subscriptions:** roughly **140–165 million** (PTA, 2024–2025). The large majority are **mobile broadband (3G/4G)**.
- **Smartphones** make up roughly **two-thirds or more** of devices on mobile networks. **Android has over 90%** OS share. Popular brands are Infinix, Tecno, Samsung, Vivo, Itel, and Xiaomi, many of them **budget devices (2–4 GB RAM, 360–412 px wide screens)**.
- **Payments:** wallets (**JazzCash, Easypaisa**) and **Raast** are far more common than cards. Aggregators such as **Safepay** and **PayFast** offer all of these through one API. Production access needs NTN and business registration.
- **Behavior:** candidates study in short sessions (commute, breaks) and longer evening sessions. Data cost and patchy 4G matter, so **an answer must never be lost because the connection dropped.**

**Design rules that follow:**
1. Design at **360 px first**. Desktop is the enhancement.
2. Keep the JS budget small. Work on slow 4G. Save every answer to the server as it happens and **queue it offline** if the network drops.
3. Make Google sign-in one tap. Phone-number login is a P2 option.
4. Use wallet-first checkout.

### 2.2 Competitor feature matrix

| Capability | UWorld | Testbook | Oliveboard | TestPoint / PakMcqs / TestMarkaz | **Us (target)** |
|---|---|---|---|---|---|
| Pick job/exam, then a personal space | ✅ | ✅ | ✅ | ⚠️ category pages only | ✅ |
| Pool filter: **Unseen / Wrong / Marked** | ✅ Unused/Incorrect/Marked/Omitted | ⚠️ partial | ✅ weak-area practice | ❌ | ✅ **Unseen / Wrong / Mix / Bookmarked** |
| User picks **number of MCQs** | ✅ | ⚠️ fixed sets | ⚠️ | ❌ fixed lists | ✅ |
| User picks **time** | ⚠️ timed (fixed/question) vs untimed | ❌ fixed | ❌ fixed | ❌ | ✅ **presets + custom + untimed** |
| Instant answer + explanation (tutor) | ✅ | ✅ | ✅ | ⚠️ answer shown, explanations thin | ✅ **Why + Extra info** |
| Real-pattern mock with negative marking | ✅ | ✅ | ✅ | ⚠️ basic quiz, no real pattern | ✅ |
| Post-mock review filtered Correct/Wrong/Skipped | ✅ | ✅ | ✅ | ❌ | ✅ |
| Progress **per exam** | ✅ | ✅ | ✅ | ❌ | ✅ |
| Spaced repetition of mistakes | ⚠️ | ❌ | ⚠️ adaptive | ❌ | ✅ |
| Urdu support | ❌ | Hindi | Hindi | ⚠️ some | ✅ (where available) |
| Mobile performance on budget devices | ⚠️ | ✅ app | ⚠️ | ⚠️ ad-heavy pages | ✅ target |

**What we learned:**
- **UWorld's "Create Test" screen is the gold standard** for our Prepare setup: one screen, pool chips with live counts, a count field, a mode toggle, then Start. We copy the pattern and **add a user-chosen time**, which none of them do well.
- **Testbook** wins on **clean post-test review**: tabs for All / Correct / Wrong / Skipped and one-tap solutions. We copy that for the Mock review.
- **Oliveboard** wins on **analysis depth** (time per question, weak areas). We copy a light version in Progress.
- **Local players** rely on SEO traffic to static MCQ pages full of ads, with little personal value. **They win on content volume. We win on personal learning loops and clean UX.** We must still compete on SEO with public sample pages (blueprint Section 3.2 stays).

### 2.3 Positioning statement
> For Pakistani candidates preparing for a specific government job test, **[Brand]** is the prep platform that **tracks every MCQ you've seen, brings back the ones you got wrong, and shows exactly how ready you are for *that* job**, unlike MCQ websites that give you the same static list to everyone.

> [!WARNING]
> **Brand risk:** "IntelPrep PK" is tied to the Intelligence Officer test. A multi-job product needs a broader name (e.g. *JobPrep PK*, *TestReady*, *Tayyari*). **Decide before building the landing page and domain.**

---

## 3. Users (hypothesis personas)

| Persona | Profile | Main job-to-be-done | Design implications |
|---|---|---|---|
| **Ahmed, 24, first-timer** | BS grad, Lahore, budget Android, applies to 3–5 jobs a year | "Tell me what to study for *this* job and show me if I'm improving" | Clear job picker, guided first session, simple progress |
| **Sana, 27, repeat candidate** | Failed PPSC once by a few marks, studies 2 h every night | "Fix my weak areas and practice under real time pressure" | Wrong pool, timed sessions, mock with negative marking, subject breakdown |
| **Bilal, 30, working professional** | Has a job, studies in 15-minute bursts on his phone | "Quick sessions I can resume" | 10-MCQ quick start, resume session, offline tolerance |

**Key insight:** users often prepare for **several jobs at once** (e.g. PPSC IO and PSCA PCO), and these share subjects such as English, Pak Studies, and Computer. This drives the **"My Jobs" + shared knowledge** model in Section 7.4.

---

## 4. Learning-Science Basis (why each feature exists)

| Research finding | Source | Product decision |
|---|---|---|
| Retrieval practice (testing) beats re-reading for long-term retention | Roediger & Karpicke 2006; Dunlosky 2013 ("high utility") | Core loop is **answering MCQs**, not reading lists. The browse-style Question Bank is secondary. |
| Spreading practice over time beats cramming | Cepeda et al. 2006; Dunlosky 2013 ("high utility") | **Wrong pool** resurfaces items on 1d → 3d → 7d → 14d intervals. Daily streak nudges. |
| MCQ wrong options can be learned as "facts" if there's no feedback | Butler & Roediger 2008 | **Every** session ends with feedback. **Prepare** reveals instantly. **Mock** reveals at submit. Never skip it. |
| Delayed feedback can beat immediate feedback for retention | Butler, Karpicke & Roediger 2007 | **Mock** holds feedback until submit. Prepare offers an optional **"Reveal at end"** toggle (P1). |
| Interleaving (mixing topics) improves discrimination and transfer | Rohrer & Taylor 2007; Dunlosky 2013 (moderate) | **Mix** pool shuffles subjects and blends new with wrong. It is the default. |
| High-confidence errors are corrected best once feedback is shown ("hypercorrection") | Butterfield & Metcalfe 2001 | P1: **"I'm sure / I guessed"** tap. A guessed-but-correct answer does **not** count as mastered. Confident wrong answers get a stronger highlight. |
| Explanatory feedback beats correct/incorrect-only feedback | Butler et al. 2013 (explanation feedback) | Explanation template: **Why it's correct → Why others are wrong → Extra info / remember tip** |

---

## 5. Information Architecture

### 5.1 Sitemap (user side)

```text
PUBLIC (SEO)
/                          Landing: hero, job catalog, how it works, sample MCQ, pricing
/jobs                      All jobs directory (search + filter by agency/category)
/jobs/[slug]               Public job page: syllabus, pattern, 10 sample MCQs, "Start preparing" CTA
/guides, /guides/[slug]    Concept guides (unchanged from blueprint)
/login, /signup, /forgot-password

APP (logged in)
/my-jobs                   "My Jobs" home: enrolled job cards + "Add a job"
/jobs/[slug]/home          Job Hub: readiness, Continue, Prepare, Mock, Progress shortcuts
/jobs/[slug]/prepare       Prepare setup  ->  /prepare/session/[id]  ->  /prepare/session/[id]/summary
/jobs/[slug]/mock          Mock lobby     ->  /mock/[id] (runner)    ->  /mock/[id]/result (+ review)
/jobs/[slug]/progress      Per-job progress dashboard
/jobs/[slug]/bank          (secondary) Question bank browse + search + bookmarks
/history                   All sessions across jobs (filter by job)
/profile                   Account, theme, Urdu, notifications
```

> **Naming:** call it **"Job"** in the UI, not "Exam" (users say *"job ka test"*). Internally the DB keeps `exams`.

### 5.2 Navigation
- **Mobile bottom nav (inside a job):** `Home` · `Prepare` · `Mock` · `Progress`. The **job switcher** sits in the top bar (job short name + chevron).
- **Desktop:** left sidebar with the same 4 items plus a job switcher at the top.
- **Session screens (Prepare/Mock runner)** hide all navigation (focus mode). Exit requires confirmation.

### 5.3 Core user flow

```mermaid
flowchart TD
    A[Sign up / Login] --> B{Has jobs?}
    B -- No --> C[Pick a Job - onboarding]
    C --> C2[Set exam date + target score - optional]
    C2 --> D[Job Hub]
    B -- Yes --> M[My Jobs] --> D
    D --> P[Prepare Setup]
    D --> K[Mock Lobby]
    D --> G[Progress]
    P --> P1["Choose pool: Unseen / Wrong / Mix"]
    P1 --> P2[Choose count + time + subjects]
    P2 --> P3["Session: answer -> instant correct answer + Why + Extra info"]
    P3 --> P4[Session Summary]
    P4 --> D
    K --> K1["Full Mock (official pattern) or Mini Mock"]
    K1 --> K2[Timed runner - no answers shown]
    K2 --> K3[Submit]
    K3 --> K4["Result + Review: correct answer + reason under every MCQ"]
    K4 --> D
    P4 -. updates .-> G
    K4 -. updates .-> G
```

---

## 6. Feature Specs

Priority key: **P0** = MVP launch · **P1** = within 1–2 months of launch · **P2** = later.

### 6.1 Job selection and "My Jobs" (P0)

**Onboarding (first login):**
1. Screen "Which job are you preparing for?": searchable list of job cards (agency logo, title, BPS, MCQ count, test pattern such as "100 MCQs · 90 min · −0.25").
2. Optional: **"When is your test?"** (date picker / "Not announced") and **target score**. These power the countdown and the readiness target.
3. Land in the **Job Hub** with a primary CTA: **"Start your first 10 MCQs"** (a pre-filled Prepare session: Unseen, 10, untimed). Goal: get to the first answer in under 60 seconds.

**My Jobs page:** one card per enrolled job showing readiness %, days to test, MCQs done/total, and a "Continue" button. Users can **add** jobs, and **archive** them (progress is kept, never deleted).

**Rules:**
- Free plan: 1 active job (hypothesis). Pro: unlimited.
- Switching jobs never interrupts an active session. The session belongs to its job.
- Last-used job opens by default (`profiles.active_exam_id`).

### 6.2 Job Hub (P0)

```text
┌──────────────────────────────────┐
│ PPSC Intelligence Officer  ▾   👤 │  <- job switcher
├──────────────────────────────────┤
│  Readiness  62%  ◔   Test in 41d │
│  Target 85 · Last mock 58/100    │
├──────────────────────────────────┤
│ ▶ Continue: Prepare (12/30 left) │  <- only if unfinished session
├──────────────────────────────────┤
│ [ 📘 Prepare ]   [ ⏱ Mock Test ] │
├──────────────────────────────────┤
│ Today: 38 MCQs · 🔥 6-day streak  │
│ ⚠ 47 wrong MCQs waiting  [Fix →] │
│ Weakest: Pak Affairs 41%  [Drill]│
└──────────────────────────────────┘
```
Smart shortcuts open Prepare with settings pre-filled ("Fix 47 wrong" = Wrong pool, 20 MCQs; "Drill Pak Affairs" = Mix, that subject only).

### 6.3 Prepare mode (P0), the core of the product

#### 6.3.1 Setup screen (one screen, bottom sheet on mobile)

```text
┌──────── Prepare: PPSC IO ────────┐
│ 1. Which MCQs?                   │
│ ( ) Unseen        1,412 available│
│ ( ) Wrong            47 available│
│ (•) Mix  ★ recommended    1,459  │
│     └ Unseen 70% · Wrong 30%  ⚙  │
│ [ ] Include bookmarked (12)      │
│                                  │
│ 2. How many MCQs?                │
│ [10] [20] [30] [50] [100] [__]   │
│                                  │
│ 3. How much time?                │
│ [No limit] [Relaxed] [Exam pace] │
│ [Speed] [Custom: __ min]         │
│ = 18 min for 20 MCQs (54 s each) │
│ [✓] Pause timer while reading    │
│     the explanation              │
│                                  │
│ 4. Subjects (optional)  All ▾    │
│                                  │
│ ┌──────────────────────────────┐ │
│ │      Start 20 MCQs · 18 min  │ │
│ └──────────────────────────────┘ │
│ Remember these settings  [✓]     │
└──────────────────────────────────┘
```

**Pool definitions (must be exact; they drive the whole product):**

| Pool | Definition (per user, per job) |
|---|---|
| **Unseen** | MCQs in this job's pool that the user has **never answered** in any mode (Prepare or Mock) |
| **Wrong** | MCQs answered wrong **and not yet cleared**. *Cleared* = answered correctly **2 times in a row** after the last wrong answer |
| **Mix** (default) | Weighted blend of **Unseen + Wrong**, default **70/30**. Adjustable with the ⚙ slider (50/50, 70/30, 90/10). Subjects are interleaved (shuffled), not grouped. |
| **Bookmarked** (toggle) | Adds bookmarked MCQs to whichever pool is chosen |
| *All / Revision* (P1) | Everything, including mastered. For the final week before the test. |

**Fallback rules (never block the user):**
- If the requested count is more than the pool, show **"Only 47 wrong MCQs. Start 47, or fill the remaining 13 with Unseen?"** `[Start 47]` `[Fill with Unseen]`.
- If the Wrong pool is empty, disable the Wrong chip with the hint "No wrong MCQs yet 🎉". Mix becomes 100% Unseen.
- If Unseen is empty (bank finished), show a congratulations state and suggest Wrong + Revision.
- Live counts update when subjects change.

**Time options:**
- Base pace = official pattern seconds per MCQ (PPSC IO: 90 min / 100 = **54 s**).

| Preset | Formula | 20 MCQs (PPSC IO) |
|---|---|---|
| No limit | Count-up stopwatch only | — |
| Relaxed | count × pace × **1.5** | 27 min |
| **Exam pace** (default when timed) | count × pace | 18 min |
| Speed | count × pace × **0.75** | 13.5 min |
| Custom | user enters 1–300 min | — |

- **"Pause timer while reading explanation" is ON by default.** Prepare is for learning, so reading the "Why" should not be punished. The timer measures **thinking time**, which also gives an honest pace stat. When OFF, the clock behaves like a real exam.
- **When time runs out:** a soft overlay says "Time's up! You answered 16/20." `[See summary]` `[Keep going untimed]`. Unanswered MCQs stay **Unseen** (they don't count as wrong).

#### 6.3.2 Question screen: before and after answering

```text
BEFORE                                AFTER (tap option B)
┌──────────────────────────────┐     ┌──────────────────────────────┐
│ ✕   7 / 20     ⏱ 11:42   🔖  │     │ ✕   7 / 20     ⏱ 11:42   🔖  │
│ ▓▓▓▓▓▓░░░░░░░░ Pak Affairs   │     │ ▓▓▓▓▓▓░░░░░░░░ Pak Affairs   │
│                              │     │                              │
│ Who was the first Governor   │     │ Who was the first Governor   │
│ General of Pakistan?   [اردو] │     │ General of Pakistan?         │
│                              │     │                              │
│ ┌ A  Liaquat Ali Khan      ┐ │     │ ┌ A  Liaquat Ali Khan      ┐ │
│ ┌ B  Khawaja Nazimuddin    ┐ │     │ ┌✗B  Khawaja Nazimuddin  You┐│ red
│ ┌ C  Quaid-e-Azam          ┐ │     │ ┌✓C  Quaid-e-Azam   Correct┐│ green
│ ┌ D  Iskander Mirza        ┐ │     │ ┌ D  Iskander Mirza        ┐ │
│                              │     │ ┌─ 💡 Why ────────────────┐  │
│                              │     │ │ Quaid-e-Azam took oath   │  │
│                              │     │ │ on 15 Aug 1947 ...       │  │
│                              │     │ ├─ ➕ Extra info ─────────┤  │
│                              │     │ │ Nazimuddin was the 2nd   │  │
│                              │     │ │ GG (1948–51) ...         │  │
│                              │     │ └──────────────────────────┘  │
│                              │     │  🚩 Report   📝 Note          │
│                              │     │ ┌──────────────────────────┐  │
│                              │     │ │        Next  →           │  │
└──────────────────────────────┘     └──────────────────────────────┘
```

**Interaction rules:**
- **One tap = final answer** in Prepare (fastest on mobile). P1 setting: "Confirm before checking" for careful users.
- Feedback shows **both** the user's wrong choice (✗ red + "Your answer") and the correct one (✓ green + "Correct"). **Never use color alone.** Always show an icon and a label (about 8% of men are color-blind).
- The explanation block auto-scrolls into view and expands by default. "Extra info" is collapsible if long.
- If the MCQ has no explanation yet, show "Explanation coming soon. 🚩 Request one" (this feeds an admin queue).
- Keyboard (desktop): `1–4`/`A–D` answer, `Enter`/`→` next, `B` bookmark, `U` Urdu.
- **Every answer is saved to the server immediately** (Section 8.2), so closing the tab loses nothing and sessions can be resumed.
- Exit (✕) asks: "Leave session? Your 7 answers are saved. Resume anytime from the Job Hub."

**Explanation content template (for admins and AI-assisted authoring):**
```markdown
**Why:** <1–3 sentences on why the correct option is right>
**Other options:** <optional, one line per distractor that is a common confusion>
**Extra info:** <related fact, date, formula, mnemonic, or "also asked as ...">
**Source:** <book / official site / past paper year> (optional)
```

#### 6.3.3 Session summary (P0)
- Score ring (e.g. 14/20 · 70%), time used, average seconds per MCQ vs the exam pace.
- Breakdown: ✓ Correct · ✗ Wrong · ⏭ Not answered. **Per-subject mini bars.**
- **"Newly mastered: 3"** and **"Added to Wrong list: 6"**. This makes the learning loop visible.
- CTAs: `[Review this session]` (all MCQs with answers + explanations, filter tabs) · `[Practice these 6 wrong now]` · `[New session]`.

### 6.4 Mock Test mode (P0)

#### 6.4.1 Mock lobby

| Option | Detail |
|---|---|
| **Full Mock** (default) | Official pattern from the `exams` table: count, duration, negative marking, **subject allocation by syllabus weight** |
| **Mini Mock** | 25 or 50 MCQs, time scaled to the official pace, same subject proportions and marking. For users short on time. |
| Question freshness | Prefer MCQs the user has **never seen in a mock**, then unseen overall, then the rest. Avoids "I've memorised this mock." |
| Instructions card | Pattern, marking rules, "answers shown after submit", "timer keeps running if you leave", "you can't pause" |
| Past mocks | List with score, date, and `[Review]` |

#### 6.4.2 Mock runner (exam simulation, strict)
- **No answers, no explanations, and no correctness anywhere in the UI or the network payload** until submit. This is enforced on the server (blueprint Section 4.2, still valid).
- The **server timer** is authoritative (`expires_at`). The client shows a countdown and turns amber at 10 minutes and red at 2 minutes.
- Users can change answers freely, **Mark for review**, and **Clear answer** (important with negative marking: skipping is a strategy).
- **Question palette:** desktop right column; mobile slide-up drawer. States: Not visited (grey outline) · Answered (filled) · Marked (amber) · Answered + Marked (filled + amber dot).
- **Live counter:** "Answered 63 · Marked 5 · Left 37".
- **Submit:** confirmation shows the unanswered and marked counts. **Auto-submit at expiry** (server-side too, so a closed tab still gets graded).
- **Resilience:** answers are autosaved (debounced) to `draft_answers`. On reconnect or reload the user resumes at the same question with the server time remaining.

#### 6.4.3 Mock result and review (P0)

```text
┌──────── Mock #4 Result ─────────┐
│     58.75 / 100      ▲ +6.5      │
│ ✓ 65  ✗ 25 (−6.25)  ⏭ 10         │
│ Time 84:10 / 90:00  · Target 85  │
│ ───── By subject ─────           │
│ English      14/15 ████████▉     │
│ Pak Affairs   6/15 ████          │
│ Computer     12/15 ████████      │
│ ...                              │
│ [Review answers]  [Fix my 25 wrong]│
└──────────────────────────────────┘

REVIEW  [All 100] [✗ Wrong 25] [⏭ Skipped 10] [✓ Correct 65] [🔖 Marked 5]
┌──────────────────────────────────┐
│ Q12 · Pak Affairs     ✗ −0.25     │
│ Question text ...                 │
│  A ...                            │
│ ✗B ...   Your answer              │
│ ✓C ...   Correct answer           │
│  D ...                            │
│ 💡 Why: ...                       │
│ ➕ Extra info: ...                 │
│ 🚩 Report   🔖 Bookmark            │
└──────────────────────────────────┘
```
- Every MCQ shows **correct answer + reason (Why) + Extra info underneath**, as required.
- Default tab = **Wrong**, because that's where the learning is.
- Skipped MCQs show the correct answer too and are labelled "Not attempted (0 marks)".
- One tap **"Fix my wrong"** creates a Prepare session from this mock's wrong + skipped MCQs.
- P1: **"Time per question"** column and a "where you lost marks to negative marking" insight ("You lost 6.25 marks guessing. 15 of your 25 wrong answers were changed answers").

### 6.5 Progress, separate per job (P0)

Everything on this page is **scoped to the selected job**. The job switcher at the top changes the whole page.

**Layout (top to bottom):**

| Block | Content | Notes |
|---|---|---|
| **Readiness score** | 0–100 ring + label (*Getting started / Building / Almost ready / Exam ready*) + target line | Formula in 7.3 |
| **Countdown and plan** | "41 days left · 1,412 unseen → ~35 MCQs/day to finish" | Only if a test date is set |
| **Coverage** | Seen / Total MCQs (e.g. 742 / 2,154 = 34%) stacked bar: Mastered · Correct once · Wrong · Unseen | The 4 MCQ states (7.1) |
| **Accuracy** | Overall %, last 7 days %, trend sparkline | Prepare + Mock |
| **Subjects table** | For each subject: coverage %, accuracy %, mastery %, syllabus weight, **Practice** button | Sorted weakest first, weighted by exam weight |
| **Mock trend** | Line chart of mock scores with a target line and a passing/merit reference if known | Full mocks only, minis shown hollow |
| **Activity** | 12-week heatmap (questions per day), streak, total study time | |
| **Lists** | Wrong (47) · Bookmarked (12) · Mastered (230) → each opens a filtered list or a Prepare session | |

**Rules:**
- Prepare answers and Mock answers **both** update MCQ status, so progress shows true knowledge.
- **Mock score trend** uses only mocks. **Accuracy** uses everything. The tooltip explains this.
- Empty state for a new job: "Answer 20 MCQs to unlock your readiness score" with a Start button.

### 6.6 Supporting features

| Feature | Priority | Notes |
|---|---|---|
| Bookmark (🔖) on any MCQ | P0 | Feeds the Bookmarked toggle |
| Report MCQ (🚩): wrong key / typo / unclear / no explanation | P0 | Kept from blueprint. **Essential** because explanations are our product |
| Urdu toggle per MCQ (where available) | P0 | `Gulzar` (fallback `Noto Nastaliq Urdu`), `dir="rtl"`, line-height 2.2 |
| Resume unfinished Prepare session | P0 | Hub "Continue" card |
| Session history (all jobs) | P0 | `/history` |
| Personal note on an MCQ | P1 | |
| "Sure / Guessed" confidence tap | P1 | Hypercorrection effect (Section 4) |
| "Reveal at end" option in Prepare | P1 | Delayed-feedback variant |
| Daily goal + reminders (web push / email / WhatsApp) | P1 | Retention driver |
| Leaderboard / percentile per mock | P2 | Needs scale for meaningful percentiles |
| AI "Explain more simply" | P2 | Generated, cached, moderated |
| Offline download packs (PWA) | P2 | |

---

## 7. Core Logic and Algorithms

### 7.1 MCQ status state machine (per user × MCQ)

```mermaid
stateDiagram-v2
    [*] --> Unseen
    Unseen --> Correct1: answered correct
    Unseen --> Wrong: answered wrong
    Wrong --> Recovering: correct (1 in a row)
    Recovering --> Mastered: correct again (2 in a row)
    Recovering --> Wrong: wrong
    Correct1 --> Mastered: correct again
    Correct1 --> Wrong: wrong
    Mastered --> Wrong: wrong (relapse)
```
- **Wrong pool** = `Wrong` + `Recovering` (not yet cleared).
- **Mastered** = 2 consecutive correct answers (P1: a "Guessed" answer doesn't count toward the streak).
- Unanswered or skipped questions **don't change** status.

### 7.2 Session question selection (`create_prepare_session`)
1. Build candidate sets for this user + job + subject filter: `U` (unseen), `W` (wrong pool).
2. For Mix with ratio *r* (default 0.7) and count *N*:

   $$n_W = \min\big(|W|,\ \lceil N(1-r) \rceil\big), \qquad n_U = \min\big(|U|,\ N - n_W\big)$$

   If still short, top up from whichever set has items left.
3. In **W**, order by **due first** (`next_review_at <= now()`), then oldest wrong, then most-times-wrong.
4. In **U**, sample **proportionally to syllabus weight** per subject (so practice reflects the exam), random within each subject.
5. **Interleave**: shuffle the final list so subjects alternate (avoid 3+ same-subject questions in a row where possible).
6. Shuffle option order per MCQ (store it in `option_layout`). Skip MCQs with `status <> 'verified'`.

### 7.3 Readiness score (per job, 0–100)

$$\text{Readiness} = 0.45 \cdot M_w + 0.35 \cdot S_{mock} + 0.20 \cdot A_{recent}$$

- $M_w$ = **syllabus-weighted mastery**: Σ over subjects of weight × (mastered + 0.5 × correct-once) / subject total.
- $S_{mock}$ = average of the **last 3 full-mock percentages** (if none, re-weight to $0.65 M_w + 0.35 A_{recent}$ and show "Take a mock to improve accuracy of this score").
- $A_{recent}$ = accuracy over the last 200 answers.
- Labels: < 40 Getting started · 40–64 Building · 65–79 Almost ready · ≥ 80 or ≥ target → Exam ready.

> [!TIP]
> Show the **formula breakdown in a tooltip**. Transparent scores build trust, and opaque "AI readiness" numbers make serious candidates suspicious.

### 7.4 Strict Job-to-Job Isolation (Confirmed Decision)
Every job has **strictly isolated MCQs and strictly isolated progress**:
- Each MCQ belongs to one `exam_id`, enforced in PostgreSQL via composite foreign keys `(mcq_id, exam_id)` so a question from Job A can **never** leak into a session or progress record of Job B.
- Every progress, session, attempt, and rollup stats row is keyed by `(user_id, exam_id)` and tied to `user_exam_enrollments(user_id, exam_id)`.
- Answering questions in PPSC Intelligence Officer **never** alters readiness, coverage, or wrong-pool counts in PSCA PCO, making per-job progress 100% predictable and easy to inspect.
- See [SUPABASE_ISOLATION_SUPERADMIN_SPEC.md §2–§3](./SUPABASE_ISOLATION_SUPERADMIN_SPEC.md) for the full 4-layer isolation architecture.

### 7.5 Spaced review scheduling
On wrong, set `next_review_at = now() + 1 day`. On each correct while recovering: +3d, then +7d, then +14d. Due items get priority in the Wrong and Mix pools (7.2 step 3). The Hub shows "12 due today".

---

## 8. Data Model & Isolation Summary

> [!IMPORTANT]
> **Full SQL & RLS Specification:** Refer to [SUPABASE_ISOLATION_SUPERADMIN_SPEC.md](./SUPABASE_ISOLATION_SUPERADMIN_SPEC.md) as the single source of truth for schema constraints, composite foreign keys (`session_items` replacing `session_answers` / `quiz_attempt_items`), `private` schema helpers, RLS policies, `admin_*` Superadmin User-360 RPCs, MFA (`aal2`) enforcement, and audit logging.

### 8.1 Core Schema Additions (Conceptual Overview)
```sql
-- Which jobs a user is preparing for (enables "My Jobs" + per-job progress)
CREATE TABLE public.user_exam_enrollments (
  user_id      UUID    NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  exam_id      INTEGER NOT NULL REFERENCES public.exams(id)    ON DELETE CASCADE,
  test_date    DATE,
  target_score INTEGER CHECK (target_score BETWEEN 1 AND 100),
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  prepare_defaults JSONB NOT NULL DEFAULT '{}'::jsonb,   -- "remember my settings"
  enrolled_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, exam_id)
);

-- quiz_sessions: replace the mode enum + add user config
ALTER TABLE public.quiz_sessions
  DROP CONSTRAINT IF EXISTS quiz_sessions_mode_check,
  ADD  CONSTRAINT quiz_sessions_mode_check CHECK (mode IN ('prepare','mock_full','mock_mini')),
  ADD COLUMN config JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- {pool:'mix'|'unseen'|'wrong', mix_ratio:0.7, include_bookmarked:bool,
  --  subject_ids:[..], count:20, time_mode:'none'|'relaxed'|'exam'|'speed'|'custom',
  --  pause_on_reveal:true}
  ALTER COLUMN expires_at DROP NOT NULL,          -- untimed prepare sessions
  ADD COLUMN time_limit_seconds INTEGER,          -- NULL = untimed
  ADD COLUMN active_seconds INTEGER NOT NULL DEFAULT 0,  -- thinking time (pause_on_reveal)
  ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','expired','abandoned'));

-- Per-answer log written the moment a Prepare answer is checked (resume + analytics)
CREATE TABLE public.session_answers (
  session_id  UUID   NOT NULL REFERENCES public.quiz_sessions(id) ON DELETE CASCADE,
  mcq_id      BIGINT NOT NULL REFERENCES public.mcqs(id) ON DELETE CASCADE,
  seq_no      INTEGER NOT NULL,
  selected_option CHAR(1),
  is_correct  BOOLEAN,
  confidence  TEXT CHECK (confidence IN ('sure','guess')),  -- P1
  time_spent_ms INTEGER,
  answered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, seq_no)
);

-- user_mcq_progress: add explicit state + mock tracking
ALTER TABLE public.user_mcq_progress
  DROP CONSTRAINT IF EXISTS user_mcq_progress_last_status_check,
  ADD COLUMN state TEXT NOT NULL DEFAULT 'unseen'
      CHECK (state IN ('unseen','correct1','wrong','recovering','mastered')),
  ADD COLUMN seen_in_mock BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN first_seen_at TIMESTAMPTZ;
CREATE INDEX idx_ump_user_exam_state ON public.user_mcq_progress(user_id, exam_id, state);

-- Fast per-job dashboards (updated by RPCs, never computed by scanning in JS)
CREATE TABLE public.user_exam_stats (
  user_id UUID NOT NULL, exam_id INTEGER NOT NULL,
  seen INTEGER DEFAULT 0, mastered INTEGER DEFAULT 0, wrong_pool INTEGER DEFAULT 0,
  answers_total INTEGER DEFAULT 0, answers_correct INTEGER DEFAULT 0,
  study_seconds BIGINT DEFAULT 0, mocks_taken INTEGER DEFAULT 0,
  last_mock_pct NUMERIC(5,1), readiness NUMERIC(5,1),
  updated_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (user_id, exam_id)
);
CREATE TABLE public.user_subject_stats (
  user_id UUID NOT NULL, exam_id INTEGER NOT NULL, subject_id INTEGER NOT NULL,
  seen INTEGER DEFAULT 0, mastered INTEGER DEFAULT 0,
  answers_total INTEGER DEFAULT 0, answers_correct INTEGER DEFAULT 0,
  PRIMARY KEY (user_id, exam_id, subject_id)
);
CREATE TABLE public.user_daily_activity (
  user_id UUID NOT NULL, exam_id INTEGER NOT NULL, day DATE NOT NULL,
  answers INTEGER DEFAULT 0, correct INTEGER DEFAULT 0, seconds INTEGER DEFAULT 0,
  PRIMARY KEY (user_id, exam_id, day)
);

-- MCQ explanation split into "Why" and "Extra info"
ALTER TABLE public.mcqs
  ADD COLUMN explanation_why_md   TEXT NOT NULL DEFAULT '',
  ADD COLUMN explanation_extra_md TEXT NOT NULL DEFAULT '';
-- ETL: copy existing explanation_md -> explanation_why_md; extra filled over time
```
All new tables: **RLS enabled**, owner-only policies (`auth.uid() = user_id`), writes **only through SECURITY DEFINER RPCs**.

### 8.2 RPCs (replace and extend the blueprint's four)

| RPC | Purpose | Key behaviour |
|---|---|---|
| `get_prepare_pool_counts(exam_id, subject_ids[])` | Live counts on the setup screen | One indexed `GROUP BY state` |
| `create_prepare_session(exam_id, config)` | Selection algorithm 7.2 | Returns questions **without** answers |
| `check_prepare_answer(session_id, seq_no, option, time_ms, confidence)` | **Instant reveal** | Validates ownership + not already answered. Writes `session_answers`. Updates `user_mcq_progress` state + stats. **Returns correct option + Why + Extra info.** Answers stay protected from bulk scraping because they arrive one at a time, only after an answer, and are rate-limited. |
| `finish_prepare_session(session_id)` | Summary | Totals, newly mastered, added to wrong |
| `create_mock_session(exam_id, kind)` | Full or mini mock | Syllabus allocation, freshness priority, `expires_at` |
| `save_mock_draft(session_id, answers_json)` | Autosave | Rejected after `expires_at` |
| `submit_mock_session(session_id, answers_json)` | Grade atomically | Blueprint logic + negative marking + stats update. Then a review payload with answers + explanations |
| `get_job_progress(exam_id)` | Progress page | Reads the stats tables. No scans. |
| cron `expire_stale_sessions()` | Auto-submit mocks past `expires_at`, mark idle prepare sessions abandoned | `pg_cron` every minute |

---

## 9. Visual and Interaction Design System

> [!IMPORTANT]
> **Full Aesthetic & Typography Spec:** Section 9.2 has been superseded by our bespoke **"Kashi & Kaghaz"** design language in [UI_UX_DESIGN_LANGUAGE.md](./UI_UX_DESIGN_LANGUAGE.md) — dropping generic SaaS fonts (`Inter`, `JetBrains Mono`) and slate/emerald palettes in favor of **Rozha One**, **Literata**, **Atkinson Hyperlegible Next**, **Martian Mono**, **Gulzar**, warm parchment (`Kaghaz`) / lantern-night (`Lalten`) surfaces, OMR bubbles, and bilingual examiner stamps.

### 9.1 Principles
1. **Calm focus:** sessions use a single column with no nav and one primary action.
2. **Feedback is the hero:** the explanation block (Examiner's Margin Note + Stamp) is the most carefully designed component in the product.
3. **Thumb-first:** primary actions sit in the bottom 40% of the screen. Tap targets are ≥ 48 px (56 px on OMR option rows).
4. **Honest data:** every number explains itself on tap.

### 9.2 Summary of "Kashi & Kaghaz" Tokens (see `UI_UX_DESIGN_LANGUAGE.md` for full CSS)

| Role | Kaghaz (Light) | Lalten (Dark) | Typography / Notes |
|---|---|---|---|
| Canvas / Sheet | `#F3EBDD` / `#FBF7EF` | `#0F1716` / `#16211F` | Paper grain + ruled exam sheet with red margin |
| Primary / Soft Ink | `#1A1814` / `#5B544A` | `#EFE6D4` / `#A79C88` | **Display:** `Rozha One` · **Stems/Notes:** `Literata` |
| Action (Lapis) | `#1D3B8B` | `#8FA8F0` | **UI & Options:** `Atkinson Hyperlegible Next` |
| Sharp Accent (Turmeric) | `#E0A00F` (`#8A5A00` text) | `#F2B53A` | **Numbers/Timers:** `Martian Mono` (`tabular-nums`) |
| Correct (Sabz) / Wrong (Sindoor) | `#256B43` / `#B8322A` | `#5CC28A` / `#F0766A` | **Urdu:** `Gulzar` (`dir="rtl"`, line-height `2.2`) |

### 9.3 Key components
`JobCard`, `JobSwitcher`, `PoolSelector` (radio cards with live counts), `CountChips`, `TimePresetChips`, `SessionTopBar` (progress + timer + bookmark), `OptionButton` (states: idle / selected / correct / wrong / disabled-correct / muted), `ExplanationPanel` (Why + Extra + actions), `QuestionPalette`, `ResultRing`, `SubjectBar`, `ReviewFilterTabs`, `ReadinessRing`, `CoverageStackBar`, `ActivityHeatmap`, `EmptyState`.

### 9.4 Accessibility (WCAG 2.2 AA)
- Contrast ≥ 4.5:1 for text. Status is never shown by color alone.
- Options are real `<button>`s in a `radiogroup`. Feedback is announced with `aria-live="polite"` ("Incorrect. Correct answer: C, Quaid-e-Azam").
- Timer: announce only at 10, 5, and 1 minute (no constant live-region noise).
- Full keyboard support. Visible focus rings. Zoom to 200% without horizontal scroll.

### 9.5 Performance budgets (budget Android, 4G)
- LCP < 2.5 s, INP < 200 ms, CLS < 0.1 on a Moto G-class device.
- Route JS ≤ 170 KB gzip for session screens. Charts are lazy-loaded only on Progress.
- Next question renders in **< 100 ms** (prefetch the next 3 questions). Answer check round trip < 300 ms p75 (show the selected state optimistically, then reveal).
- Offline: queue `check_prepare_answer` calls in IndexedDB and replay them. Show a small "Offline, answers will sync" pill.

---

## 10. Business Model (hypotheses to validate)

| Plan | Includes | Price hypothesis (PKR) |
|---|---|---|
| **Free** | 1 job · 30 Prepare MCQs/day · 1 Full Mock per job · full explanations · basic progress | 0 |
| **Job Pass** | 1 job, unlimited Prepare + Mocks, full Progress, valid until the test date (max 6 months) | 999–1,499 one-time |
| **All Access** | All jobs, everything, monthly | 499–799 / month |

- One-time **Job Pass** suits the market (people prepare *for* a dated test, and wallets don't auto-renew well). **Test both** with fake-door pricing before building payments.
- Payments: **Safepay or PayFast** (JazzCash, Easypaisa, cards, Raast). Grant access through **server webhooks only**.
- **Never paywall explanations** on questions the user has answered. Explanations are our trust signal.

---

## 11. Success Metrics

| Stage | Metric | Launch target (hypothesis) |
|---|---|---|
| Activation | Signup → first answered MCQ within 10 min | ≥ 70% |
| Activation | Signup → first completed Prepare session (day 1) | ≥ 50% |
| Engagement | Avg MCQs answered per active user per week | ≥ 150 |
| Learning | % of Wrong-pool MCQs reaching Mastered within 14 days | ≥ 40% |
| Mock | Mock start → submit completion | ≥ 75% |
| Retention | D7 / D30 retention | ≥ 30% / ≥ 15% |
| Quality | Reports per 1,000 answers; median fix time | < 2 ; < 72 h |
| Revenue | Free → paid conversion (30 days) | 3–5% |

**Event tracking (PostHog):** `job_enrolled`, `prepare_setup_viewed`, `prepare_started{pool,count,time_mode}`, `answer_checked{correct,ms}`, `explanation_expanded`, `prepare_finished`, `mock_started{kind}`, `mock_submitted{score,auto}`, `review_filter_used`, `progress_viewed`, `mcq_reported`, `paywall_viewed`, `purchase_completed`.

---

## 12. Corrections to the Prototype Docs

| # | Prototype doc says | This research says | Why |
|---|---|---|---|
| 1 | Next.js **15**, `middleware.ts` | Repo has **Next.js 16.5**. `middleware` is **deprecated and renamed to `proxy`** (`src/proxy.ts`) | Confirmed in `node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md` |
| 2 | Modes: `syllabus_mock / subject_drill / mistake_review / custom_quiz` | Modes: **`prepare` / `mock_full` / `mock_mini`** + `config` JSON (pool, count, time) | Matches the user's mental model: Prepare vs Mock |
| 3 | `/study` browse bank is the main study screen | **Prepare sessions** are the main loop. The bank is secondary (`/jobs/[slug]/bank`) | Retrieval practice > browsing |
| 4 | No user time selection | Time presets based on official pace + custom + untimed + pause-on-reveal | User requirement + better pace data |
| 5 | Wrong = `last_status = 'wrong'` | Wrong pool = **wrong and not cleared by 2 consecutive corrects** (5-state machine) | Stops "one lucky guess" from hiding weak items |
| 6 | No enrollment concept | `user_exam_enrollments` for **My Jobs** + per-job test date/target | Required for separate per-job progress |
| 7 | Readiness ring undefined | Transparent weighted formula (7.3) | Trust |
| 8 | Practice answers saved only at submit | **Each Prepare answer saved immediately** through `check_prepare_answer` | Mobile drop-offs, resume, protecting answers from scraping |
| 9 | Dark theme default | **System default** + toggle | Daylight readability on budget screens |
| 10 | Single `explanation_md` | `explanation_why_md` + `explanation_extra_md` | User asked for "reason why **or** additional info" under each MCQ |
| 11 | Brand "IntelPrep PK" | Needs a multi-job brand | Positioning |
| 12 | Progress computed by RPC on demand | Rollup stats tables updated on each answer | Instant per-job dashboards at scale |

Everything else in the blueprint stays: Supabase Auth, RLS, anti-cheat mocks, Zod, sanitized Markdown, rate limits, the ETL plan, and the admin CMS.

---

## 13. Validation Plan (before full build)

1. **5 days: interviews.** 10 candidates (5 PPSC, 5 PSCA; mix of first-timers and repeaters). Questions: how they prepare today, which apps they use, how they handle mistakes, how many jobs they target, willingness to pay, and preferred payment method.
2. **3 days: clickable prototype test** (Figma or Stitch) of 5 screens: Job pick → Prepare setup → Question with feedback → Mock review → Progress. Tasks: "Practice 20 of your wrong MCQs in 15 minutes" and "Find your weakest subject for PSCA". Success = ≥ 80% complete each task without help.
3. **Fake-door pricing** on the landing page: Job Pass vs Monthly, measuring click-through.
4. Decide the **open questions** below.

---

## 14. MVP Scope and Roadmap

| Phase | Scope | Exit criteria |
|---|---|---|
| **M1: Foundation (wk 1–2)** | Scaffold on Next 16 (`proxy.ts`), Supabase Auth, schema + deltas (Section 8), RLS, ETL of 3,375 MCQs | RLS tests pass. Counts match (2,154 + 1,221). |
| **M2: Prepare loop (wk 3–4)** | Job pick + My Jobs, Prepare setup (pools, count, time), question + instant feedback, summary, resume | A user completes Unseen → Wrong → Mix sessions. Answers persist across reloads. |
| **M3: Mock (wk 5–6)** | Lobby, full + mini mock runner, autosave, auto-submit, result + filtered review | No answers in network payload before submit. Auto-submit works with the tab closed. |
| **M4: Progress (wk 7)** | Per-job progress page, readiness, subject table, mock trend, heatmap | Numbers reconcile with raw answers in SQL checks |
| **M5: Launch (wk 8)** | Public SEO pages, report MCQ + admin queue, analytics, rate limits, Playwright E2E | Lighthouse ≥ 90 mobile. E2E green. |
| **P1 (post-launch)** | Confidence tap, reveal-at-end, notes, reminders, payments | |

---

## 15. Open Questions (need your decision)

1. **Brand name and domain** for a multi-job product? (e.g., *JobPrep PK*, *Tayyari*, *Imtihan*)
2. **Mix default ratio:** 70% Unseen / 30% Wrong OK?
3. **Mock answer changes:** allow changing answers until submit (real exam style, recommended), or lock after selecting?
4. **Free plan limits:** 30 MCQs/day + 1 mock per job, or more generous at launch to build users?
5. **Which jobs come next** after PPSC IO and PSCA PCO (FPSC ASI? PPSC Lecturer? NTS)? This decides content priorities.

---

## 16. Sources

**Learning science**
- Dunlosky, J. et al. (2013). *Improving Students' Learning With Effective Learning Techniques.* Psychological Science in the Public Interest, 14(1).
- Roediger, H. L. & Karpicke, J. D. (2006). *Test-Enhanced Learning.* Psychological Science, 17(3).
- Butler, A. C., Karpicke, J. D. & Roediger, H. L. (2007). *The effect of type and timing of feedback on learning from multiple-choice tests.* J. Exp. Psych: Applied, 13(4).
- Butler, A. C. & Roediger, H. L. (2008). *Feedback enhances the positive effects and reduces the negative effects of multiple-choice testing.* Memory & Cognition, 36(3).
- Butler, A. C., Godbole, N. & Marsh, E. J. (2013). *Explanation feedback is better than correct answer feedback for promoting transfer of learning.* J. Educational Psychology, 105(2).
- Cepeda, N. J. et al. (2006). *Distributed practice in verbal recall tasks: A review and quantitative synthesis.* Psychological Bulletin, 132(3).
- Rohrer, D. & Taylor, K. (2007). *The shuffling of mathematics problems improves learning.* Instructional Science, 35.
- Butterfield, B. & Metcalfe, J. (2001). *Errors committed with high confidence are hypercorrected.* J. Exp. Psych: LMC, 27(6).

**Competitors and benchmarks**
- UWorld QBank "Create Test" (Unused / Incorrect / Marked / Omitted; Tutor vs Timed): uworld.com
- Testbook, Oliveboard, Adda247 mock analysis features: testbook.com, oliveboard.in, adda247.com
- Pakistan: testpointpk.com, pakmcqs.com, testmarkaz.com, examtonight.com, prepbeepakistan.com, ilmkidunya.com

**Market and infrastructure**
- Pakistan Telecommunication Authority telecom indicators (broadband and cellular subscribers, device share): pta.gov.pk
- Payment aggregators: getsafepay.com (Safepay), gopayfast.com (PayFast)
- Next.js 16 `proxy` convention: `node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md`

> [!NOTE]
> Market figures are approximate and come from public summaries of PTA and industry data (2024–2025). Re-check the latest PTA indicators before using them in investor material.
