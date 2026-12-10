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

test("migration 0026 enforces strict job RBAC, session re-auth, access requests, and scale optimizations", () => {
  const sql = fs.readFileSync(
    path.resolve("db/migrations/0026_strict_job_rbac_and_scale.sql"),
    "utf8"
  );
  assert.match(sql, /access_policy text NOT NULL DEFAULT 'approval_required'/i);
  assert.match(sql, /REVOKE UPDATE \(status\) ON public\.user_exam_enrollments FROM authenticated/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.job_access_requests/i);
  assert.match(sql, /job_access_required/i);
  assert.match(sql, /job_access_revoked/i);
  assert.match(sql, /private\.apply_answer_stats_delta/i);
  assert.match(sql, /idx_entitlements_user_exam_active/i);
  assert.match(sql, /subject_does_not_belong_to_exam/i);
});

test("job-scoped pages key client workspaces by examId and users/create never escalates empty jobs to all_access", () => {
  for (const rel of [
    "src/app/(job)/jobs/[slug]/home/page.tsx",
    "src/app/(job)/jobs/[slug]/prepare/page.tsx",
    "src/app/(job)/jobs/[slug]/mock/page.tsx",
    "src/app/(job)/jobs/[slug]/bank/page.tsx",
    "src/app/(job)/jobs/[slug]/progress/page.tsx",
  ]) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    assert.match(src, /key=\{[^}]*exam/i, `missing examId key in ${rel}`);
    assert.match(src, /\/my-jobs\?request=/i, `missing ?request= redirect in ${rel}`);
  }

  const createRoute = fs.readFileSync(
    path.resolve("src/app/api/admin/users/create/route.ts"),
    "utf8"
  );
  assert.match(createRoute, /validatePassword/);
  assert.match(createRoute, /"no_jobs"/);
  assert.doesNotMatch(
    createRoute,
    /access_scope === "jobs" && accessExamIds\.length > 0\s*\?\s*"jobs"\s*:\s*"all_access"/
  );
});

test("migration 0028 locks down anon EXECUTE on all 6 RPCs, checks active target account, and indexes exam_id FK", () => {
  const sql = fs.readFileSync(
    path.resolve("db/migrations/0028_rbac_grant_lockdown_and_polish.sql"),
    "utf8"
  );
  for (const fn of [
    "admin_list_job_access_requests",
    "admin_resolve_job_access_request",
    "cancel_job_access_request",
    "get_my_job_catalog_status",
    "request_job_access",
    "set_active_exam",
  ]) {
    assert.match(
      sql,
      new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon`, "i"),
      `missing anon REVOKE for ${fn}`
    );
    assert.match(
      sql,
      new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated`, "i"),
      `missing authenticated GRANT for ${fn}`
    );
  }
  assert.match(sql, /target_account_not_active/i);
  assert.match(sql, /idx_job_access_requests_exam_status/i);
  assert.match(sql, /pending_job_requests/i);
});

test("public and admin UI respect access_policy and admin workspaces isolate per-job state", () => {
  const card = fs.readFileSync(
    path.resolve("src/components/ui/AdmitJobCard.tsx"),
    "utf8"
  );
  assert.match(card, /accessPolicy === "open_free"/);
  assert.doesNotMatch(card, /\(job\.accessPricePkr \?\? 0\) === 0\s*\?\s*"Free Open"/);

  const pubPage = fs.readFileSync(
    path.resolve("src/app/jobs/[slug]/page.tsx"),
    "utf8"
  );
  assert.match(pubPage, /accessPolicy === "open_free"/);

  const adminJobPage = fs.readFileSync(
    path.resolve("src/app/(admin)/admin/jobs/[slug]/page.tsx"),
    "utf8"
  );
  assert.match(adminJobPage, /key=\{exam\.id\}/);

  const mcqBank = fs.readFileSync(
    path.resolve("src/components/admin/AdminMcqBankWorkspace.tsx"),
    "utf8"
  );
  assert.match(mcqBank, /requestSeqRef/);
});

test("migration 0029 and reset-password route enforce final RBAC & audit invariants", () => {
  const sql = fs.readFileSync(
    path.resolve("db/migrations/0029_final_rbac_audit_hardening.sql"),
    "utf8"
  );
  assert.match(sql, /invalid_session_reference/i);
  assert.match(sql, /job_is_open_free/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.admin_grant_entitlement\(/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.admin_log_password_reset\(uuid\) FROM PUBLIC, anon/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.admin_log_password_reset\(uuid\) TO authenticated/i);
  assert.match(sql, /IF NOT p_is_mock THEN/i);

  const resetRoute = fs.readFileSync(
    path.resolve("src/app/api/admin/users/reset-password/route.ts"),
    "utf8"
  );
  assert.match(resetRoute, /validatePassword/);
  assert.match(resetRoute, /admin_log_password_reset/);
});
