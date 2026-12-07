import fs from "node:fs";
import path from "node:path";
import { createServerClient } from "@supabase/ssr";

function loadEnv() {
  const env = {};
  for (const raw of fs.readFileSync(path.resolve(".env.local"), "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    const k = line.slice(0, idx).trim();
    let v = line.slice(idx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    env[k] = v;
  }
  return env;
}

const env = loadEnv();
const baseUrl = process.env.BASE_URL || "http://localhost:3012";
const jar = new Map();
const sb = createServerClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  {
    cookies: {
      getAll: () => Array.from(jar.entries()).map(([name, value]) => ({ name, value })),
      setAll: (cookies) => {
        for (const { name, value } of cookies) {
          if (value) jar.set(name, value);
          else jar.delete(name);
        }
      },
    },
  }
);

const { error: authErr } = await sb.auth.signInWithPassword({
  email: "candidate@tayyari.pk",
  password: "TayyariUser#2026",
});
if (authErr) throw new Error(`Auth failed: ${authErr.message}`);

const candCookie = Array.from(jar.entries())
  .map(([k, v]) => `${k}=${v}`)
  .join("; ");

// 1. Mock Lobby SSR
const lobbyRes = await fetch(`${baseUrl}/jobs/ppsc-intelligence-officer-bs16/mock`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const lobbyHtml = await lobbyRes.text();
if (lobbyRes.status !== 200 || !lobbyHtml.includes("Mock Test Lobby")) {
  throw new Error(`Mock Lobby failed: HTTP ${lobbyRes.status}`);
}
console.log("1. GET /jobs/ppsc-intelligence-officer-bs16/mock: HTTP 200 ✓");

// 2. Create Mini Mock session and assert zero key leak
const { data: created, error: createErr } = await sb.rpc("create_mock_session", {
  p_exam_id: 1,
  p_kind: "mini_25",
});
if (createErr || !created?.session_id) {
  throw new Error(`create_mock_session failed: ${createErr?.message}`);
}
const rawJson = JSON.stringify(created);
if (rawJson.includes("correct_option") || rawJson.includes("explanation_why_md")) {
  throw new Error("SECURITY: answer key or explanation leaked in create_mock_session!");
}
console.log(`2. create_mock_session (${created.session_id}, ${created.total_questions}Q, zero key leak) ✓`);

// 3. Anti-cheat gate BEFORE submit
const { error: reviewBlockedErr } = await sb.rpc("get_session_review", {
  p_session_id: created.session_id,
  p_filter: "all",
});
if (!reviewBlockedErr || !reviewBlockedErr.message.includes("forbidden_review_before_submit")) {
  throw new Error(`Expected forbidden_review_before_submit, got: ${reviewBlockedErr?.message}`);
}
const earlyResultRes = await fetch(`${baseUrl}/mock/${created.session_id}/result`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const earlyBody = await earlyResultRes.text();
const earlyLoc = earlyResultRes.headers.get("location") || "";
if (!earlyLoc.includes(`/mock/${created.session_id}`) && !earlyBody.includes(`/mock/${created.session_id}`)) {
  throw new Error(`Expected unsubmitted /result redirect to /mock/[id], status=${earlyResultRes.status}`);
}
console.log("3. Anti-cheat pre-submit gate (RPC 42501 + /result redirect) ✓");

// 4. Anon guard & candidate Exam Hall SSR
const anonRes = await fetch(`${baseUrl}/mock/${created.session_id}`, { redirect: "manual" });
if (anonRes.status !== 307 || !(anonRes.headers.get("location") || "").includes("/login")) {
  throw new Error(`Expected 307 -> /login for anon /mock/[id], got ${anonRes.status}`);
}
const hallRes = await fetch(`${baseUrl}/mock/${created.session_id}`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const hallHtml = await hallRes.text();
const q1Snippet = created.questions[0].question.slice(0, 25);
if (hallRes.status !== 200 || !hallHtml.includes(q1Snippet)) {
  throw new Error(`Mock Exam Hall SSR failed: HTTP ${hallRes.status}`);
}
if (hallHtml.includes("explanation_why_md")) {
  throw new Error("SECURITY: explanation leaked in active Mock SSR HTML!");
}
console.log("4. GET /mock/[id] (anon 307 + candidate 200 + zero key leak) ✓");

// 5. Draft autosave
const draftItems = [
  { seq_no: 1, selected_option: created.questions[0].options[0].key, is_marked: false, time_spent_ms: 8500 },
  { seq_no: 2, selected_option: created.questions[1].options[1].key, is_marked: true, time_spent_ms: 6200 },
];
const { data: saved, error: saveErr } = await sb.rpc("save_mock_draft", {
  p_session_id: created.session_id,
  p_items: draftItems,
  p_current_seq_no: 3,
});
if (saveErr || !saved?.saved_at) {
  throw new Error(`save_mock_draft failed: ${saveErr?.message}`);
}
console.log(`5. save_mock_draft (remaining=${saved.remaining_seconds}s) ✓`);

// 6. Submit mock session
const finalItems = [
  ...draftItems,
  { seq_no: 3, selected_option: created.questions[2].options[0].key, is_marked: false, time_spent_ms: 5100 },
];
const { data: graded, error: subErr } = await sb.rpc("submit_mock_session", {
  p_session_id: created.session_id,
  p_final_items: finalItems,
});
if (subErr || graded?.attempted !== 3) {
  throw new Error(`submit_mock_session failed: ${subErr?.message}`);
}
console.log(
  `6. submit_mock_session (score=${graded.final_score}/${graded.max_score}, ${graded.percentage}%, ded=-${graded.negative_deduction}) ✓`
);

// 7. Gazette Result Card SSR
const resultRes = await fetch(`${baseUrl}/mock/${created.session_id}/result`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const resultHtml = await resultRes.text();
if (
  resultRes.status !== 200 ||
  !resultHtml.includes("Official Mock Result Card") ||
  !resultHtml.includes("Subject-Wise Marks Ledger")
) {
  throw new Error(`Gazette Result SSR failed: HTTP ${resultRes.status}`);
}
console.log("7. GET /mock/[id]/result (Gazette Result Card + Checked Paper): HTTP 200 ✓");

// 8. Lobby lists past attempt
const lobbyAfterRes = await fetch(`${baseUrl}/jobs/ppsc-intelligence-officer-bs16/mock`, {
  headers: { cookie: candCookie },
  redirect: "manual",
});
const lobbyAfterHtml = await lobbyAfterRes.text();
if (lobbyAfterRes.status !== 200 || !lobbyAfterHtml.includes("Forensic Review")) {
  throw new Error(`Mock Lobby past attempts check failed: HTTP ${lobbyAfterRes.status}`);
}
console.log("8. Mock Lobby now renders Past Mock Attempts ledger ✓");
console.log("ALL PHASE 3 LIVE MOCK CHECKS PASSED CLEANLY.");
