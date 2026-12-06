# UI/UX Design Language: "Kashi & Kaghaz"

> **Version:** 1.0 · **Date:** 6 Dec 2026 · **Stack:** Next.js 16 · Tailwind CSS v4 · `next/font/google` · Motion (`motion/react`) · Radix/shadcn primitives (**restyled, never default**)
> **Read with:** [PRODUCT_RESEARCH_UX_SPEC.md](./PRODUCT_RESEARCH_UX_SPEC.md) (flows & interactions) · [SUPABASE_ISOLATION_SUPERADMIN_SPEC.md](./SUPABASE_ISOLATION_SUPERADMIN_SPEC.md) (backend & roles)
> **Authority:** Single source of truth for typography, colors, surfaces, custom marks, and motion. Generic SaaS fonts (`Inter`, `JetBrains Mono`, `Space Grotesk`) and slate/emerald palettes are banned.
> **Emoji in the product spec's wireframes are placeholders.** The final UI uses the custom marks in §7.

---

## 1. The Concept

**Kashi** (کاشی) is the glazed tile-work of Lahore's Wazir Khan Mosque: lapis, turquoise, turmeric-ochre, and geometric stars.
**Kaghaz** (کاغذ) is paper: the exam answer sheet, the admit card, the gazette that announces the result.

Every Pakistani job candidate knows these objects: the **admit card** with a roll number, the **OMR sheet** where you fill a bubble, the **rubber stamp** on official papers, the **newspaper job ad**, the late-night **lantern-lit** study session. We build the interface out of these memories instead of generic SaaS cards.

> **One-line brief:** *"A beautifully printed exam paper laid on a tiled Lahori floor, stamped by a strict but kind examiner."*

| Feeling we want | Feeling we avoid |
|---|---|
| Serious, official, trustworthy (like a gazette) | Toy-like gamified app |
| Warm, local, proud (Lahori craft) | Generic Silicon Valley SaaS |
| Calm focus during tests | Neon dashboards, purple gradients |
| Small moments of delight (stamp, bubble fill) | Confetti everywhere |

### 1.1 Two themes, two moods
| Theme | Name | Mood | Default |
|---|---|---|---|
| Light | **Kaghaz** (Paper) | Warm parchment exam paper, lapis ink, turmeric highlights | Follows system |
| Dark | **Lalten** (Lantern) | Deep ink-green night, lantern-amber glow, parchment text | Follows system |

Users can override this in Profile. The mock runner keeps the user's theme (no forced dark).

---

## 2. Design Principles

1. **Paper first:** surfaces feel like printed paper (grain, ruled lines, margins), not glass or plastic.
2. **Ink is precious:** a **dominant** palette (paper and ink, about 85%) with **one sharp accent** (turmeric, about 8%) and lapis for action. No evenly spread rainbow.
3. **Every state is a physical act:** selecting is *filling a bubble*, feedback is a *stamp*, an explanation is the *examiner's margin note*, a job is an *admit card*.
4. **Calm in the exam hall:** session screens strip away all decoration except a faint grain. Motion is minimal while the clock runs.
5. **One orchestrated moment per page:** a single staggered page-load reveal, not scattered animations.
6. **Legible above all:** fonts and colors are chosen for **budget Android screens in daylight** and checked against WCAG AA (§3.3).

---

## 3. Color

### 3.1 Palette (named after the craft)
| Token | Name | Kaghaz (light) | Lalten (dark) | Use |
|---|---|---|---|---|
| `--paper` | Kaghaz | `#F3EBDD` | `#0F1716` | App canvas |
| `--paper-raised` | Sheet | `#FBF7EF` | `#16211F` | Cards, question sheet |
| `--paper-sunk` | Fold | `#EADFCC` | `#0A1110` | Wells, inputs, palette grid |
| `--rule` | Ruled line | `#D9CDB8` | `#263432` | Borders, ruled lines |
| `--ink` | Siyahi | `#1A1814` | `#EFE6D4` | Primary text |
| `--ink-soft` | Faded ink | `#5B544A` | `#A79C88` | Secondary text |
| `--lapis` | Lajward | `#1D3B8B` | `#8FA8F0` | Primary action, links, selected bubble |
| `--on-lapis` | | `#FFFFFF` | `#0F1716` | Text on lapis |
| `--turmeric` | Haldi | `#E0A00F` | `#F2B53A` | **The sharp accent:** highlights, timer, marked-for-review, active tab underline |
| `--turmeric-ink` | | `#8A5A00` | `#F2B53A` | Turmeric as **text** (passes AA) |
| `--firoza` | Firoza tile | `#13877C` | `#3FC1B3` | Decorative tile pattern, charts, secondary data |
| `--sabz` | Sabz (correct) | `#256B43` | `#5CC28A` | Correct stamp, correct option |
| `--sindoor` | Sindoor (wrong) | `#B8322A` | `#F0766A` | Wrong stamp, your wrong option |
| `--margin` | Margin rule | `#C9504A` @ 45% | `#F0766A` @ 30% | Red margin line on question sheet |

