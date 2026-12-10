const CANDIDATE_PROTECTED_PREFIXES = [
  "/my-jobs",
  "/history",
  "/notifications",
  "/profile",
  "/dashboard",
  "/prepare",
  "/mock",
] as const;

const JOB_SCOPED_CANDIDATE_RE =
  /^\/jobs\/[^/]+\/(home|prepare|mock|progress|bank)(\/|$)/;

export function isPathOrChild(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isSignupPath(pathname: string): boolean {
  return isPathOrChild(pathname, "/signup");
}

export function isAdminPath(pathname: string): boolean {
  return (
    isPathOrChild(pathname, "/admin") || isPathOrChild(pathname, "/api/admin")
  );
}

export function isCandidateProtectedPath(pathname: string): boolean {
  return (
    CANDIDATE_PROTECTED_PREFIXES.some((prefix) =>
      isPathOrChild(pathname, prefix)
    ) || JOB_SCOPED_CANDIDATE_RE.test(pathname)
  );
}
