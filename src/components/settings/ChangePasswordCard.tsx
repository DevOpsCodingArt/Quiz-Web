"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { validatePasswordChange } from "@/lib/security/passwords";
import { Button } from "@/components/ui/Button";

interface ChangePasswordCardProps {
  userEmail: string;
  title?: string;
  description?: string;
}

export function ChangePasswordCard({
  userEmail,
  title = "Change Password",
  description = "Verify your current password before setting a new one.",
}: ChangePasswordCardProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const validationError = validatePasswordChange({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    if (!userEmail) {
      setError("Account email is missing; please contact an administrator.");
      return;
    }

    setSaving(true);
    try {
      const supabase = createSupabaseBrowserClient();

      // Re-authenticate with current password so an unattended open tab cannot change credentials
      const { error: reauthError } = await supabase.auth.signInWithPassword({
        email: userEmail,
        password: currentPassword,
      });
      if (reauthError) {
        setError("Current password is incorrect.");
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateError) {
        throw new Error(updateError.message);
      }

      if (signOutOthers) {
        try {
          await supabase.auth.signOut({ scope: "others" });
        } catch {
          // Non-blocking: password update already succeeded
        }
      }

      try {
        await supabase.rpc("log_user_activity", {
          p_event_type: "profile_update",
          p_exam_id: null,
          p_path:
            typeof window !== "undefined" ? window.location.pathname : "/profile",
          p_metadata: { action: "password_change" },
        });
      } catch {
        // Non-blocking telemetry
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice(
        signOutOthers
          ? "Password updated and other active sessions signed out."
          : "Password updated successfully."
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update password."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      id="password-settings"
      className="sheet-card p-5 sm:p-6 space-y-4"
    >
      <div className="border-b border-rule pb-3 space-y-1">
        <h2 className="text-section font-ui font-semibold text-ink">{title}</h2>
        <p className="text-caption font-ui text-ink-soft">{description}</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3.5 max-w-md">
        <div>
          <label
            htmlFor="pw-current"
            className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
          >
            Current Password
          </label>
          <input
            id="pw-current"
            type="password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Enter current password"
            className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
          />
        </div>

        <div>
          <label
            htmlFor="pw-new"
            className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
          >
            New Password
          </label>
          <input
            id="pw-new"
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Minimum 8 characters"
            className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
          />
        </div>

        <div>
          <label
            htmlFor="pw-confirm"
            className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
          >
            Confirm New Password
          </label>
          <input
            id="pw-confirm"
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
            className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
          />
        </div>

        <label className="flex items-center gap-2 text-caption font-ui text-ink-soft cursor-pointer">
          <input
            type="checkbox"
            checked={signOutOthers}
            onChange={(e) => setSignOutOthers(e.target.checked)}
            className="accent-lapis"
          />
          <span>Sign out all other active devices &amp; sessions</span>
        </label>

        {error && (
          <p role="alert" className="text-caption text-sindoor font-medium">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-caption text-sabz font-medium">
            {notice}
          </p>
        )}

        <Button type="submit" variant="lapis" size="sm" disabled={saving}>
          {saving ? "Updating..." : "Update Password"}
        </Button>
      </form>
    </section>
  );
}
