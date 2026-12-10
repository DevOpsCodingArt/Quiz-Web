import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  classifyError,
  formatAppError,
  safeReadJson,
} from "../src/lib/errors/mapError.ts";
import {
  CANDIDATE_ABSOLUTE_TIMEOUT_MS,
  CANDIDATE_IDLE_TIMEOUT_MS,
  STAFF_IDLE_TIMEOUT_MS,
  createSessionCookieValue,
  evaluateSessionExpiry,
  verifySessionCookieValue,
} from "../src/lib/security/session-policy.ts";

test("classifyError maps domain, auth, revocation, rate-limit, and network errors cleanly", () => {
  const revoked = classifyError(new Error("job_access_revoked"));
  assert.equal(revoked.kind, "revoked");
  assert.match(revoked.message, /not active|updated/i);

  const notEnrolled = classifyError({ message: "not_enrolled_in_job", code: "42501" });
  assert.equal(notEnrolled.kind, "revoked");

  const auth = classifyError({ message: "JWT expired" });
  assert.equal(auth.kind, "auth");
  assert.match(auth.message, /session has expired/i);

  const rl = classifyError(new Error("rate_limit_exceeded"));
  assert.equal(rl.kind, "rate_limit");

  const net = classifyError(new TypeError("Failed to fetch"));
  assert.equal(net.kind, "network");
  assert.match(net.message, /connection/i);

  const dup = classifyError({ message: "pending_request_already_exists", code: "23505" });
  assert.equal(dup.kind, "validation");
  assert.match(dup.message, /pending access request/i);

  const suspended = classifyError(new Error("target_account_not_active: unsuspend first"));
  assert.equal(suspended.kind, "validation");
  assert.match(suspended.message, /suspended|inactive/i);

  const sqlNoise = formatAppError(
    new Error('syntax error at or near "SELECT"'),
    "Fallback safe message."
  );
  assert.equal(sqlNoise, "Fallback safe message.");
});

test("safeReadJson parses valid JSON and returns null on non-JSON HTML error bodies", async () => {
  const okRes = new Response(JSON.stringify({ ok: true, id: 7 }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
  assert.deepEqual(await safeReadJson(okRes), { ok: true, id: 7 });

  const htmlRes = new Response("<html><body>502 Bad Gateway</body></html>", {
    status: 502,
    headers: { "Content-Type": "text/html" },
  });
  assert.equal(await safeReadJson(htmlRes), null);

  const emptyRes = new Response(null, { status: 204 });
  assert.equal(await safeReadJson(emptyRes), null);
});

test("custom 404 page and root + scoped App Router error boundaries exist", () => {
  for (const rel of [
    "src/app/not-found.tsx",
    "src/app/error.tsx",
    "src/app/global-error.tsx",
    "src/app/(candidate)/error.tsx",
    "src/app/(job)/error.tsx",
    "src/app/(session)/error.tsx",
    "src/app/(admin)/error.tsx",
  ]) {
    const abs = path.resolve(rel);
    assert.equal(fs.existsSync(abs), true, `missing boundary file: ${rel}`);
  }

  const loginPage = fs.readFileSync(path.resolve("src/app/login/page.tsx"), "utf8");
  assert.match(loginPage, /initialError=\{params\.error\}/);
});

test("session-policy signs, verifies, rejects tampering/wrong-sub, and enforces dual idle + absolute timeouts", async () => {
  const secret = "test-hmac-secret-key-for-unit-tests";
  const now = 1_700_000_000_000;
  const token = await createSessionCookieValue(
    { sub: "user-123", iat: now, last: now, staff: false },
    secret
  );

  const verified = await verifySessionCookieValue(token, "user-123", secret);
  assert.deepEqual(verified, {
    sub: "user-123",
    iat: now,
    last: now,
    staff: false,
  });

  // Wrong user sub must fail
  assert.equal(
    await verifySessionCookieValue(token, "user-999", secret),
    null
  );
  // Tampered timestamp must fail
  const tampered = token.replace(String(now), String(now + 999999));
  assert.equal(
    await verifySessionCookieValue(tampered, "user-123", secret),
    null
  );

  // Active session within limits
  const active = evaluateSessionExpiry(
    { iat: now, last: now, staff: false },
    now + 120_000
  );
  assert.equal(active.expired, false);
  assert.equal(active.shouldSlide, true);

  // Candidate idle expiry (> 60m)
  const candIdle = evaluateSessionExpiry(
    { iat: now, last: now, staff: false },
    now + CANDIDATE_IDLE_TIMEOUT_MS + 1000
  );
  assert.equal(candIdle.expired, true);
  assert.equal(candIdle.reason, "idle");

  // Staff stricter idle expiry (> 30m)
  const staffIdle = evaluateSessionExpiry(
    { iat: now, last: now, staff: true },
    now + STAFF_IDLE_TIMEOUT_MS + 1000
  );
  assert.equal(staffIdle.expired, true);
  assert.equal(staffIdle.reason, "idle");

  // Absolute lifetime expiry even if continuously active
  const absExp = evaluateSessionExpiry(
    {
      iat: now,
      last: now + CANDIDATE_ABSOLUTE_TIMEOUT_MS,
      staff: false,
    },
    now + CANDIDATE_ABSOLUTE_TIMEOUT_MS + 1000
  );
  assert.equal(absExp.expired, true);
  assert.equal(absExp.reason, "absolute");
});

test("migration 0030 restores filter_counts, insights, and marks_delta on get_session_review", () => {
  const sql = fs.readFileSync(
    path.resolve("db/migrations/0030_fix_session_review_payload.sql"),
    "utf8"
  );
  assert.match(sql, /'filter_counts'/);
  assert.match(sql, /'insights'/);
  assert.match(sql, /'wrong_after_changing_answer'/);
  assert.match(sql, /'marks_delta'/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.get_session_review\(uuid, text\) FROM PUBLIC, anon/i);
});
