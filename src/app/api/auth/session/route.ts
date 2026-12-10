import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  SESSION_COOKIE_NAME,
  createSessionCookieValue,
  evaluateSessionExpiry,
  getSessionLimits,
  getSessionSigningSecret,
  verifySessionCookieValue,
} from "@/lib/security/session-policy";

interface SessionActionBody {
  action?: "touch" | "logout";
}

const STAFF_ROLES = new Set(["superadmin", "moderator", "support"]);

function clearSessionCookie(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function POST(request: Request) {
  try {
    let body: SessionActionBody = {};
    try {
      body = (await request.json()) as SessionActionBody;
    } catch {
      body = {};
    }

    if (body.action === "logout") {
      const res = NextResponse.json({ ok: true });
      clearSessionCookie(res);
      return res;
    }

    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return NextResponse.json({ error: "Auth unavailable" }, { status: 503 });
    }

    const { data: claimsData, error: claimsErr } =
      await supabase.auth.getClaims();
    const sub = claimsData?.claims?.sub;
    if (claimsErr || !sub) {
      const res = NextResponse.json({ expired: true }, { status: 401 });
      clearSessionCookie(res);
      return res;
    }

    const secret = getSessionSigningSecret();
    const cookieStore = await cookies();
    const existingRaw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const now = Date.now();
    const jwtRole = String(
      (claimsData.claims as Record<string, unknown>).app_role ?? ""
    );

    const existing = await verifySessionCookieValue(existingRaw, sub, secret);
    const isStaff = existing?.staff ?? STAFF_ROLES.has(jwtRole);

    if (existing) {
      const check = evaluateSessionExpiry(existing, now);
      if (check.expired) {
        await supabase.auth.signOut();
        const res = NextResponse.json(
          { expired: true, reason: check.reason },
          { status: 401 }
        );
        clearSessionCookie(res);
        return res;
      }
    }

    const nextPayload = {
      sub,
      iat: existing?.iat ?? now,
      last: now,
      staff: isStaff,
    };
    const token = await createSessionCookieValue(nextPayload, secret);
    const { absoluteMs } = getSessionLimits(isStaff);

    const res = NextResponse.json({ ok: true, last: now });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: Math.ceil(absoluteMs / 1000),
    });
    return res;
  } catch {
    return NextResponse.json(
      { error: "Could not refresh session state." },
      { status: 500 }
    );
  }
}
