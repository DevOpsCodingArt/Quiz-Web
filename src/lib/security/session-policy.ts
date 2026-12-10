export const SESSION_COOKIE_NAME = "tz_sess";

// OWASP-aligned dual timeouts: stricter for staff, exam-friendly for candidates
export const CANDIDATE_IDLE_TIMEOUT_MS = 60 * 60 * 1000; // 60 minutes inactivity
export const CANDIDATE_ABSOLUTE_TIMEOUT_MS = 24 * 60 * 60 * 1000; // 24 hours max lifetime
export const STAFF_IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes inactivity
export const STAFF_ABSOLUTE_TIMEOUT_MS = 12 * 60 * 60 * 1000; // 12 hours max lifetime

export const SESSION_WARNING_LEAD_MS = 2 * 60 * 1000; // 2-minute warning before idle logout
export const COOKIE_REFRESH_INTERVAL_MS = 60 * 1000; // Throttle cookie re-signing to 1x/min

export interface SessionCookiePayload {
  sub: string;
  iat: number; // Session start timestamp (ms) — never extended
  last: number; // Sliding last-active timestamp (ms)
  staff: boolean;
}

export interface SessionExpiryResult {
  expired: boolean;
  reason: "idle" | "absolute" | null;
  shouldSlide: boolean;
}

export function getSessionLimits(isStaff: boolean): {
  idleMs: number;
  absoluteMs: number;
} {
  return isStaff
    ? { idleMs: STAFF_IDLE_TIMEOUT_MS, absoluteMs: STAFF_ABSOLUTE_TIMEOUT_MS }
    : {
        idleMs: CANDIDATE_IDLE_TIMEOUT_MS,
        absoluteMs: CANDIDATE_ABSOLUTE_TIMEOUT_MS,
      };
}

export function evaluateSessionExpiry(
  state: Pick<SessionCookiePayload, "iat" | "last" | "staff">,
  nowMs = Date.now()
): SessionExpiryResult {
  const { idleMs, absoluteMs } = getSessionLimits(state.staff);

  if (nowMs - state.iat > absoluteMs) {
    return { expired: true, reason: "absolute", shouldSlide: false };
  }
  if (nowMs - state.last > idleMs) {
    return { expired: true, reason: "idle", shouldSlide: false };
  }
  return {
    expired: false,
    reason: null,
    shouldSlide: nowMs - state.last >= COOKIE_REFRESH_INTERVAL_MS,
  };
}

export function getSessionSigningSecret(): string {
  return (
    process.env.SESSION_SIGNING_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.service_role ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ""
  );
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacSign(data: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(data)
  );
  return bytesToBase64Url(new Uint8Array(sigBuf));
}

export async function createSessionCookieValue(
  payload: SessionCookiePayload,
  secret: string
): Promise<string> {
  const body = `${payload.sub}.${Math.floor(payload.iat)}.${Math.floor(payload.last)}.${payload.staff ? "1" : "0"}`;
  const sig = await hmacSign(body, secret);
  return `${body}.${sig}`;
}

export async function verifySessionCookieValue(
  raw: string | undefined,
  expectedSub: string,
  secret: string
): Promise<SessionCookiePayload | null> {
  if (!raw || !secret || !expectedSub) return null;
  const parts = raw.split(".");
  if (parts.length !== 5) return null;

  const [sub, iatStr, lastStr, staffStr, sig] = parts;
  if (sub !== expectedSub) return null;

  const iat = Number(iatStr);
  const last = Number(lastStr);
  if (
    !Number.isFinite(iat) ||
    !Number.isFinite(last) ||
    iat <= 0 ||
    last <= 0 ||
    (staffStr !== "0" && staffStr !== "1")
  ) {
    return null;
  }

  const body = `${sub}.${iatStr}.${lastStr}.${staffStr}`;
  const expectedSig = await hmacSign(body, secret);
  if (!constantTimeEqual(sig, expectedSig)) return null;

  return {
    sub,
    iat,
    last,
    staff: staffStr === "1",
  };
}
