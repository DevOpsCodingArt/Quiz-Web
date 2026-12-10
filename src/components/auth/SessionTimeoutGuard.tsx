"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  createSupabaseBrowserClient,
  hasSupabaseEnv,
} from "@/lib/supabase/client";
import {
  SESSION_WARNING_LEAD_MS,
  getSessionLimits,
} from "@/lib/security/session-policy";
import { Button } from "@/components/ui/Button";

const ACTIVITY_STORAGE_KEY = "tz_last_activity_ms";
const LOGOUT_STORAGE_KEY = "tz_logout_at_ms";
const STORAGE_SYNC_THROTTLE_MS = 15_000;
const CHECK_INTERVAL_MS = 15_000;

interface SessionTimeoutGuardProps {
  isStaff?: boolean;
}

export function SessionTimeoutGuard({
  isStaff = false,
}: SessionTimeoutGuardProps) {
  const router = useRouter();
  const { idleMs } = getSessionLimits(isStaff);
  const lastActivityRef = useRef<number>(0);
  const lastStorageWriteRef = useRef<number>(0);
  const expiringRef = useRef<boolean>(false);

  const [warningSeconds, setWarningSeconds] = useState<number | null>(null);
  const [extending, setExtending] = useState(false);

  const expireSessionNow = useCallback(async () => {
    if (expiringRef.current) return;
    expiringRef.current = true;
    try {
      window.localStorage.setItem(LOGOUT_STORAGE_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
    try {
      await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
    } catch {
      // Non-blocking
    }
    try {
      if (hasSupabaseEnv()) {
        const supabase = createSupabaseBrowserClient();
        await supabase.auth.signOut();
      }
    } catch {
      // Non-blocking
    }
    router.replace("/login?error=session_expired");
  }, [router]);

  const handleStaySignedIn = useCallback(async () => {
    setExtending(true);
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "touch" }),
      });
      if (res.status === 401) {
        await expireSessionNow();
        return;
      }
      const now = Date.now();
      lastActivityRef.current = now;
      lastStorageWriteRef.current = now;
      try {
        window.localStorage.setItem(ACTIVITY_STORAGE_KEY, String(now));
      } catch {
        // Ignore storage errors
      }
      setWarningSeconds(null);
    } finally {
      setExtending(false);
    }
  }, [expireSessionNow]);

  useEffect(() => {
    const startNow = Date.now();
    lastActivityRef.current = startNow;
    lastStorageWriteRef.current = startNow;
    try {
      window.localStorage.setItem(ACTIVITY_STORAGE_KEY, String(startNow));
    } catch {
      // Ignore storage errors
    }

    function recordActivity() {
      if (expiringRef.current) return;
      const now = Date.now();
      lastActivityRef.current = now;
      if (now - lastStorageWriteRef.current >= STORAGE_SYNC_THROTTLE_MS) {
        lastStorageWriteRef.current = now;
        try {
          window.localStorage.setItem(ACTIVITY_STORAGE_KEY, String(now));
        } catch {
          // Ignore storage errors
        }
      }
    }

    function onStorage(e: StorageEvent) {
      if (e.key === ACTIVITY_STORAGE_KEY && e.newValue) {
        const ts = Number(e.newValue);
        if (Number.isFinite(ts) && ts > lastActivityRef.current) {
          lastActivityRef.current = ts;
          setWarningSeconds(null);
        }
      } else if (e.key === LOGOUT_STORAGE_KEY && e.newValue) {
        router.replace("/login?error=session_expired");
      }
    }

    function evaluate() {
      if (expiringRef.current) return;
      const now = Date.now();
      const idleElapsed = now - lastActivityRef.current;
      const remaining = idleMs - idleElapsed;

      if (remaining <= 0) {
        void expireSessionNow();
        return;
      }

      if (remaining <= SESSION_WARNING_LEAD_MS) {
        setWarningSeconds(Math.max(1, Math.ceil(remaining / 1000)));
      } else {
        setWarningSeconds((prev) => (prev !== null ? null : prev));
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        evaluate();
      }
    }

    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "touchstart",
      "scroll",
    ];
    events.forEach((ev) =>
      window.addEventListener(ev, recordActivity, { passive: true })
    );
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisibilityChange);

    const timer = window.setInterval(evaluate, CHECK_INTERVAL_MS);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, recordActivity));
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.clearInterval(timer);
    };
  }, [idleMs, expireSessionNow, router]);

  if (warningSeconds === null) return null;

  const mins = Math.floor(warningSeconds / 60);
  const secs = warningSeconds % 60;
  const countdownText =
    mins > 0 ? `${mins}m ${String(secs).padStart(2, "0")}s` : `${secs}s`;

  return (
    <div
      role="alert"
      className="fixed bottom-4 right-4 z-50 w-96 max-w-[calc(100vw-2rem)] sheet-card border-l-4 border-l-turmeric shadow-lifted p-4 space-y-3"
    >
      <div className="space-y-1">
        <p className="text-caption font-mono uppercase text-turmeric-ink font-semibold">
          Session Expiring Soon · {countdownText}
        </p>
        <p className="text-caption font-ui text-ink-soft">
          For account security, inactive sessions sign out automatically. Click
          below to stay signed in.
        </p>
      </div>
      <div className="flex items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void expireSessionNow()}
          disabled={extending}
        >
          Sign Out
        </Button>
        <Button
          type="button"
          variant="lapis"
          size="sm"
          onClick={() => void handleStaySignedIn()}
          disabled={extending}
        >
          {extending ? "Extending..." : "Stay Signed In"}
        </Button>
      </div>
    </div>
  );
}