### 3.2 Proportion rule
```text
Paper & sheet ███████████████████████████████████████ ~70%
Ink (text)    ████████████                             ~15%
Lapis         ████                                      ~6%   actions only
Turmeric      ███                                       ~5%   ONE accent per view
Sabz/Sindoor  ██                                        ~4%   feedback only
```
Turmeric is the accent that **cuts through**: the running timer, the "Recommended" tag, the active tab, the "marked" bubble. If two things on a screen are turmeric, one of them is wrong.

### 3.3 Contrast (computed, WCAG 2.2)
| Pair | Ratio | Result |
|---|---|---|
| Ink on Paper (light) | **14.97** | AAA |
| Faded ink on Paper | **6.31** | AA |
| Lapis on Paper | **8.65** | AAA |
| White on Lapis | **10.24** | AAA |
| Ink on Turmeric fill | **7.77** | AAA |
| Turmeric-ink text on Paper | **5.01** | AA |
| Sabz on Sheet / Paper | **6.02 / 5.44** | AA |
| Sindoor on Sheet / Paper | **5.57 / 5.03** | AA |
| Parchment on Lalten | **14.67** | AAA |
| Faded ink on Lalten | **6.72** | AA |
| Lapis-light on Lalten | **7.82** | AAA |
| Lantern turmeric on Lalten | **9.91** | AAA |
| Sabz / Sindoor on Lalten sheet | **7.50 / 5.90** | AA |

> [!IMPORTANT]
> Raw `--turmeric` (`#E0A00F`) must **never** be used as text on paper (it fails contrast). Use it as a fill with ink text, or use `--turmeric-ink`.

### 3.4 CSS variables (source of truth)
```css
/* src/app/theme.css */
:root, [data-theme="kaghaz"] {
  color-scheme: light;
  --paper:#F3EBDD; --paper-raised:#FBF7EF; --paper-sunk:#EADFCC; --rule:#D9CDB8;
  --ink:#1A1814; --ink-soft:#5B544A;
  --lapis:#1D3B8B; --on-lapis:#FFFFFF;
  --turmeric:#E0A00F; --turmeric-ink:#8A5A00;
  --firoza:#13877C; --sabz:#256B43; --sindoor:#B8322A;
  --margin: color-mix(in oklab, #C9504A 45%, transparent);
  --glow: radial-gradient(1200px 600px at 8% -10%, color-mix(in oklab, var(--lapis) 10%, transparent), transparent 60%),
          radial-gradient(900px 500px at 110% 10%, color-mix(in oklab, var(--turmeric) 12%, transparent), transparent 60%);
  --shadow-sheet: 0 1px 0 var(--rule), 0 12px 24px -16px rgb(60 40 10 / .25);
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="kaghaz"]) { /* same as Lalten below */ } }
[data-theme="lalten"] {
  color-scheme: dark;
  --paper:#0F1716; --paper-raised:#16211F; --paper-sunk:#0A1110; --rule:#263432;
  --ink:#EFE6D4; --ink-soft:#A79C88;
  --lapis:#8FA8F0; --on-lapis:#0F1716;
  --turmeric:#F2B53A; --turmeric-ink:#F2B53A;
  --firoza:#3FC1B3; --sabz:#5CC28A; --sindoor:#F0766A;
  --margin: color-mix(in oklab, #F0766A 30%, transparent);
  --glow: radial-gradient(700px 420px at 85% -5%, color-mix(in oklab, var(--turmeric) 16%, transparent), transparent 65%), /* the lantern */
          radial-gradient(900px 600px at -10% 110%, color-mix(in oklab, var(--firoza) 10%, transparent), transparent 60%);
  --shadow-sheet: 0 0 0 1px var(--rule), 0 18px 40px -24px rgb(0 0 0 / .7);
}
```
> Implementation note: duplicate the Lalten block inside the `prefers-color-scheme: dark` media query (or generate both from one source with a small build script). The theme toggle sets `data-theme` on `<html>` before paint, using an inline script that reads `localStorage`, to avoid a flash.

