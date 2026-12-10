export type AppErrorKind =
  | "auth"
  | "revoked"
  | "network"
  | "rate_limit"
  | "validation"
  | "not_found"
  | "unknown";

export interface ClassifiedError {
  kind: AppErrorKind;
  message: string;
}

function extractRawMessage(err: unknown): string {
  if (!err) return "";
  if (typeof err === "string") return err.trim();
  if (err instanceof Error) return err.message.trim();
  if (typeof err === "object") {
    const obj = err as { message?: unknown; error?: unknown; code?: unknown };
    if (typeof obj.message === "string" && obj.message.trim()) {
      return obj.message.trim();
    }
    if (typeof obj.error === "string" && obj.error.trim()) {
      return obj.error.trim();
    }
    if (typeof obj.code === "string" && obj.code.trim()) {
      return obj.code.trim();
    }
  }
  return "";
}

function extractErrorCode(err: unknown): string {
  if (!err || typeof err !== "object") return "";
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" ? code.trim() : "";
}

/**
 * Classifies Supabase / Postgres / network errors into a safe, actionable
 * user-facing message without leaking SQL or internal stack traces.
 */
export function classifyError(
  err: unknown,
  fallback = "Something went wrong. Please try again."
): ClassifiedError {
  const raw = extractRawMessage(err);
  const code = extractErrorCode(err);
  const lower = raw.toLowerCase();

  // 1. Access revoked or unauthorized job
  if (
    lower.includes("job_access_revoked") ||
    lower.includes("not_enrolled_in_job") ||
    lower.includes("job_access_required")
  ) {
    return {
      kind: "revoked",
      message:
        "Your access to this job track is not active or has been updated. Return to My Jobs to check status or request access.",
    };
  }

  // 2. Auth / expired session
  if (
    lower.includes("authentication_required") ||
    lower.includes("jwt expired") ||
    lower.includes("invalid jwt") ||
    lower.includes("session expired") ||
    lower.includes("refresh_token_not_found")
  ) {
    return {
      kind: "auth",
      message: "Your session has expired. Please sign in again to continue.",
    };
  }

  // 3. Rate limits
  if (lower.includes("rate_limit_exceeded") || lower.includes("too many requests")) {
    return {
      kind: "rate_limit",
      message: "Too many requests in a short time. Please wait a moment and try again.",
    };
  }

  // 4. Network / offline / fetch failures
  if (
    lower.includes("failed to fetch") ||
    lower.includes("fetch failed") ||
    lower.includes("networkerror") ||
    lower.includes("load failed") ||
    lower.includes("econnreset") ||
    lower.includes("etimedout") ||
    lower.includes("connection dropped")
  ) {
    return {
      kind: "network",
      message: "Connection interrupted. Check your internet and try again.",
    };
  }

  // 5. Domain-specific RPC messages
  if (lower.includes("bank_locked_during_active_mock")) {
    return {
      kind: "validation",
      message:
        "The Question Bank stays locked while your timed Mock Test is active. Submit or finish your mock first.",
    };
  }
  if (lower.includes("free_daily_limit_reached")) {
    return {
      kind: "validation",
      message:
        "You have reached today's free Prepare MCQ limit for this job track.",
    };
  }
  if (lower.includes("free_mock_limit_reached")) {
    return {
      kind: "validation",
      message:
        "You have used your free Full Mock allocation for this job track. Request a Job Pass for unlimited mocks.",
    };
  }
  if (lower.includes("pending_request_already_exists")) {
    return {
      kind: "validation",
      message:
        "You already have a pending access request for this job track awaiting admin review.",
    };
  }
  if (lower.includes("already_have_job_access")) {
    return {
      kind: "validation",
      message: "You already have active access to this job track.",
    };
  }
  if (lower.includes("job_is_open_free")) {
    return {
      kind: "validation",
      message: "This job track is open and free — activate it directly without requesting.",
    };
  }
  if (lower.includes("target_account_not_active")) {
    return {
      kind: "validation",
      message: "This account is suspended or inactive. Restore the account to active before granting access.",
    };
  }
  if (lower.includes("username_already_taken")) {
    return {
      kind: "validation",
      message: "That username is already in use. Choose another username.",
    };
  }
  if (lower.includes("invalid_session_reference")) {
    return {
      kind: "validation",
      message: "Could not verify the linked session for this report.",
    };
  }
  if (lower.includes("mock_already_submitted")) {
    return {
      kind: "validation",
      message: "This Mock Test has already been submitted.",
    };
  }
  if (lower.includes("mock_time_expired") || lower.includes("prepare_session_time_expired")) {
    return {
      kind: "validation",
      message: "The timer for this session has ended.",
    };
  }
  if (lower.includes("no_questions_available") || lower.includes("no_mock_questions_available")) {
    return {
      kind: "validation",
      message: "No matching questions are available for the selected filters.",
    };
  }
  if (lower.includes("request_already_resolved")) {
    return {
      kind: "validation",
      message: "This request was already reviewed.",
    };
  }
  if (lower.includes("rejection_reason_required") || lower.includes("reason_required")) {
    return {
      kind: "validation",
      message: "Please provide a short reason before submitting.",
    };
  }
  if (lower.includes("forbidden")) {
    return {
      kind: "auth",
      message: "You do not have permission to perform this action.",
    };
  }

  // 6. Generic SQLSTATE codes
  if (code === "23505") {
    return {
      kind: "validation",
      message: "A matching record already exists.",
    };
  }
  if (code === "P0002" || lower.includes("not_found")) {
    return {
      kind: "not_found",
      message: "The requested record could not be found.",
    };
  }
  if (code === "42501") {
    return {
      kind: "auth",
      message: "Permission denied. Your session or access may have changed.",
    };
  }

  // 7. Avoid leaking internal Postgres / syntax noise directly to end users
  if (
    !raw ||
    /syntax error|violates|relation "|column "|operator does not exist|unexpected token/i.test(
      raw
    )
  ) {
    return { kind: "unknown", message: fallback };
  }

  return { kind: "unknown", message: raw };
}

export function formatAppError(
  err: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  return classifyError(err, fallback).message;
}

/**
 * Safely parses JSON from a fetch Response without throwing SyntaxError on
 * HTML/plain-text 502/404 error bodies.
 */
export async function safeReadJson<T = Record<string, unknown>>(
  res: Response
): Promise<T | null> {
  try {
    const text = await res.text();
    if (!text) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
