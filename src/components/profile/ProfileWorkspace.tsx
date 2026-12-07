"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { MyJobSummary } from "@/lib/types/candidate";
import {
  DEFAULT_NOTIFICATION_PREFS,
  type NotificationPrefs,
} from "@/lib/types/notifications";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";

export interface ProfileData {
  id: string;
  username: string;
  email: string;
  full_name: string;
  phone: string;
  city: string;
  preferred_theme: "system" | "kaghaz" | "lalten";
  show_urdu_default: boolean;
  notification_prefs?: NotificationPrefs;
  streak_days: number;
  longest_streak_days: number;
  deletion_requested_at: string | null;
}

export interface EntitlementItem {
  id: number;
  plan: string;
  status: string;
  valid_from: string;
  valid_until: string;
  exam_title: string | null;
}

interface ProfileWorkspaceProps {
  profile: ProfileData;
  entitlements: EntitlementItem[];
  enrolledJobs: MyJobSummary[];
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-PK", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function ProfileWorkspace({
  profile,
  entitlements,
  enrolledJobs,
}: ProfileWorkspaceProps) {
  const router = useRouter();

  // Section 1: Identity
  const [fullName, setFullName] = useState(profile.full_name);
  const [username, setUsername] = useState(profile.username);
  const [phone, setPhone] = useState(profile.phone);
  const [city, setCity] = useState(profile.city);
  const [savingId, setSavingId] = useState(false);
  const [idNotice, setIdNotice] = useState<string | null>(null);
  const [idError, setIdError] = useState<string | null>(null);

  // Section 2: Preferences & Password
  const [themePref, setThemePref] = useState<"system" | "kaghaz" | "lalten">(
    profile.preferred_theme
  );
  const [showUrdu, setShowUrdu] = useState(profile.show_urdu_default);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(
    profile.notification_prefs ?? DEFAULT_NOTIFICATION_PREFS
  );
  const [savingNotifPrefs, setSavingNotifPrefs] = useState(false);
  const [notifPrefNotice, setNotifPrefNotice] = useState<string | null>(null);
  const [savingPref, setSavingPref] = useState(false);
  const [prefNotice, setPrefNotice] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwNotice, setPwNotice] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);

  // Section 4: Reset, Export, Deletion
  const [resetExamId, setResetExamId] = useState<number>(
    enrolledJobs[0]?.exam_id ?? 0
  );
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [confirmSlugInput, setConfirmSlugInput] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletionRequestedAt, setDeletionRequestedAt] = useState<string | null>(
    profile.deletion_requested_at
  );

  const selectedResetJob = enrolledJobs.find((j) => j.exam_id === resetExamId);

  async function handleSaveIdentity(e: React.FormEvent) {
    e.preventDefault();
    setSavingId(true);
    setIdNotice(null);
    setIdError(null);
    try {
      const cleanUser = username.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,32}$/.test(cleanUser)) {
        throw new Error(
          "Username must be 3–32 characters using lowercase letters, numbers, or underscores."
        );
      }
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase
        .from("profiles")
        .update({
          full_name: fullName.trim(),
          username: cleanUser,
          phone: phone.trim() || null,
          city: city.trim() || "Lahore",
        })
        .eq("id", profile.id);
      if (error) throw new Error(error.message);
      setUsername(cleanUser);
      setIdNotice("Profile details updated.");
      router.refresh();
    } catch (err) {
      setIdError(
        err instanceof Error ? err.message : "Could not update profile."
      );
    } finally {
      setSavingId(false);
    }
  }

  async function handleSavePreferences() {
    setSavingPref(true);
    setPrefNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase
        .from("profiles")
        .update({
          preferred_theme: themePref,
          show_urdu_default: showUrdu,
        })
        .eq("id", profile.id);
      if (error) throw new Error(error.message);

      // Sync active browser theme immediately
      try {
        const root = document.documentElement;
        if (themePref === "system") {
          window.localStorage.removeItem("tayyari-theme");
          root.removeAttribute("data-theme");
        } else {
          window.localStorage.setItem("tayyari-theme", themePref);
          root.setAttribute("data-theme", themePref);
        }
      } catch {
        // Ignore storage errors
      }

      setPrefNotice("Study & appearance preferences saved.");
    } catch (err) {
      setPrefNotice(
        err instanceof Error ? err.message : "Could not save preferences."
      );
    } finally {
      setSavingPref(false);
    }
  }

  async function handleSaveNotifPrefs() {
    setSavingNotifPrefs(true);
    setNotifPrefNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.rpc(
        "update_my_notification_prefs",
        { p_prefs: notifPrefs }
      );
      if (error) throw new Error(error.message);
      if (data && typeof data === "object") {
        setNotifPrefs(data as NotificationPrefs);
      }
      setNotifPrefNotice("Notification preferences saved.");
      window.dispatchEvent(new Event("tayyari:notif-refresh"));
    } catch (err) {
      setNotifPrefNotice(
        err instanceof Error ? err.message : "Could not save notification preferences."
      );
    } finally {
      setSavingNotifPrefs(false);
    }
  }

  async function handlePasswordUpdate(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwNotice(null);
    if (newPassword.length < 8) {
      setPwError("New password must be at least 8 characters.");
      return;
    }
    setPwSaving(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) throw new Error(error.message);
      setNewPassword("");
      setPwNotice("Password updated successfully.");
    } catch (err) {
      setPwError(
        err instanceof Error ? err.message : "Could not update password."
      );
    } finally {
      setPwSaving(false);
    }
  }

  async function handleConfirmResetJob() {
    if (!selectedResetJob) return;
    setResetting(true);
    setResetError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("reset_my_job_progress", {
        p_exam_id: selectedResetJob.exam_id,
        p_confirm_slug: confirmSlugInput.trim(),
      });
      if (error) throw new Error(error.message);
      setResetModalOpen(false);
      setConfirmSlugInput("");
      setResetSuccess(
        `Reset all progress for ${selectedResetJob.short_title}. Other job tracks remain untouched.`
      );
      router.refresh();
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : "Could not reset job progress."
      );
    } finally {
      setResetting(false);
    }
  }

  async function handleExportData() {
    setExporting(true);
    setExportError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.rpc("export_my_data");
      if (error) throw new Error(error.message);

      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "tayyari-data-export.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Data export failed."
      );
    } finally {
      setExporting(false);
    }
  }

  async function handleRequestDeletion() {
    setDeleting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("request_account_deletion");
      if (error) throw new Error(error.message);
      setDeletionRequestedAt(new Date().toISOString());
      setDeleteOpen(false);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="max-w-narrow space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-display-m sm:text-display-l text-ink">
          Candidate Profile &amp; Preferences
        </h1>
        <p className="text-body font-read text-ink-soft">
          Manage your identity, appearance, active passes, and personal data.
        </p>
      </div>

      {/* 1. Candidate Identity Card */}
      <section className="sheet-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3">
          <h2 className="text-section font-ui font-semibold text-ink">
            Candidate Identity
          </h2>
          <span className="text-caption font-mono text-ink-muted">
            Streak: {profile.streak_days}d · Best: {profile.longest_streak_days}d
          </span>
        </div>

        <form onSubmit={handleSaveIdentity} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="prof-fullname"
                className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
              >
                Full Name
              </label>
              <input
                id="prof-fullname"
                type="text"
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="prof-username"
                className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
              >
                Username
              </label>
              <input
                id="prof-username"
                type="text"
                maxLength={32}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-mono text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="prof-email"
                className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
              >
                Email (read-only)
              </label>
              <input
                id="prof-email"
                type="email"
                value={profile.email}
                readOnly
                className="w-full h-10 px-3 rounded-sm border border-rule bg-sunk text-ui font-mono text-ink-muted"
              />
            </div>

            <div>
              <label
                htmlFor="prof-phone"
                className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
              >
                Phone (optional)
              </label>
              <input
                id="prof-phone"
                type="tel"
                maxLength={24}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="03XX-XXXXXXX"
                className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-mono text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="prof-city"
                className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
              >
                City
              </label>
              <input
                id="prof-city"
                type="text"
                maxLength={80}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
              />
            </div>
          </div>

          {idError && (
            <p role="alert" className="text-caption text-sindoor">
              {idError}
            </p>
          )}
          {idNotice && (
            <p className="text-caption text-sabz font-medium">{idNotice}</p>
          )}

          <Button type="submit" variant="lapis" size="md" disabled={savingId}>
            {savingId ? "Saving..." : "Save Identity"}
          </Button>
        </form>
      </section>

      {/* 2. Study & Appearance Preferences + Password */}
      <section className="sheet-card p-5 sm:p-6 space-y-5">
        <h2 className="text-section font-ui font-semibold text-ink border-b border-rule pb-3">
          Study &amp; Appearance Preferences
        </h2>

        <div className="space-y-4">
          <div className="space-y-2">
            <span className="block text-caption font-ui font-semibold uppercase text-ink-soft">
              Paper Theme
            </span>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { k: "system", l: "System" },
                  { k: "kaghaz", l: "Kaghaz (Light Paper)" },
                  { k: "lalten", l: "Lalten (Dark Lantern)" },
                ] as const
              ).map((t) => (
                <button
                  key={t.k}
                  type="button"
                  onClick={() => setThemePref(t.k)}
                  className={`min-h-10 px-3.5 rounded-sm border text-caption font-ui font-semibold cursor-pointer ${
                    themePref === t.k
                      ? "border-lapis bg-lapis text-on-lapis"
                      : "border-rule bg-sunk text-ink-soft hover:text-ink"
                  }`}
                >
                  {t.l}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-ui font-ui text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={showUrdu}
              onChange={(e) => setShowUrdu(e.target.checked)}
              className="accent-lapis"
            />
            <span>
              Show Urdu question stem automatically when available on an MCQ
            </span>
          </label>

          {prefNotice && (
            <p className="text-caption text-sabz font-medium">{prefNotice}</p>
          )}

          <Button
            variant="lapis"
            size="sm"
            onClick={handleSavePreferences}
            disabled={savingPref}
          >
            {savingPref ? "Saving..." : "Save Preferences"}
          </Button>
        </div>

        <form
          onSubmit={handlePasswordUpdate}
          className="pt-4 border-t border-rule space-y-3"
        >
          <span className="block text-caption font-ui font-semibold uppercase text-ink-soft">
            Change Password
          </span>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="password"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 characters)"
              aria-label="New password"
              className="flex-1 h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
            />
            <Button type="submit" variant="outline" size="sm" disabled={pwSaving}>
              {pwSaving ? "Updating..." : "Update Password"}
            </Button>
          </div>
          {pwError && <p className="text-caption text-sindoor">{pwError}</p>}
          {pwNotice && (
            <p className="text-caption text-sabz font-medium">{pwNotice}</p>
          )}
        </form>
      </section>

      {/* 2b. Notification Preferences */}
      <section
        id="notif-prefs"
        className="sheet-card p-5 sm:p-6 space-y-4"
      >
        <h2 className="text-section font-ui font-semibold text-ink border-b border-rule pb-3">
          Notification &amp; Update Preferences
        </h2>
        <p className="text-caption font-read text-ink-soft">
          Control optional announcements. Urgent maintenance, account notices, and
          answer-key re-grade alerts are always delivered.
        </p>

        <div className="space-y-2.5 text-ui font-ui text-ink">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={notifPrefs.product_updates}
              onChange={(e) =>
                setNotifPrefs((p) => ({
                  ...p,
                  product_updates: e.target.checked,
                }))
              }
              className="accent-lapis"
            />
            <span>Platform &amp; Feature Updates</span>
          </label>

          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={notifPrefs.exam_alerts}
              onChange={(e) =>
                setNotifPrefs((p) => ({ ...p, exam_alerts: e.target.checked }))
              }
              className="accent-lapis"
            />
            <span>Exam Date &amp; Job Schedule Alerts</span>
          </label>

          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={notifPrefs.announcements}
              onChange={(e) =>
                setNotifPrefs((p) => ({
                  ...p,
                  announcements: e.target.checked,
                }))
              }
              className="accent-lapis"
            />
            <span>General Platform Announcements</span>
          </label>

          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={notifPrefs.due_reviews}
              onChange={(e) =>
                setNotifPrefs((p) => ({ ...p, due_reviews: e.target.checked }))
              }
              className="accent-lapis"
            />
            <span>Spaced-Review &amp; Study Reminders</span>
          </label>
        </div>

        {notifPrefNotice && (
          <p className="text-caption text-sabz font-medium">{notifPrefNotice}</p>
        )}

        <Button
          variant="lapis"
          size="sm"
          onClick={handleSaveNotifPrefs}
          disabled={savingNotifPrefs}
        >
          {savingNotifPrefs ? "Saving..." : "Save Notification Preferences"}
        </Button>
      </section>

      {/* 3. Active Passes & Plan Status */}
      <section className="sheet-card p-5 sm:p-6 space-y-3">
        <h2 className="text-section font-ui font-semibold text-ink border-b border-rule pb-3">
          Active Passes &amp; Plan Status
        </h2>

        {entitlements.length === 0 ? (
          <div className="rounded-sm border border-rule bg-sunk p-4 space-y-1">
            <p className="text-ui font-ui font-semibold text-ink">
              Free Plan Active
            </p>
            <p className="text-caption font-mono text-ink-soft">
              Includes 30 Prepare MCQs/day · 1 Full Mock per job · 1 active job
              track · Free explanations forever.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-rule">
            {entitlements.map((ent) => (
              <li
                key={ent.id}
                className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <span className="text-ui font-ui font-semibold text-ink uppercase">
                    {ent.plan.replace("_", " ")}
                  </span>
                  {ent.exam_title && (
                    <span className="ml-2 text-caption font-ui text-ink-soft">
                      · {ent.exam_title}
                    </span>
                  )}
                  <p className="text-caption font-mono text-ink-muted">
                    Valid until {formatDate(ent.valid_until)}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-xs border border-sabz-border bg-sabz-tint text-sabz text-caption font-mono uppercase font-semibold">
                  {ent.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 4. Data, Per-Job Reset & Account Privacy Zone */}
      <section className="sheet-card border-sindoor-border p-5 sm:p-6 space-y-5">
        <h2 className="text-section font-ui font-semibold text-sindoor border-b border-rule pb-3">
          Data, Per-Job Reset &amp; Privacy
        </h2>

        {/* Reset One Job */}
        {enrolledJobs.length > 0 && (
          <div className="space-y-2">
            <p className="text-ui font-ui font-semibold text-ink">
              Reset One Job&apos;s Progress
            </p>
            <p className="text-caption font-read text-ink-soft">
              Wipes sessions, mock attempts, and mastery strictly for the
              selected job. Your other jobs remain untouched.
            </p>
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <select
                aria-label="Select job to reset"
                value={resetExamId}
                onChange={(e) => setResetExamId(Number(e.target.value))}
                className="flex-1 h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
              >
                {enrolledJobs.map((j) => (
                  <option key={j.exam_id} value={j.exam_id}>
                    {j.title} ({j.slug})
                  </option>
                ))}
              </select>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setResetError(null);
                  setConfirmSlugInput("");
                  setResetModalOpen(true);
                }}
              >
                Reset Selected Job
              </Button>
            </div>
            {resetSuccess && (
              <p className="text-caption text-sabz font-medium">
                {resetSuccess}
              </p>
            )}
          </div>
        )}

        {/* Export Data */}
        <div className="pt-4 border-t border-rule flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-ui font-ui font-semibold text-ink">
              Download My Data (JSON)
            </p>
            <p className="text-caption font-read text-ink-soft">
              Export your profile, enrollments, stats, attempts, and study notes
              (rate-limited to 3 exports/hour).
            </p>
            {exportError && (
              <p className="text-caption text-sindoor mt-1">{exportError}</p>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportData}
            disabled={exporting}
          >
            {exporting ? "Exporting..." : "Download JSON"}
          </Button>
        </div>

        {/* Account Deletion */}
        <div className="pt-4 border-t border-rule flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-ui font-ui font-semibold text-ink">
              Account Deletion Request
            </p>
            {deletionRequestedAt ? (
              <p className="text-caption font-mono text-sindoor">
                Deletion requested on {formatDate(deletionRequestedAt)}. Contact
                support if you wish to cancel.
              </p>
            ) : (
              <p className="text-caption font-read text-ink-soft">
                Records an official account deletion request with support.
              </p>
            )}
          </div>
          {!deletionRequestedAt && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteOpen(true)}
            >
              Request Deletion
            </Button>
          )}
        </div>
      </section>

      {/* Per-Job Reset Confirmation Modal */}
      <ConfirmDialog
        open={resetModalOpen && Boolean(selectedResetJob)}
        onClose={() => setResetModalOpen(false)}
        title={`Reset ${selectedResetJob?.short_title ?? "Job"} Progress?`}
        description="This permanently clears your sessions, mocks, and mastery for this single job."
      >
        <div className="space-y-4">
          <p className="text-caption font-ui text-ink-soft">
            Type{" "}
            <code className="px-1.5 py-0.5 rounded-xs bg-sunk border border-rule text-ink">
              {selectedResetJob?.slug}
            </code>{" "}
            to confirm:
          </p>
          <input
            type="text"
            value={confirmSlugInput}
            onChange={(e) => setConfirmSlugInput(e.target.value)}
            placeholder={selectedResetJob?.slug}
            className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-mono text-ink"
          />
          {resetError && (
            <p role="alert" className="text-caption text-sindoor">
              {resetError}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-rule">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setResetModalOpen(false)}
              disabled={resetting}
            >
              Cancel
            </Button>
            <Button
              variant="lapis"
              size="sm"
              disabled={
                resetting ||
                confirmSlugInput.trim() !== selectedResetJob?.slug
              }
              onClick={handleConfirmResetJob}
            >
              {resetting ? "Resetting..." : "Confirm Permanent Reset"}
            </Button>
          </div>
        </div>
      </ConfirmDialog>

      {/* Account Deletion Modal */}
      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Request Account Deletion?"
        description="We will flag your account for permanent removal and stop future study emails."
      >
        <div className="flex justify-end gap-2 pt-2 border-t border-rule">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDeleteOpen(false)}
            disabled={deleting}
          >
            Cancel
          </Button>
          <Button
            variant="lapis"
            size="sm"
            onClick={handleRequestDeletion}
            disabled={deleting}
          >
            {deleting ? "Recording..." : "Submit Deletion Request"}
          </Button>
        </div>
      </ConfirmDialog>
    </div>
  );
}