### 3.5 Tailwind v4 mapping
```css
/* src/app/globals.css */
@import "tailwindcss";
@import "./theme.css";

@theme inline {
  --color-paper: var(--paper);
  --color-sheet: var(--paper-raised);
  --color-sunk: var(--paper-sunk);
  --color-rule: var(--rule);
  --color-ink: var(--ink);
  --color-ink-soft: var(--ink-soft);
  --color-lapis: var(--lapis);
  --color-on-lapis: var(--on-lapis);
  --color-turmeric: var(--turmeric);
  --color-turmeric-ink: var(--turmeric-ink);
  --color-firoza: var(--firoza);
  --color-sabz: var(--sabz);
  --color-sindoor: var(--sindoor);

  --font-display: var(--font-rozha);
  --font-read: var(--font-literata);
  --font-ui: var(--font-atkinson);
  --font-mono: var(--font-martian);
  --font-urdu: var(--font-gulzar);

  --radius-sheet: 6px;     /* paper has crisp, barely rounded corners */
  --radius-bubble: 9999px;
  --ease-ink: cubic-bezier(.2,.7,.2,1);
  --ease-stamp: cubic-bezier(.34,1.56,.64,1);
}
```
Use `bg-paper text-ink`, `bg-sheet`, `border-rule`, `text-lapis`, `font-display`, and so on. **Never use raw hex values in components.**

---

## 4. Typography

### 4.1 The type system (all free on Google Fonts, all verified in `next/font` data in this repo)

| Role | Font | Why this font (and not the usual one) |
|---|---|---|
| **Display** (headings ≥ 28 px, scores, result numbers) | **Rozha One** | A high-contrast, Didone-style serif from Indian Type Foundry, with South Asian roots. It looks like **Urdu/English newspaper mastheads and gazette headlines**. It instantly feels "official result announcement" rather than tech startup. |
| **Reading** (question stems, explanations, guides) | **Literata** (variable, `opsz` + `wght`) | Built for long on-screen reading (Google Play Books). Its optical-size axis keeps 16 px stems crisp on low-DPI screens. A serif stem makes each MCQ feel like a **printed exam paper**. |
| **UI & options** (buttons, labels, **MCQ options**, nav) | **Atkinson Hyperlegible Next** (variable) | Designed by the Braille Institute so that **similar characters never look alike** (l / I / 1, O / 0, rn / m). In an MCQ, misreading one character can cost a mark. This is a functional choice with a story, not decoration. |
| **Numbers** (timer, roll number, scores, stats, admin data) | **Martian Mono** (variable `wdth` + `wght`) | Brutalist and wide, like **numbers printed on admit cards and ticket stubs**. Fixed-width digits stop the timer from jittering. The width axis lets the timer go wide and the tables go condensed. |
| **Urdu** | **Gulzar** (fallback **Noto Nastaliq Urdu**) | A contemporary Nastaliq **made for text sizes**, commissioned by Google Fonts. Its Latin companion was drawn to match its texture, so bilingual lines sit together harmoniously. |

> [!NOTE]
> **Banned for this product:** Inter, Roboto, Arial, system-ui stacks, Space Grotesk, Poppins, Montserrat, Plus Jakarta Sans, JetBrains Mono, Playfair Display. They are fine fonts, but they are the "default AI look" we are deliberately avoiding.

### 4.2 Loading (Next.js 16, `next/font/google`)
```ts
// src/app/fonts.ts
import { Rozha_One, Literata, Atkinson_Hyperlegible_Next, Martian_Mono, Gulzar } from "next/font/google";

export const rozha = Rozha_One({ weight: "400", subsets: ["latin"], display: "swap", variable: "--font-rozha" });
export const literata = Literata({ subsets: ["latin"], axes: ["opsz"], display: "swap", variable: "--font-literata" });
export const atkinson = Atkinson_Hyperlegible_Next({ subsets: ["latin"], display: "swap", variable: "--font-atkinson" });
export const martian = Martian_Mono({ subsets: ["latin"], axes: ["wdth"], display: "swap", variable: "--font-martian" });
// Urdu is heavy, so only preload it on routes/users that show Urdu
export const gulzar = Gulzar({ weight: "400", subsets: ["arabic"], display: "swap", preload: false, variable: "--font-gulzar" });
```
```tsx
// src/app/layout.tsx
<html lang="en" className={`${rozha.variable} ${literata.variable} ${atkinson.variable} ${martian.variable} ${gulzar.variable}`}>
  <body className="font-ui bg-paper text-ink antialiased">…</body>
</html>
```
**Font budget:** keep Latin woff2 at **≤ 170 KB total** (subset `latin` only). If the budget is exceeded, drop Literata first (stems fall back to Atkinson). Gulzar loads only when Urdu is shown.

