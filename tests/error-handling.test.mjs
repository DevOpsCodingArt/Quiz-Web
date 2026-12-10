import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  classifyError,
  formatAppError,
  safeReadJson,
} from "../src/lib/errors/mapError.ts";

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
