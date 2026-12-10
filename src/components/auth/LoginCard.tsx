"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BRAND } from "@/lib/brand";
import {
  createSupabaseBrowserClient,
  hasSupabaseEnv,
} from "@/lib/supabase/client";
import { sanitizeNextPath } from "@/lib/security/urls";
import { Button } from "@/components/ui/Button";

interface LoginCardProps {
  selectedJobSlug?: string;
  redirectTo?: string;
  initialError?: string;
}

function resolveInitialLoginError(code?: string): string | null {
  if (!code) return null;
  if (code === "auth_callback_failed") {
    return "Your sign-in or password recovery link is invalid or has expired. Request a new link or sign in below.";
  }
  if (code === "session_expired") {
    return "Your session has expired. Please sign in again to continue.";
  }
  return null;
}

export function LoginCard({
  selectedJobSlug,
  redirectTo,
  initialError,
}: LoginCardProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(() =>
    resolveInitialLoginError(initialError)
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function handleSignIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const cleanEmail = email.trim();
    if (!cleanEmail || (!resetMode && !password)) {
      setErrorMsg(
        resetMode
          ? "Enter your account email to receive a reset link."
          : "Enter both your email and password."
      );
      return;
    }

    if (!hasSupabaseEnv()) {
      setErrorMsg(
        "Supabase credentials are not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local."
      );
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();

      if (resetMode) {
        const origin = window.location.origin;
        const { error } = await supabase.auth.resetPasswordForEmail(
          cleanEmail,
          { redirectTo: `${origin}/auth/callback?next=/login` }
        );
        if (error) {
          setErrorMsg(error.message);
        } else {
          setStatusMsg(
            "Password recovery link sent. Check your inbox and spam folder."
          );
        }
        return;
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      // Initialize fresh session activity timestamp (non-blocking)
      try {
        window.localStorage.setItem("tz_last_activity_ms", String(Date.now()));
      } catch {
        // Non-blocking
      }
      void fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "touch" }),
      }).catch(() => {
        // Proxy also initializes tz_sess on first navigation
      });

      // Record login activity for Superadmin engagement analytics (fire-and-forget)
      void Promise.resolve(
        supabase.rpc("log_user_activity", {
          p_event_type: "login",
          p_exam_id: null,
          p_path: "/login",
          p_metadata: {
            method: "password",
            selected_job: selectedJobSlug || null,
            viewport: `${window.innerWidth}x${window.innerHeight}`,
            tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Karachi",
          },
        })
      ).catch(() => {
        // Never block login flow
      });

      // Safe relative redirect check (blocks open redirects)
      const sanitizedNext = redirectTo ? sanitizeNextPath(redirectTo) : null;
      const safeNext =
        sanitizedNext && sanitizedNext !== "/" && !sanitizedNext.startsWith("/login")
          ? sanitizedNext
          : null;

      if (safeNext) {
        router.push(safeNext);
        return;
      }

      // Role-aware default destination
      let destination = "/";
      if (data.user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", data.user.id)
          .maybeSingle();

        if (
          profile?.role === "superadmin" ||
          profile?.role === "moderator" ||
          profile?.role === "support"
        ) {
          destination = "/admin";
        } else {
          destination = selectedJobSlug
            ? `/my-jobs?request=${encodeURIComponent(selectedJobSlug)}`
            : "/my-jobs";
        }
      }

      router.push(destination);
    } catch {
      setErrorMsg("Unable to reach authentication server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="gazette-frame border-t-3 border-t-lapis w-full max-w-md p-6 sm:p-8 space-y-6">
      {/* Header */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-caption font-mono uppercase text-ink-muted">
            {BRAND.name} · Access Portal
          </span>
          <span className="inline-flex items-center gap-1.5 text-caption font-mono uppercase text-turmeric-ink">
            <span className="size-1.5 rounded-bubble bg-turmeric" aria-hidden="true" />
            Login Only
          </span>
        </div>

        <h1 className="font-display text-display-l text-ink">
          {resetMode ? "Reset Password" : "Candidate Sign In"}
        </h1>

        <p className="text-ui font-read text-ink-soft">
          {resetMode
            ? "Enter your registered email and we will send a recovery link."
            : "Sign in with your issued account to resume Prepare drills, Mock tests, and per-job progress."}
        </p>

        {selectedJobSlug && !resetMode && (
          <p className="inline-flex items-center gap-2 px-2.5 py-1 rounded-sm bg-lapis-tint border border-lapis-border text-caption font-mono text-lapis">
            <span>Track:</span>
            <span className="font-semibold">{selectedJobSlug}</span>
          </p>
        )}
      </div>

      {/* Inline Feedback Notices (Color + Glyph + Text) */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 px-3.5 py-3 rounded-sheet bg-sindoor-tint border border-sindoor-border text-ui text-sindoor"
        >
          <span aria-hidden="true" className="font-mono font-bold mt-0.5">
            ✗
          </span>
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="flex items-start gap-2.5 px-3.5 py-3 rounded-sheet bg-sabz-tint border border-sabz-border text-ui text-sabz"
        >
          <span aria-hidden="true" className="font-mono font-bold mt-0.5">
            ✓
          </span>
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Form */}
      <form onSubmit={handleSignIn} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="login-email"
            className="block text-caption font-ui font-semibold uppercase text-ink-soft"
          >
            Email Address
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="candidate@example.com"
            className="w-full min-h-tap px-3.5 rounded-sm bg-sunk border border-rule-strong text-option text-ink placeholder:text-ink-muted focus:border-lapis transition-colors"
          />
        </div>

        {!resetMode && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="login-password"
                className="block text-caption font-ui font-semibold uppercase text-ink-soft"
              >
                Password
              </label>
              <button
                type="button"
                onClick={() => {
                  setResetMode(true);
                  setErrorMsg(null);
                  setStatusMsg(null);
                }}
                className="text-caption font-ui font-semibold text-lapis underline decoration-dotted underline-offset-4 hover:decoration-solid cursor-pointer"
              >
                Forgot password?
              </button>
            </div>

            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full min-h-tap pl-3.5 pr-16 rounded-sm bg-sunk border border-rule-strong text-option text-ink placeholder:text-ink-muted focus:border-lapis transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1 text-caption font-mono uppercase text-ink-soft hover:text-ink cursor-pointer"
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>
        )}

        <Button
          type="submit"
          variant="lapis"
          size="lg"
          disabled={loading}
          className="w-full mt-2"
        >
          {loading
            ? resetMode
              ? "Sending link..."
              : "Signing in..."
            : resetMode
              ? "Send Recovery Link"
              : "Sign In"}
        </Button>

        {resetMode && (
          <button
            type="button"
            onClick={() => {
              setResetMode(false);
              setErrorMsg(null);
              setStatusMsg(null);
            }}
            className="w-full py-2 text-center text-ui font-ui text-ink-soft hover:text-ink transition-colors cursor-pointer"
          >
            ← Back to Sign In
          </button>
        )}
      </form>

      {/* No Sign-Up Policy Footer */}
      <div className="pt-4 border-t border-rule text-caption font-mono text-ink-muted flex items-center justify-between gap-2">
        <span>Private enrollment · No public registration</span>
        <span>PKT</span>
      </div>
    </div>
  );
}