### 4.3 Type scale (fluid, mobile-first)
| Token | Font | Size (360 px → 1440 px) | Line height | Use |
|---|---|---|---|---|
| `display-xl` | Rozha One | `clamp(2.75rem, 7vw, 5.5rem)` | 0.95 | Landing headline, result score |
| `display-l` | Rozha One | `clamp(2rem, 4.5vw, 3.25rem)` | 1.0 | Page titles ("Prepare", "Result Card") |
| `display-m` | Rozha One | `1.75rem` | 1.1 | Card titles, job name on admit card |
| `stem` | Literata 450, `opsz` auto | `1.0625rem` (17 px) → `1.1875rem` | 1.6 | **MCQ question text** (never below 17 px on mobile) |
| `read` | Literata 400 | `1rem` | 1.7 | Explanations, guides |
| `option` | Atkinson Next 500 | `1rem` (16 px) | 1.45 | MCQ options |
| `ui` | Atkinson Next 500/700 | `0.9375rem` | 1.4 | Buttons, labels |
| `caption` | Atkinson Next 600, `+0.06em`, UPPERCASE | `0.75rem` | 1.3 | Section labels ("WHY", "EXTRA INFO") |
| `num-xl` | Martian Mono 700, `wdth 112` | `2rem` | 1 | Timer |
| `num` | Martian Mono 500, `wdth 87` | `0.875rem` | 1.3 | Stats, tables, roll numbers |
| `urdu` | Gulzar | `1.25rem` | **2.2** | Urdu stems (`dir="rtl"`, `lang="ur"`) |

**Details that show craft:**
- `font-variant-numeric: tabular-nums slashed-zero` on all Martian numbers.
- `text-wrap: balance` on display headings. `text-wrap: pretty` on stems and explanations (no orphan words).
- `hanging-punctuation: first` on explanations, for real typesetting.
- Rozha One is **only** used at 28 px and above. Never use it for body or buttons.

---

## 5. Backgrounds and Atmosphere

Layer from back to front: **canvas color, then glow, then tile pattern, then paper grain, then content.**

### 5.1 Girih tile pattern (Kashi)
An eight-pointed star (*khatam*) lattice from Mughal tile-work, at **3–5% opacity** on the canvas, **never** behind reading text.
```css
.bg-kashi {
  background-color: var(--paper);
  background-image:
    var(--glow),
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='56' height='56' viewBox='0 0 56 56'%3E%3Cg fill='none' stroke='%2313877C' stroke-opacity='.10' stroke-width='1'%3E%3Cpath d='M14 14h28v28H14z'/%3E%3Cpath d='M28 8.2 47.8 28 28 47.8 8.2 28z'/%3E%3Ccircle cx='28' cy='28' r='5'/%3E%3Cpath d='M0 0l8.2 8.2M56 0l-8.2 8.2M0 56l8.2-8.2M56 56l-8.2-8.2'/%3E%3C/g%3E%3C/svg%3E");
  background-size: auto, auto, 56px 56px;
  background-attachment: fixed, fixed, scroll;
}
[data-theme="lalten"] .bg-kashi { /* swap stroke to %233FC1B3 with stroke-opacity .07 */ }
```

### 5.2 Paper grain
```css
.grain::after {
  content:""; position:fixed; inset:0; pointer-events:none; z-index:50;
  opacity:.06; mix-blend-mode:multiply;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .55 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
}
[data-theme="lalten"] .grain::after { mix-blend-mode:screen; opacity:.04; }
```

### 5.3 The question sheet (ruled paper with a red margin)
```css
.sheet {
  background:
    linear-gradient(to right, transparent 2.75rem, var(--margin) 2.75rem, var(--margin) calc(2.75rem + 1.5px), transparent 0), /* margin line */
    repeating-linear-gradient(to bottom, transparent 0 calc(1.6em - 1px), color-mix(in oklab, var(--rule) 55%, transparent) calc(1.6em - 1px) 1.6em),
    var(--paper-raised);
  border-radius: var(--radius-sheet);
  box-shadow: var(--shadow-sheet);
  padding-left: 3.5rem;            /* question number lives in the margin */
}
```
Ruled lines appear **only** on the question sheet and the Progress ledger, never everywhere.

### 5.4 Where each layer appears
| Screen | Glow | Kashi pattern | Grain | Ruled sheet |
|---|:-:|:-:|:-:|:-:|
| Landing, Job Hub, My Jobs | ✅ | ✅ | ✅ | — |
| Prepare setup, Progress | ✅ | faint | ✅ | ledger only |
| Prepare question, Mock runner | — | — | ✅ (subtle) | ✅ |
| Result card / review | ✅ | border only | ✅ | ✅ |
| Admin | — | — | — | table rules |

