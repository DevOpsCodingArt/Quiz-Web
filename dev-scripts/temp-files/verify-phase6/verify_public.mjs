const baseUrl = process.env.BASE_URL || "http://localhost:3015";

for (let attempt = 0; attempt < 25; attempt++) {
  try {
    await fetch(`${baseUrl}/`, { redirect: "manual" });
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 500));
  }
}

const checks = [
  { path: "/", expect: 200, mustContain: "/jobs" },
  { path: "/jobs", expect: 200, mustContain: "Open Competitive Job Tracks" },
  { path: "/jobs/ppsc-intelligence-officer-bs16", expect: 200, mustContain: "Official Syllabus Weight Ledger" },
  { path: "/jobs/ppsc-intelligence-officer-bs16", expect: 200, mustContain: "Live Sample Paper" },
  { path: "/jobs/psca-pco-2026", expect: 200, mustContain: "Official Syllabus Weight Ledger" },
  { path: "/guides", expect: 200, mustContain: "Study Guides" },
  { path: "/guides/ppsc-negative-marking-strategy", expect: 200, mustContain: "Expected Value Math" },
  { path: "/jobs/does-not-exist-xyz", expect: [200, 404], mustContain: "404" },
  { path: "/guides/does-not-exist-xyz", expect: [200, 404], mustContain: "404" },
];

for (const c of checks) {
  const t0 = performance.now();
  const res = await fetch(`${baseUrl}${c.path}`, { redirect: "manual" });
  const html = await res.text();
  const ms = Math.round(performance.now() - t0);
  const allowed = Array.isArray(c.expect) ? c.expect : [c.expect];
  if (!allowed.includes(res.status)) {
    throw new Error(`${c.path}: expected HTTP ${allowed.join("/")}, got ${res.status}`);
  }
  if (c.mustContain && !html.includes(c.mustContain)) {
    throw new Error(`${c.path}: missing expected content "${c.mustContain}"`);
  }
  console.log(`GET ${c.path}: HTTP ${res.status} (${ms}ms) ✓`);
}

console.log("ALL PHASE 6 PUBLIC SEO CHECKS PASSED CLEANLY.");
