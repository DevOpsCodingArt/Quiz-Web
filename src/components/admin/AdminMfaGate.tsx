"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { AdminWhoAmI } from "@/lib/types/admin";
import { Button } from "@/components/ui/Button";

interface AdminMfaGateProps {
  whoami: AdminWhoAmI;
  nextPath: string;
}

type MfaMode = "loading" | "verified" | "enroll" | "verify";

export function AdminMfaGate({ whoami, nextPath }: AdminMfaGateProps) {
  const router = useRouter();
  const [mode, setMode] = useState<MfaMode>(
    whoami.mfa_verified ? "verified" : "loading"
  );
  const [factorId, setFactorId] = useState<string>("");
  const [qrSvgDataUrl, setQrSvgDataUrl] = useState<string>("");
  const [manualSecret, setManualSecret] = useState<string>("");
  const [code, setCode] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (whoami.mfa_verified) return;
    let mounted = true;

    async function initMfa() {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data: factors, error: listErr } =
          await supabase.auth.mfa.listFactors();
        if (listErr) throw new Error(listErr.message);

        const verifiedTotp = (factors?.totp ?? []).find(
          (f) => f.status === "verified"
        );

        if (verifiedTotp) {
          if (!mounted) return;
          setFactorId(verifiedTotp.id);
          setMode("verify");
          return;
        }

        // Remove any unverified stale TOTP enrollments first so enroll succeeds cleanly
        const unverified = (factors?.all ?? []).filter(
          (f) => f.factor_type === "totp" && f.status === "unverified"
        );
        for (const f of unverified) {
          await supabase.auth.mfa.unenroll({ factorId: f.id });
        }

        const { data: enrolled, error: enrollErr } =
          await supabase.auth.mfa.enroll({
            factorType: "totp",
            friendlyName: "Tayyari Control Room",
          });
        if (enrollErr || !enrolled) {
          throw new Error(enrollErr?.message || "Could not start MFA setup.");
        }

        if (!mounted) return;
        setFactorId(enrolled.id);
        setQrSvgDataUrl(enrolled.totp.qr_code);
        setManualSecret(enrolled.totp.secret);
        setMode("enroll");
      } catch (err) {
        if (!mounted) return;
        setError(
          err instanceof Error
            ? err.message
            : "MFA initialization failed. Ensure TOTP MFA is enabled in Supabase Auth."
        );
        setMode("verify");
      }
    }

    void initMfa();
    return () => {
      mounted = false;
    };
  }, [whoami.mfa_verified]);

  async function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    const digits = code.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(digits)) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    if (!factorId) {
      setError("MFA factor not initialized. Reload this page to retry.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: digits,
      });
      if (verifyErr) throw new Error(verifyErr.message);

      // Force refresh JWT so server routes receive aal2 cookie immediately
      await supabase.auth.refreshSession();
      router.push(nextPath.startsWith("/admin") ? nextPath : "/admin");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Invalid code. Please try again."
      );
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-6">
      <div className="gazette-frame p-6 sm:p-7 space-y-5">
        <div className="space-y-1 border-b border-rule pb-3">
          <p className="text-caption font-mono uppercase tracking-wider text-sindoor font-semibold">
            Control Room Security Gate · AAL2 Required
          </p>
          <h1 className="font-display text-display-m text-ink">
            {mode === "verified"
              ? "MFA Session Verified"
              : mode === "enroll"
                ? "Set Up Authenticator MFA"
                : "Verify Staff Authenticator"}
          </h1>
          <p className="text-caption font-ui text-ink-soft">
            Role: <strong className="font-mono uppercase">{whoami.role}</strong>{" "}
            · Current Assurance:{" "}
            <strong className="font-mono uppercase">{whoami.aal}</strong>
          </p>
        </div>

        {mode === "loading" && (
          <p className="text-ui font-ui text-ink-soft py-4">
            Checking authenticator factors...
          </p>
        )}

        {mode === "verified" && (
          <div className="space-y-4">
            <p className="text-ui font-ui text-sabz font-medium">
              Your session is verified at AAL2. All Control Room analytics and
              audited governance actions are unlocked.
            </p>
            <Link
              href={nextPath.startsWith("/admin") ? nextPath : "/admin"}
              className="btn-lapis inline-flex items-center justify-center w-full min-h-11 text-ui font-ui font-semibold"
            >
              Enter Control Room →
            </Link>
          </div>
        )}

        {mode === "enroll" && (
          <div className="space-y-4">
            <p className="text-caption font-ui text-ink-soft">
              Scan this QR code with Google Authenticator, Authy, or 1Password,
              then enter the 6-digit code below.
            </p>

            {qrSvgDataUrl && (
              <div className="flex justify-center p-4 rounded-sm border border-rule bg-sheet">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrSvgDataUrl}
                  alt="TOTP Authenticator QR Code"
                  width={180}
                  height={180}
                  className="size-44"
                />
              </div>
            )}

            {manualSecret && (
              <div className="rounded-sm border border-rule bg-sunk p-3 space-y-1">
                <span className="block text-caption font-ui uppercase text-ink-muted">
                  Manual Setup Key
                </span>
                <div className="flex items-center justify-between gap-2">
                  <code className="text-caption font-mono text-ink break-all">
                    {manualSecret}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(manualSecret);
                      setCopied(true);
                    }}
                    className="text-caption font-ui font-semibold text-lapis hover:underline shrink-0 cursor-pointer"
                  >
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {(mode === "enroll" || mode === "verify") && (
          <form onSubmit={handleVerifyCode} className="space-y-4">
            <div>
              <label
                htmlFor="totp-code"
                className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
              >
                6-Digit Authenticator Code
              </label>
              <input
                id="totp-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))
                }
                placeholder="000000"
                className="w-full h-12 px-4 rounded-sm border border-rule bg-paper text-display-m font-mono text-center tracking-widest text-ink"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="text-caption font-ui text-sindoor bg-sindoor-tint border border-sindoor-border rounded-sm px-3 py-2"
              >
                {error}
              </p>
            )}

            <Button
              type="submit"
              variant="lapis"
              size="lg"
              disabled={submitting || code.length < 6}
              className="w-full"
            >
              {submitting ? "Verifying..." : "Verify & Unlock Control Room →"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