---

## 6. Signature Components

### 6.1 OMR bubble option (the MCQ option)
Each option is a full-width row. On the left sits an **OMR bubble** with the letter. Selecting it **fills the bubble with ink** from the center, like a pencil filling an answer sheet.

```text
 ( A )  Liaquat Ali Khan                  idle: hollow bubble, letter in ink-soft
 ( ● )  Khawaja Nazimuddin                selected: bubble ink-filled (lapis), letter reversed
```
| State | Bubble | Row | Label |
|---|---|---|---|
| Idle | 1.5 px ink-soft ring | sheet | — |
| Hover / focus | ring → lapis, row tint 4% lapis | | — |
| Selected (Mock) | **filled lapis**, letter `--on-lapis` | 1 px lapis border | — |
| Correct (reveal) | filled **sabz** + ✓ glyph | sabz 8% tint, left 3 px sabz bar | "Correct" (caption) |
| Your wrong pick | filled **sindoor** + ✗ glyph | sindoor 8% tint | "Your answer" |
| Other options after reveal | ring at 40% | text at 70% opacity | — |
| Marked (palette) | turmeric ring | | — |

```css
.bubble { position:relative; inline-size:2rem; block-size:2rem; border-radius:999px;
  border:1.5px solid var(--ink-soft); display:grid; place-items:center;
  font: 700 .875rem/1 var(--font-martian); color: var(--ink-soft); }
.bubble::after { content:""; position:absolute; inset:2px; border-radius:inherit;
  background: var(--fill, var(--lapis)); transform: scale(0); transition: transform 180ms var(--ease-ink); }
[aria-checked="true"] .bubble::after { transform: scale(1); }
[aria-checked="true"] .bubble { color: var(--on-lapis); border-color: var(--fill, var(--lapis)); }
.bubble > span { position:relative; z-index:1; }
```
Tap targets ≥ 56 px tall. On Android, `navigator.vibrate?.(8)` gives a tiny "pencil tap" haptic on select (off if the user disables haptics).

### 6.2 Examiner's stamp (instant feedback in Prepare, result marks in Review)
When an answer is revealed, a **rubber stamp** lands at the top-right of the question sheet, rotated −6°, with an ink-bleed edge:

```text
   ╔═══════════════╗           ╔═══════════════╗
   ║  ✓  CORRECT   ║  (sabz)   ║  ✗  GHALAT    ║  (sindoor)
   ║     درست      ║           ║     غلط       ║
   ╚═══════════════╝           ╚═══════════════╝
```
- Bilingual: English word in Atkinson 800 uppercase with wide tracking, plus the Urdu word in Gulzar. Double border. A slightly rough mask (an SVG `feTurbulence` displacement) makes it feel inked, not vector-perfect.
- Animation: §8.2 `stamp-in`. This is the product's **signature delight moment**.
- In Mock review the stamps are small (inline, beside the question number) and **don't animate** (dozens on one page).

### 6.3 Margin note (the "Why" and "Extra info" explanation)
The explanation looks like **the examiner's note in the margin**: a turmeric vertical rule, a slightly sunk paper tone, and labels as small caps.
```text
┃ WHY · وجہ
┃ Quaid-e-Azam took oath as the first Governor-General on
┃ 15 August 1947 and served until his death in 1948.
┃
┃ EXTRA INFO · مزید
┃ Khawaja Nazimuddin became the 2nd Governor-General (1948–51).
┃ ─────────────────────────────────────────────
┃  ⚑ Report    ✎ Note    ⌑ Bookmark
```
- Background: `--paper-sunk`. Left rule: 3 px `--turmeric`. Text: Literata `read`.
- "Why" is always open. "Extra info" collapses when longer than 4 lines, with a "Read more" link styled as a dotted underline.
- It enters 120 ms after the stamp (§8.2), sliding down 8 px and fading in.

### 6.4 Admit-card job card (My Jobs, Job picker, Landing)
```text
┌───────────────────────────────────────┬──────────┐
│ PUNJAB PUBLIC SERVICE COMMISSION      │  ◉ seal  │
│ Intelligence Officer                  │   62%    │
│ BS-16 · 100 MCQs · 90 min · −0.25     │ readiness│
│                                       │          │
│ ROLL Nº  PPSC-IO-00427                ├╌╌╌╌╌╌╌╌╌╌┤ ← perforation
│ Test in 41 days        742 / 2,154    │ CONTINUE │
└───────────────────────────────────────┴──────────┘
```
- The right stub is separated by a **perforated edge**: a CSS `radial-gradient` mask cuts semicircle notches top and bottom, plus a dashed rule.
- The roll number is the user's per-job sequence number, set in Martian Mono `wdth 87`. It's a playful touch of personal identity, and it's not secret.
- An agency color tag (thin top border): PPSC = lapis, PSCA = firoza, FPSC = sabz, NTS = turmeric.
- Hover/tap: the card lifts 2 px and the stub slides 4 px right, "tearing" slightly.

