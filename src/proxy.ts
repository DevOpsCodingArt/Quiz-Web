import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  isAdminPath,
  isCandidateProtectedPath,
  isSignupPath,
} from "@/lib/security/route-guard";

const STAFF_ROLES = new Set(["superadmin", "moderator", "support"]);

function hasSupabaseAuthCookie(request: NextRequest): boolean {
  return request.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
}

function redirectToLogin(request: NextRequest, pathname: string): NextResponse {
  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", pathname);
  return NextResponse.redirect(loginUrl);
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Sign-up page is intentionally disabled; redirect any direct hit to /login
  if (isSignupPath(pathname)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const isAdminRoute = isAdminPath(pathname);
  const isCandidateProtected = isCandidateProtectedPath(pathname);

  // Skip Supabase Auth network roundtrips on public routes and anonymous requests
  if (!isAdminRoute && !isCandidateProtected) {
    return NextResponse.next({ request });
  }

  if (!hasSupabaseAuthCookie(request)) {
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

  if (!isAdminRoute) {
    // Fast local JWKS JWT validation avoids a duplicate GoTrue roundtrip on every candidate navigation;
    // Server Components still perform authoritative DB verification via getCurrentAccount().
    const { data: claimsData, error: claimsErr } = await supabase.auth.getClaims();
    if (claimsErr || !claimsData?.claims?.sub) {
      return redirectToLogin(request, pathname);
    }
    return response;
  }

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
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
