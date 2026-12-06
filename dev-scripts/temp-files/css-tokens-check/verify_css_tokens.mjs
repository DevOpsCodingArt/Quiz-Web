import fs from "node:fs";

const css = fs.readFileSync("src/app/globals.css", "utf8");

// 1. Brace balance
const opens = (css.match(/\{/g) || []).length;
const closes = (css.match(/\}/g) || []).length;
if (opens !== closes) {
  console.error(`Unbalanced braces: {=${opens}, }=${closes}`);
  process.exit(1);
}

// 2. Banned font grep (`UI_UX_DESIGN_LANGUAGE.md` §11)
const banned = /\b(Inter|Roboto|Arial|system-ui|Space Grotesk|Poppins|Montserrat|Plus Jakarta Sans|JetBrains Mono)\b/i;
const hit = css.match(banned);
if (hit) {
  console.error(`Banned font token found in globals.css: ${hit[0]}`);
  process.exit(1);
}

// 3. Kaghaz vs Lalten vs prefers-color-scheme: dark parity
function extractVars(block) {
  return [...block.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]).sort();
}

const kaghazBlock = css.split(':root,\n[data-theme="kaghaz"] {')[1]?.split("\n}")[0] || css.split(':root,\r\n[data-theme="kaghaz"] {')[1]?.split("\r\n}")[0];
const laltenBlock = css.split('[data-theme="lalten"] {')[1]?.split("\n}")[0] || css.split('[data-theme="lalten"] {')[1]?.split("\r\n}")[0];
const mediaDarkBlock = css.split(':root:not([data-theme="kaghaz"]) {')[1]?.split("\n  }\n}")[0] || css.split(':root:not([data-theme="kaghaz"]) {')[1]?.split("\r\n  }\r\n}")[0];

if (!kaghazBlock || !laltenBlock || !mediaDarkBlock) {
  console.error("Failed to locate theme blocks for parity comparison.");
  process.exit(1);
}

const kVars = extractVars(kaghazBlock);
const lVars = extractVars(laltenBlock);
const mVars = extractVars(mediaDarkBlock);

const diffKL = kVars.filter((v) => !lVars.includes(v)).concat(lVars.filter((v) => !kVars.includes(v)));
const diffKM = kVars.filter((v) => !mVars.includes(v)).concat(mVars.filter((v) => !kVars.includes(v)));

if (diffKL.length || diffKM.length) {
  console.error("Theme parity mismatch:", { diffKL, diffKM });
  process.exit(1);
}

const allVars = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
console.log(`Total distinct CSS custom properties defined: ${allVars.size}`);
console.log(`Kaghaz / Lalten / Auto-Dark theme variable parity: ${kVars.length} === ${lVars.length} === ${mVars.length}`);
console.log("Banned font check: 0 matches");
console.log("Brace balance check: OK");

// 4. Real Tailwind v4.3.3 Compiler Check
import path from "node:path";
import * as tw from "tailwindcss";

const compiled = await tw.compile(css, {
  base: process.cwd(),
  async loadStylesheet(id, base) {
    const resolved = id === "tailwindcss"
      ? path.resolve("node_modules/tailwindcss/index.css")
      : path.resolve(base, id);
    return { path: resolved, base: path.dirname(resolved), content: fs.readFileSync(resolved, "utf8") };
  },
});

const out = compiled.build([
  "bg-paper", "bg-sheet", "bg-sunk", "text-ink", "text-ink-soft", "border-rule",
  "bg-lapis", "text-on-lapis", "bg-lapis/10", "bg-turmeric", "text-turmeric-ink",
  "text-firoza", "text-sabz", "text-sindoor", "font-display", "font-read",
  "font-ui", "font-mono", "font-urdu", "text-stem", "text-option", "text-caption",
  "rounded-sheet", "rounded-bubble", "shadow-sheet", "shadow-lifted",
  "min-h-tap", "min-h-option", "max-w-reading", "max-w-app",
  "animate-rise", "animate-stamp", "animate-note",
  // Raw Tailwind colors that MUST be blocked by `--color-*: initial`:
  "bg-slate-900", "text-emerald-500", "border-gray-200", "bg-purple-600",
]);

const mustExist = [
  ".bg-paper", ".bg-sheet", ".text-ink", ".bg-lapis", ".bg-lapis\\/10",
  ".text-turmeric-ink", ".text-sabz", ".text-sindoor", ".font-display",
  ".text-stem", ".rounded-sheet", ".shadow-sheet", ".min-h-option",
  ".max-w-reading", ".animate-stamp", ".sheet-ruled", ".omr-bubble", ".examiner-stamp",
];
for (const cls of mustExist) {
  if (!out.includes(cls)) {
    console.error(`Missing expected compiled class: ${cls}`);
    process.exit(1);
  }
}

const mustNotExist = [".bg-slate-900", ".text-emerald-500", ".border-gray-200", ".bg-purple-600"];
for (const rawCls of mustNotExist) {
  if (out.includes(rawCls)) {
    console.error(`Raw Tailwind palette leaked into build: ${rawCls}`);
    process.exit(1);
  }
}

console.log(`Tailwind v4.3.3 compiled cleanly (${out.length} bytes) — all semantic utilities generated & raw Tailwind palettes compiler-blocked!`);