### 6.5 Wax seal readiness (Job Hub, Progress)
A circular **seal** (scalloped SVG edge) instead of a generic donut chart. The ring fills in turmeric as readiness grows. The center shows the number in Rozha One, with a label underneath ("Building", "Almost ready", …). At **Exam ready**, the seal turns lapis with an embossed star (*khatam*). That milestone moment gets a one-time animation (§8.3).

### 6.6 Kashi tile heatmap (activity)
A 12-week × 7-day grid of **tiny tiles**, each a rounded square with a subtle 8-point-star inset at higher levels. Levels: `--paper-sunk` → firoza 25% → 50% → 75% → firoza 100% with a turmeric center dot for streak days. It reads like a tiled floor being laid as you study.

### 6.7 Ledger (Progress subject table, admin tables)
Ruled rows, no zebra stripes, numbers in Martian Mono right-aligned, subject names in Atkinson. Each bar is an **ink-fill bar** (a 4 px tall line that fills like ink soaking in) rather than a fat rounded pill. The weakest subject row gets a turmeric left tick and a "Practice" text-button.

### 6.8 Invigilator clock (timer)
Martian Mono `num-xl`, `wdth 112`, inside a pill shaped like a ticket stub.
- Normal: ink on sheet.
- Under 10 min: turmeric fill with ink text.
- Under 2 min: sindoor text with a 1 s opacity pulse (disabled under reduced motion).
- Prepare with "pause while reading" on: when paused, the clock shows a small ⏸ glyph and drops to 50% opacity.

### 6.9 OMR palette (Mock question navigator)
A **10 × 10 grid of bubbles numbered 1–100**, like the real answer sheet. Answered = filled lapis. Marked = turmeric ring. Answered + marked = filled lapis with a turmeric dot. Current = ink ring with an offset outline. On mobile it lives in a bottom drawer with a pull handle shaped like a paper tab.

### 6.10 Result card (Mock result)
It looks like a **board result card / gazette notice**: a double-ruled border, "RESULT CARD" in Rozha One, the user's name and roll number, then the score huge in Rozha One (`display-xl`) with the delta (▲ +6.5) in Martian Mono sabz. Below it sits a ledger of subject marks, and a seal in the corner shows "Mock Nº 4". A "Share result" button produces an image of this card (P1), which works as a natural word-of-mouth growth loop.

### 6.11 Buttons
| Variant | Style |
|---|---|
| Primary | Lapis fill, `--on-lapis` text, 6 px radius, **2 px bottom border darker** (looks like a pressed rubber key). Press: translateY(1 px), the border disappears. |
| Accent (one per screen max) | Turmeric fill, ink text. Used for "Start", "Submit test". |
| Secondary | Transparent, 1.5 px ink border. |
| Text | Lapis text with a dotted underline that turns solid on hover. |

---

## 7. Iconography and Marks
- **Lucide** for utility icons at **1.75 px stroke**, `currentColor`, 20 px on mobile.
- **Custom marks** (to draw as SVG, about 12 total): stamp ✓/✗, wax seal, OMR bubble, lantern (theme toggle: lantern lit or unlit), ink pot (notes), paper tab (bookmark), khatam star (mastered), admit-card (jobs), hourglass-in-arch (time presets), mosque-arch frame (empty states).
- **No emoji in the final UI.** The wireframes in the product spec use emoji only as placeholders.
- Empty states: a single-line illustration in the **jaali** (lattice-screen) style, in firoza line art at 60% opacity. Example: "No wrong MCQs yet" shows an empty lattice window with a crescent of light.

---

## 8. Motion

### 8.1 Rules
- **CSS first.** Use `motion/react` only for layout or gesture-driven pieces: palette drawer drag, number tickers, readiness seal draw-on, review-tab content swap.
- **One orchestrated entrance per page.** No idle loops (except the < 2 min timer pulse).
- Durations: micro 120–180 ms · reveal 240–320 ms · page entrance about 600 ms total.
- Easing: `--ease-ink` (soft settle) for most things, `--ease-stamp` (slight overshoot) only for stamps and seals.
- `prefers-reduced-motion: reduce` turns everything into instant opacity changes, with no transforms.

