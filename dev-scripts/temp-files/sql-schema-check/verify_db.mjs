import fs from "node:fs";
import path from "node:path";

const migDir = path.resolve("db/migrations");
const files = fs.readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort();

const publicTables = new Set();
const rlsEnabledTables = new Set();
const publicFunctions = new Set();
const revokedPublicFuncs = new Set();
let secDefCount = 0;
let badSecDef = [];
let parenIssues = [];

for (const file of files) {
  const full = path.join(migDir, file);
  const raw = fs.readFileSync(full, "utf8");

  // Strip comments and string/dollar bodies for structural paren check
  if (!raw.includes("begin;") || !raw.includes("commit;")) {
    parenIssues.push(`${file}: missing begin; or commit;`);
  }

  const dollarMatches = raw.match(/\$\$/g) || [];
  if (dollarMatches.length % 2 !== 0) {
    parenIssues.push(`${file}: unbalanced $$ blocks (${dollarMatches.length})`);
  }

  // Extract public tables
  for (const m of raw.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z0-9_]+)/gi)) {
    publicTables.add(m[1].toLowerCase());
  }

  // Extract RLS enables
  for (const m of raw.matchAll(/alter\s+table\s+public\.([a-z0-9_]+)\s+enable\s+row\s+level\s+security/gi)) {
    rlsEnabledTables.add(m[1].toLowerCase());
  }

  // Check SECURITY DEFINER functions for `set search_path = ''`
  for (const m of raw.matchAll(/create\s+or\s+replace\s+function\s+([a-z0-9_.]+)\s*\(([\s\S]*?)\$\$/gi)) {
    const fnName = m[1];
    const header = m[0];
    if (/security\s+definer/i.test(header)) {
      secDefCount++;
      if (!/set\s+search_path\s*=\s*''/i.test(header)) {
        badSecDef.push(`${file}: ${fnName} missing set search_path = ''`);
      }
    }
    if (fnName.toLowerCase().startsWith("public.")) {
      publicFunctions.add(fnName.toLowerCase());
    }
  }

  // Check revoke all on function public.*
  for (const m of raw.matchAll(/revoke\s+all\s+on\s+function\s+(public\.[a-z0-9_]+)\s*\(/gi)) {
    revokedPublicFuncs.add(m[1].toLowerCase());
  }
}

const missingRls = [...publicTables].filter((t) => !rlsEnabledTables.has(t));
const missingRevoke = [...publicFunctions].filter((fn) => !revokedPublicFuncs.has(fn));

console.log(`Checked ${files.length} migration files.`);
console.log(`Public tables: ${publicTables.size} (RLS enabled: ${rlsEnabledTables.size})`);
console.log(`SECURITY DEFINER functions: ${secDefCount}`);
console.log(`Public RPC functions: ${publicFunctions.size} (Explicitly revoked from public: ${revokedPublicFuncs.size})`);

let failed = false;
if (parenIssues.length) { console.error("Syntax/Block issues:", parenIssues); failed = true; }
if (badSecDef.length)   { console.error("Unprotected SECURITY DEFINER:", badSecDef); failed = true; }
if (missingRls.length)  { console.error("Tables missing RLS:", missingRls); failed = true; }
if (missingRevoke.length) { console.error("Public RPCs missing REVOKE:", missingRevoke); failed = true; }

if (failed) process.exit(1);
console.log("ALL STATIC SCHEMA & SECURITY ASSERTIONS PASSED!");
