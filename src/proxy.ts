import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  isAdminPath,
  isCandidateProtectedPath,
  isSignupPath,
} from "@/lib/security/route-guard";
import {
  SESSION_COOKIE_NAME,
  createSessionCookieValue,
  evaluateSessionExpiry,
  getSessionLimits,
  getSessionSigningSecret,
  verifySessionCookieValue,
} from "@/lib/security/session-policy";

const STAFF_ROLES = new Set(["superadmin", "moderator", "support"]);

function hasSupabaseAuthCookie(request: NextRequest): boolean {
  return request.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
}

function redirectToLogin(
  request: NextRequest,
  pathname: string,
  errorCode?: string
): NextResponse {
  const loginUrl = new URL("/login", request.url);
  if (pathname && pathname !== "/" && !pathname.startsWith("/login")) {
    loginUrl.searchParams.set("next", pathname);
  }
  if (errorCode) {
    loginUrl.searchParams.set("error", errorCode);
  }
  return NextResponse.redirect(loginUrl);
}

function applyCookieClear(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

function applySessionCookie(
  res: NextResponse,
  token: string,
  isStaff: boolean
) {
  const { absoluteMs } = getSessionLimits(isStaff);
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.ceil(absoluteMs / 1000),
  });
}

function copyCookies(from: NextResponse, to: NextResponse) {
  for (const cookie of from.cookies.getAll()) {
    to.cookies.set(cookie);
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Sign-up page is intentionally disabled; redirect any direct hit to /login
  if (isSignupPath(pathname)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const isRootHome = pathname === "/";
  const isAdminRoute = isAdminPath(pathname);
  const isCandidateProtected = isCandidateProtectedPath(pathname);

  // Skip Supabase Auth work on public routes (and on `/` for anonymous visitors so static cache stays instant)
  if (!isAdminRoute && !isCandidateProtected && !isRootHome) {
    return NextResponse.next({ request });
  }

  if (!hasSupabaseAuthCookie(request)) {
    if (isRootHome) {
      return NextResponse.next({ request });
    }
    return isAdminRoute
      ? new NextResponse("Not Found", { status: 404 })
      : redirectToLogin(request, pathname);
  }

  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !anonKey) {
    if (isRootHome) return NextResponse.next({ request });
    return isAdminRoute
      ? new NextResponse("Not Found", { status: 404 })
      : new NextResponse("Service Unavailable", { status: 503 });
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const secret = getSessionSigningSecret();
  const rawSessCookie = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const now = Date.now();

  // Signed-in root `/` -> redirect straight to dashboard (zero DB roundtrips via local JWKS)
  if (isRootHome) {
    const { data: claimsData, error: claimsErr } =
      await supabase.auth.getClaims();
    const claims = claimsData?.claims as Record<string, unknown> | undefined;
    const sub = typeof claims?.sub === "string" ? claims.sub : null;

    if (claimsErr || !sub) {
      return response;
    }

    const accountStatus = String(claims?.account_status ?? "active");
    if (accountStatus !== "active") {
      await supabase.auth.signOut();
      const expiredRedirect = redirectToLogin(request, "/", "session_expired");
      copyCookies(response, expiredRedirect);
      applyCookieClear(expiredRedirect);
      return expiredRedirect;
    }

    const appRole = String(claims?.app_role ?? "");
    const existing = await verifySessionCookieValue(rawSessCookie, sub, secret);
    const isStaff = existing?.staff ?? STAFF_ROLES.has(appRole);

    if (existing) {
      const check = evaluateSessionExpiry(existing, now);
      if (check.expired) {
        await supabase.auth.signOut();
        const expiredRedirect = redirectToLogin(request, "/", "session_expired");
        copyCookies(response, expiredRedirect);
        applyCookieClear(expiredRedirect);
        return expiredRedirect;
      }
    }

    const targetPath = STAFF_ROLES.has(appRole)
      ? "/admin"
      : appRole === "candidate"
        ? "/my-jobs"
        : "/dashboard";

    const dashRedirect = NextResponse.redirect(
      new URL(targetPath, request.url)
    );
    copyCookies(response, dashRedirect);

    if (secret && (!existing || evaluateSessionExpiry(existing, now).shouldSlide)) {
      const nextToken = await createSessionCookieValue(
        { sub, iat: existing?.iat ?? now, last: now, staff: isStaff },
        secret
      );
      applySessionCookie(dashRedirect, nextToken, isStaff);
    }

    return dashRedirect;
  }

  // Candidate protected routes: fast local JWKS + signed dual idle/absolute timeout
  if (!isAdminRoute) {
    const { data: claimsData, error: claimsErr } =
      await supabase.auth.getClaims();
    const claims = claimsData?.claims as Record<string, unknown> | undefined;
    const sub = typeof claims?.sub === "string" ? claims.sub : null;

    if (claimsErr || !sub) {
      const loginRedir = redirectToLogin(request, pathname);
      applyCookieClear(loginRedir);
      return loginRedir;
    }

    const existing = await verifySessionCookieValue(rawSessCookie, sub, secret);
    const appRole = String(claims?.app_role ?? "");
    const isStaff = existing?.staff ?? STAFF_ROLES.has(appRole);

    if (existing) {
      const check = evaluateSessionExpiry(existing, now);
      if (check.expired) {
        await supabase.auth.signOut();
        const expiredRedir = redirectToLogin(
          request,
          pathname,
          "session_expired"
        );
        copyCookies(response, expiredRedir);
        applyCookieClear(expiredRedir);
        return expiredRedir;
      }
      if (secret && check.shouldSlide) {
        const nextToken = await createSessionCookieValue(
          { sub, iat: existing.iat, last: now, staff: isStaff },
          secret
        );
        applySessionCookie(response, nextToken, isStaff);
      }
    } else if (secret) {
      const nextToken = await createSessionCookieValue(
        { sub, iat: now, last: now, staff: isStaff },
        secret
      );
      applySessionCookie(response, nextToken, isStaff);
    }

    return response;
  }

  // Admin routes: authoritative GoTrue + DB profile check + stricter staff session expiry (30m idle / 12h max)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return new NextResponse("Not Found", { status: 404 });
  }
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, status")
    .eq("id", user.id)
    .maybeSingle();

  if (
    !profile ||
    profile.status !== "active" ||
    !STAFF_ROLES.has(profile.role)
  ) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const existing = await verifySessionCookieValue(rawSessCookie, user.id, secret);
  if (existing) {
    const check = evaluateSessionExpiry({ ...existing, staff: true }, now);
    if (check.expired) {
      await supabase.auth.signOut();
      const expiredRedir = redirectToLogin(
        request,
        pathname,
        "session_expired"
      );
      copyCookies(response, expiredRedir);
      applyCookieClear(expiredRedir);
      return expiredRedir;
    }
    if (secret && (check.shouldSlide || !existing.staff)) {
      const nextToken = await createSessionCookieValue(
        { sub: user.id, iat: existing.iat, last: now, staff: true },
        secret
      );
      applySessionCookie(response, nextToken, true);
    }
  } else if (secret) {
    const nextToken = await createSessionCookieValue(
      { sub: user.id, iat: now, last: now, staff: true },
      secret
    );
    applySessionCookie(response, nextToken, true);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