### 8.2 Key keyframes
```css
/* Page-load stagger: add .reveal to a container, set --i on children */
@keyframes rise { from { opacity:0; transform: translateY(14px); } to { opacity:1; transform:none; } }
.reveal > * { animation: rise 520ms var(--ease-ink) both; animation-delay: calc(var(--i, 0) * 70ms); }

/* Examiner's stamp */
@keyframes stamp-in {
  0%   { opacity:0; transform: rotate(-14deg) scale(1.9); filter: blur(2px); }
  55%  { opacity:1; transform: rotate(-5deg)  scale(.94); filter: blur(0); }
  75%  { transform: rotate(-6.5deg) scale(1.03); }
  100% { transform: rotate(-6deg)   scale(1); }
}
.stamp { animation: stamp-in 420ms var(--ease-stamp) both; transform-origin: 60% 40%; }

/* Margin note follows the stamp */
@keyframes note-in { from { opacity:0; transform: translateY(-8px); clip-path: inset(0 0 100% 0); }
                     to   { opacity:1; transform:none; clip-path: inset(0 0 0 0); } }
.margin-note { animation: note-in 300ms var(--ease-ink) 120ms both; }

/* Ink bar soaking in */
@keyframes ink-fill { from { transform: scaleX(0); } to { transform: scaleX(1); } }
.ink-bar > i { transform-origin: left; animation: ink-fill 700ms var(--ease-ink) both; animation-delay: calc(var(--i,0) * 60ms + 200ms); }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 1ms !important; animation-delay: 0ms !important; transition-duration: 1ms !important; }
}
```

### 8.3 The high-impact moments (choreographed)
| Moment | Choreography |
|---|---|
| **Job Hub load** | Kashi pattern fades in (0 ms) → admit card rises (70 ms) → seal ring draws from 0 to readiness (200–900 ms, number ticks up) → Prepare/Mock doors rise (210, 280 ms) → today stats (350 ms). This is the one "wow" per visit. |
| **Answer reveal (Prepare)** | Bubble fills (180 ms) → correct row tint sweeps left to right (200 ms) → **stamp lands** (420 ms) → margin note unfolds (+120 ms) → "Next" button enables with a 1 px lift. Total under 700 ms, so it never slows a fast learner. |
| **Next question** | The current sheet slides 24 px left and fades. The next sheet comes in from the right like turning a page (240 ms). No 3D flips. |
| **Mock submit → Result** | Brief "Checking your paper…" with a pen-stroke progress line (minimum 600 ms, even if the server is faster, so it feels earned) → result card rises → score ticks up in Rozha One → subject ink bars soak in with a stagger. |
| **Mastered milestone** | The khatam star mark presses into the wax seal (stamp easing) plus a soft turmeric radial flash. Prepare only. Never in Mock. |

---

## 9. Screen Layouts (character, not templates)

### 9.1 Landing: "The Gazette front page"
- **Masthead:** brand name in Rozha One, flanked by thin double rules. The date line shows today's date in English **and** Urdu, plus "Lahore Edition" (a playful nod).
- **Asymmetric 12-column grid** (desktop): the lead story on the left (7 cols) is the headline *"Your next government job starts with one MCQ."* in `display-xl`, with a sub-deck in Literata italic. The right column (5 cols) is a **live sample MCQ** on a ruled sheet. Visitors answer it and **get the stamp** right on the landing page, which shows the product's core loop in 5 seconds.
- **"Jobs open now" rail:** horizontally scrolling admit cards, like classified job ads.
- **How it works:** three OMR bubbles 1 → 2 → 3 that fill in as you scroll (Pick a job → Prepare → Mock).
- **Social proof** set as newspaper pull-quotes (Rozha quotes, Atkinson attribution).
- Mobile: a single column. The masthead shrinks and the sample MCQ moves directly under the headline.

### 9.2 Job Hub: "Your admit card"
The top is the job's admit card (§6.4) with the seal. Below are **two asymmetric doors**: **Prepare** is the large tile (sheet with kashi corner ornament), and **Mock Test** is the smaller tile in **deep ink** (inverted colors: ink background, parchment text) so it reads as "the serious one". Below them is a **"Today" ledger strip** (MCQs, streak, wrong due) and smart shortcuts written as examiner notes ("47 wrong answers are waiting. Fix them →").

### 9.3 Prepare setup: "The exam slip"
A form styled like a **filled-in official slip** with dotted leader lines:
```text
Which MCQs ............ ( ● ) Mix  ( ) Unseen  ( ) Wrong
How many .............. [10] [20] [30] [50] [100] [ __ ]   ← ticket-stub chips
Time .................. No limit · Relaxed · Exam pace · Speed · Custom
Subjects .............. All subjects ▾
                         ───────────────────────────
                         = 20 MCQs · 18 min           (Martian Mono)
                         [  Begin paper  ]            (turmeric accent button)
```
Live pool counts sit beside each bubble in Martian Mono. When a pool is empty, its bubble shows a struck-through ring and a gentle note.

