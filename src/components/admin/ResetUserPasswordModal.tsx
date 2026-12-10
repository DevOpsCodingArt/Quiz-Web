"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import {
  generateTempPassword,
  validatePassword,
} from "@/lib/security/passwords";
import { formatAppError, safeReadJson } from "@/lib/errors/mapError";

interface ResetUserPasswordModalProps {
  open: boolean;
  onClose: () => void;
  targetUser: {
    id: string;
    username: string;
    email: string;
  };
  onReset: (msg: string) => void;
}

export function ResetUserPasswordModal({
  open,
  onClose,
  targetUser,
  onReset,
}: ResetUserPasswordModalProps) {
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneCreds, setDoneCreds] = useState<{
    email: string;
    password: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  function handleClose() {
    if (saving) return;
    setPassword("");
    setError(null);
    setDoneCreds(null);
    setCopied(false);
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const passwordErr = validatePassword(password);
    if (passwordErr) {
      setError(passwordErr);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/users/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: targetUser.id,
          password,
        }),
      });
      const data = await safeReadJson<{ error?: string; email?: string }>(res);
      if (!res.ok) {
        throw new Error(data?.error || "Failed to reset password.");
      }
      setDoneCreds({
        email: data?.email || targetUser.email,
        password,
      });
      onReset(`Updated login password for @${targetUser.username}.`);
    } catch (err) {
      setError(formatAppError(err, "Could not reset password."));
    } finally {
      setSaving(false);
    }
  }

  async function copyCredentials() {
    if (!doneCreds) return;
    const text = `Email: ${doneCreds.email}\nNew Temporary Password: ${doneCreds.password}\nSign in at: /login (change password on /profile)`;
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onClose={handleClose}
      title={`Set Temp Password · @${targetUser.username}`}
      description="Issue a new login password for this account without needing their old password."
    >
      {doneCreds ? (
        <div className="space-y-4">
          <div className="rounded-sm border border-sabz-border bg-sabz-tint p-3.5 text-caption font-mono text-ink space-y-1">
            <div>Email: {doneCreds.email}</div>
            <div>New Password: {doneCreds.password}</div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={copyCredentials}>
              {copied ? "Copied ✓" : "Copy Credentials"}
            </Button>
            <Button variant="lapis" size="sm" onClick={handleClose}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Temporary Password
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                required
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 chars or click Generate"
                className="flex-1 h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPassword(generateTempPassword())}
              >
                Generate
              </Button>
            </div>
          </div>

          {error && <p className="text-caption text-sindoor">{error}</p>}

          <div className="flex justify-end gap-2 pt-2 border-t border-rule">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClose}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" variant="lapis" size="sm" disabled={saving}>
              {saving ? "Updating..." : "Set Password"}
            </Button>
          </div>
        </form>
      )}
    </ConfirmDialog>
  );
}
