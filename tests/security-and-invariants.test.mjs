import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sanitizeNextPath } from "../src/lib/security/urls.ts";
import {
  isAdminPath,
  isCandidateProtectedPath,
  isSignupPath,
} from "../src/lib/security/route-guard.ts";
import {
  generateTempPassword,
  validatePasswordChange,
} from "../src/lib/security/passwords.ts";

test("sanitizeNextPath allows safe relative paths and rejects open redirects", () => {
  assert.equal(sanitizeNextPath("/"), "/");
  assert.equal(sanitizeNextPath("/my-jobs"), "/my-jobs");
  assert.equal(sanitizeNextPath("/jobs/ppsc/home?tab=1"), "/jobs/ppsc/home?tab=1");

  assert.equal(sanitizeNextPath("//evil.com"), "/");
  assert.equal(sanitizeNextPath("/\\evil.com"), "/");
  assert.equal(sanitizeNextPath("https://evil.com"), "/");
  assert.equal(sanitizeNextPath("javascript:alert(1)"), "/");
  assert.equal(sanitizeNextPath("/ok\r\nX-Injected: 1"), "/");
  assert.equal(sanitizeNextPath(""), "/");
  assert.equal(sanitizeNextPath(null), "/");
  assert.equal(sanitizeNextPath(undefined), "/");
});

test("route-guard classifies admin, candidate, signup, and public routes", () => {
  for (const p of [
    "/admin",
    "/admin/users",
    "/admin/settings",
    "/admin/jobs/sample",
    "/api/admin/users/create",
    "/api/admin/users/reset-password",
    "/api/admin/revalidate",
  ]) {
    assert.equal(isAdminPath(p), true, `expected admin path: ${p}`);
  }

  for (const p of ["/admin-fake", "/administrator", "/jobs", "/"]) {
    assert.equal(isAdminPath(p), false, `expected non-admin path: ${p}`);
  }

  for (const p of [
    "/my-jobs",
    "/history",
    "/notifications",
    "/notifications/123",
    "/profile",
    "/dashboard",
    "/prepare/session/abc",
    "/mock/abc/result",
    "/jobs/test-job/home",
    "/jobs/test-job/prepare",
    "/jobs/test-job/mock",
    "/jobs/test-job/progress",
    "/jobs/test-job/bank",
  ]) {
    assert.equal(
      isCandidateProtectedPath(p),
      true,
      `expected candidate protected path: ${p}`
    );
  }

  for (const p of ["/", "/jobs", "/jobs/test-job", "/guides", "/login"]) {
    assert.equal(
      isCandidateProtectedPath(p),
      false,
      `expected public path: ${p}`
    );
  }

  assert.equal(isSignupPath("/signup"), true);
  assert.equal(isSignupPath("/signup/step2"), true);
  assert.equal(isSignupPath("/login"), false);
});

test("next.config.ts defines required security headers", async () => {
  const cfgMod = await import("../next.config.ts");
  const cfg = cfgMod.default;
  assert.equal(typeof cfg.headers, "function", "next.config.ts must export headers()");
  const rules = await cfg.headers();
  const rootRule = rules.find((r) => r.source === "/(.*)");
  assert.ok(rootRule, "expected /(.*) header rule");
  const map = new Map(rootRule.headers.map((h) => [h.key, h.value]));

  assert.equal(map.get("X-Frame-Options"), "DENY");
  assert.equal(map.get("X-Content-Type-Options"), "nosniff");
  assert.ok(map.get("Referrer-Policy")?.includes("strict-origin"));
  assert.ok(map.get("Strict-Transport-Security")?.includes("max-age="));
  assert.ok(map.get("Content-Security-Policy")?.includes("frame-ancestors 'none'"));
});

test("validatePasswordChange and generateTempPassword enforce constraints", () => {
  assert.ok(
    validatePasswordChange({
      currentPassword: "",
      newPassword: "NewPassword123",
      confirmPassword: "NewPassword123",
    })
  );
  assert.ok(
    validatePasswordChange({
      currentPassword: "OldPassword123",
      newPassword: "short",
      confirmPassword: "short",
    })
  );
  assert.ok(
    validatePasswordChange({
      currentPassword: "SamePassword123",
      newPassword: "SamePassword123",
      confirmPassword: "SamePassword123",
    })
  );
  assert.ok(
    validatePasswordChange({
      currentPassword: "OldPassword123",
      newPassword: "NewPassword123",
      confirmPassword: "DifferentPassword123",
    })
  );
  assert.equal(
    validatePasswordChange({
      currentPassword: "OldPassword123",
      newPassword: "NewPassword123",
      confirmPassword: "NewPassword123",
    }),
    null
  );

  const generated = generateTempPassword(14);
  assert.equal(generated.length, 14);
});

test("migration 0024 enforces REST INSERT revokes, IP hardening, and quota locks", () => {
  const sql = fs.readFileSync(
    path.resolve("db/migrations/0024_security_and_performance_hardening.sql"),
    "utf8"
  );
  assert.match(sql, /revoke insert on public\.user_exam_enrollments from authenticated/i);
  assert.match(sql, /revoke insert on public\.mcq_reports from authenticated/i);
  assert.match(sql, /pg_advisory_xact_lock/i);
  assert.match(sql, /activity_metadata_too_large/i);
  assert.match(sql, /idx_ump_mcq_id/i);
  assert.match(sql, /idx_session_items_mcq_id/i);
});