### 9.4 Prepare question
The full-screen **ruled sheet** (§5.3): the question number in the margin (Martian Mono, sindoor-faded), the stem in Literata, OMR options, the stamp, then the margin note. The top bar is minimal: close ✕ · a progress thread (a thin turmeric line that grows) · the invigilator clock · a bookmark tab. The **Next** button is fixed at the bottom within thumb reach.

### 9.5 Mock runner: "The exam hall"
The same sheet, with **zero decoration** beyond grain. Desktop: the sheet takes 70% and the OMR palette panel 30%, with the clock at the top of the palette panel. Mobile: clock in the top bar, palette in a bottom drawer. Text and buttons say "Mark for review" and "Clear answer" plainly. **No stamps, no colors for correctness, no explanations until submit.**

### 9.6 Review: "The checked paper"
Each MCQ appears as a checked sheet with an inline stamp beside its number and the margin note open. Filter tabs look like **paper index tabs** sticking out of the top edge: Wrong (default) · Skipped · Correct · Marked · All. The active tab sits flush with the paper and has a turmeric top edge.

### 9.7 Progress: "The ledger"
The seal and a sentence summary ("You've covered 34% of the syllabus and fixed 61 mistakes this week.") → coverage strip (mastered / correct once / wrong / unseen as four ink tones) → the subject ledger (§6.7) → mock trend as a hand-ruled chart (thin ink line, turmeric dots, a dashed target line labelled in Martian Mono) → the kashi tile heatmap.

### 9.8 Admin: "Control room"
The same tokens in a **denser mode**: 14 px base, Martian Mono `wdth 87` for all data, sticky ledger tables, Lalten (dark) by default for long ops sessions. The User 360 header is styled as a **case file** (folder tab with the user's name, status stamps such as ACTIVE, SUSPENDED, PRO). Admin-only views carry a thin sindoor top bar reading "STAFF VIEW · ACCESS IS LOGGED".

---

## 10. Accessibility and Performance (non-negotiable)
- Every color pair in §3.3 passes WCAG AA. Status always uses **color + glyph + word**.
- Options are a `role="radiogroup"` of buttons. The reveal is announced through `aria-live="polite"`: "Incorrect. Correct answer C: Quaid-e-Azam."
- Stamps are decorative (`aria-hidden`). The live region carries the meaning.
- Focus ring: 2 px lapis outline with a 2 px offset in the paper color (visible on both themes).
- Urdu: `lang="ur" dir="rtl"`, Gulzar at line-height 2.2 so Nastaliq never clips. Test with long Urdu stems at 360 px.
- Background layers use `background-attachment: fixed` only on desktop (it's janky on Android), switched with `@media (hover:hover)`.
- Grain and pattern are tiny inline SVGs (< 1 KB each), with no image requests.
- Performance budgets from product spec §9.5 still apply. Motion uses `transform`/`opacity` only.

---

## 11. Anti-"AI Slop" Checklist (review every PR against this)
- [ ] No Inter, Roboto, Arial, system-ui, Space Grotesk, or Poppins anywhere (`grep` in CI).
- [ ] No purple/violet gradients. No gradient text on body copy.
- [ ] No default shadcn look: every primitive is restyled with our tokens (radius 6 px, paper surfaces, Atkinson labels).
- [ ] No generic "three feature cards with icons in circles" section on the landing page.
- [ ] No glassmorphism or blurred frosted panels.
- [ ] Only **one** turmeric accent focus per view.
- [ ] Each page has exactly **one** orchestrated entrance. No scattered hover bounces.
- [ ] Session screens (Prepare/Mock) have no decorative pattern behind text.
- [ ] Every status uses color + glyph + label.
- [ ] Every number uses Martian Mono with tabular figures.

---

## 12. Design Deliverables and Next Steps
1. **Token file** (`theme.css` + Tailwind `@theme`) and **fonts.ts**, built first, in M1.
2. **Component sheet** page at `/dev/kit` (dev-only): bubbles in every state, stamps, margin note, admit card, seal, heatmap, ledger, clock, palette, both themes side by side.
3. **5 key screens** in hi-fi (Stitch or Figma) for the user test in product spec §13: Job pick, Prepare setup, Question + feedback, Mock review, Progress.
4. Custom SVG marks (§7), around 12 icons.
5. A Lighthouse and contrast audit on a real budget Android device (e.g. Infinix / Tecno, 4G throttled).
