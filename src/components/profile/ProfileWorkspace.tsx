"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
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
  streak_days: number;
  longest_streak_days: number;
}

export interface EntitlementItem {
  id: number;
  plan: string;
  status: string;
  valid_from: string;
  valid_until: string;
  exam_title: string | null;
}

export interface ProfileChangeRequestItem {
  id: number;
  requested_full_name: string | null;
  requested_username: string | null;
  requested_email: string | null;
  requested_phone: string | null;
  requested_city: string | null;
  reason: string;
  status: "pending" | "approved" | "rejected";
  admin_note: string;
  reviewed_at: string | null;
  created_at: string;
}

interface ProfileWorkspaceProps {
  profile: ProfileData;
  entitlements: EntitlementItem[];
  changeRequests: ProfileChangeRequestItem[];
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

function requestStatusStyle(status: ProfileChangeRequestItem["status"]): string {
  if (status === "approved") return "border-sabz-border bg-sabz-tint text-sabz";
  if (status === "rejected")
    return "border-sindoor-border bg-sindoor-tint text-sindoor";
  return "border-turmeric-border bg-turmeric-tint text-turmeric-ink";
}

function summarizeRequestedFields(req: ProfileChangeRequestItem): string[] {
  const parts: string[] = [];
  if (req.requested_full_name !== null)
    parts.push(`Full Name -> ${req.requested_full_name}`);
  if (req.requested_username !== null)
    parts.push(`Username -> @${req.requested_username}`);
  if (req.requested_email !== null) parts.push(`Email -> ${req.requested_email}`);
  if (req.requested_phone !== null)
    parts.push(`Phone -> ${req.requested_phone || "(clear)"}`);
  if (req.requested_city !== null) parts.push(`City -> ${req.requested_city}`);
  return parts;
}

export function ProfileWorkspace({
  profile,
  entitlements,
  changeRequests,
}: ProfileWorkspaceProps) {
  const router = useRouter();

  // Section 1: Locked Identity + Change Request Modal
  const [reqOpen, setReqOpen] = useState(false);
  const [reqFullName, setReqFullName] = useState(profile.full_name);
  const [reqUsername, setReqUsername] = useState(profile.username);
  const [reqEmail, setReqEmail] = useState(profile.email);
  const [reqPhone, setReqPhone] = useState(profile.phone);
  const [reqCity, setReqCity] = useState(profile.city);
  const [reqReason, setReqReason] = useState("");
  const [reqBusy, setReqBusy] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqSuccess, setReqSuccess] = useState<string | null>(null);

  // Section 2: Preferences & Password
  const [themePref, setThemePref] = useState<"system" | "kaghaz" | "lalten">(
    profile.preferred_theme
  );
  const [showUrdu, setShowUrdu] = useState(profile.show_urdu_default);
  const [savingPref, setSavingPref] = useState(false);
  const [prefNotice, setPrefNotice] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwNotice, setPwNotice] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);

  const hasPendingRequest = changeRequests.some((r) => r.status === "pending");

  function openChangeModal() {
    setReqFullName(profile.full_name);
    setReqUsername(profile.username);
    setReqEmail(profile.email);
    setReqPhone(profile.phone);
    setReqCity(profile.city);
    setReqReason("");
    setReqError(null);
    setReqOpen(true);
  }

  async function handleSubmitChangeRequest(e: React.FormEvent) {
    e.preventDefault();
    setReqError(null);

    if (reqReason.trim().length < 3) {
      setReqError("Please enter a short reason for your change request.");
      return;
    }

    setReqBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("request_profile_change", {
        p_payload: {
          full_name: reqFullName.trim(),
          username: reqUsername.trim().toLowerCase(),
          email: reqEmail.trim().toLowerCase(),
          phone: reqPhone.trim(),
          city: reqCity.trim(),
          reason: reqReason.trim(),
        },
      });
      if (error) throw new Error(error.message);

      setReqOpen(false);
      setReqSuccess(
        "Your identity change request has been sent to the administrator for review."
      );
      router.refresh();
    } catch (err) {
      setReqError(
        err instanceof Error
          ? err.message
          : "Could not submit profile change request."
      );
    } finally {
      setReqBusy(false);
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

  return (
    <div className="max-w-narrow space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-display-m sm:text-display-l text-ink">
          Candidate Profile &amp; Preferences
        </h1>
        <p className="text-body font-read text-ink-soft">
          View your verified identity details, study preferences, and active
          passes.
        </p>
      </div>

      {/* 1. Candidate Identity Card (Locked — Request Change via Admin) */}
      <section className="sheet-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3">
          <h2 className="text-section font-ui font-semibold text-ink">
            Candidate Identity
          </h2>
          <span className="text-caption font-mono text-ink-muted">
            Streak: {profile.streak_days}d · Best: {profile.longest_streak_days}d
          </span>
        </div>

        <p className="text-caption font-read text-ink-soft">
          Identity records are admin-verified and read-only. Submit a change
          request if your name, username, email, phone, or city needs updating.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="prof-fullname"
              className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
            >
              Full Name (locked)
            </label>
            <input
              id="prof-fullname"
              type="text"
              value={profile.full_name || "—"}
              readOnly
              className="w-full h-10 px-3 rounded-sm border border-rule bg-sunk text-ui font-ui text-ink-soft"
            />
          </div>

          <div>
            <label
              htmlFor="prof-username"
              className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
            >
              Username (locked)
            </label>
            <input
              id="prof-username"
              type="text"
              value={profile.username}
              readOnly
              className="w-full h-10 px-3 rounded-sm border border-rule bg-sunk text-ui font-mono text-ink-soft"
            />
          </div>

          <div>
            <label
              htmlFor="prof-email"
              className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
            >
              Email (locked)
            </label>
            <input
              id="prof-email"
              type="email"
              value={profile.email}
              readOnly
              className="w-full h-10 px-3 rounded-sm border border-rule bg-sunk text-ui font-mono text-ink-soft"
            />
          </div>

          <div>
            <label
              htmlFor="prof-phone"
              className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
            >
              Phone (locked)
            </label>
            <input
              id="prof-phone"
              type="text"
              value={profile.phone || "—"}
              readOnly
              className="w-full h-10 px-3 rounded-sm border border-rule bg-sunk text-ui font-mono text-ink-soft"
            />
          </div>

          <div>
            <label
              htmlFor="prof-city"
              className="block text-caption font-ui font-semibold uppercase text-ink-soft mb-1"
            >
              City (locked)
            </label>
            <input
              id="prof-city"
              type="text"
              value={profile.city}
              readOnly
              className="w-full h-10 px-3 rounded-sm border border-rule bg-sunk text-ui font-ui text-ink-soft"
            />
          </div>
        </div>

        {reqSuccess && (
          <p role="status" className="text-caption text-sabz font-medium">
            {reqSuccess}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <Button
            type="button"
            variant="lapis"
            size="md"
            disabled={hasPendingRequest}
            onClick={openChangeModal}
          >
            {hasPendingRequest
              ? "Change Request Pending Review"
              : "Request Profile Change"}
          </Button>
          {hasPendingRequest && (
            <span className="text-caption font-mono text-turmeric-ink">
              Waiting for admin approval
            </span>
          )}
        </div>

        {changeRequests.length > 0 && (
          <div className="pt-4 border-t border-rule space-y-2.5">
            <h3 className="text-caption font-mono uppercase text-ink-muted font-semibold">
              Recent Change Requests ({changeRequests.length})
            </h3>
            <ul className="divide-y divide-rule">
              {changeRequests.map((req) => (
                <li key={req.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-xs border text-caption font-mono uppercase font-semibold ${requestStatusStyle(
                        req.status
                      )}`}
                    >
                      {req.status}
                    </span>
                    <span className="text-caption font-mono text-ink-muted">
                      {formatDate(req.created_at)}
                    </span>
                  </div>
                  <p className="text-caption font-mono text-ink">
                    {summarizeRequestedFields(req).join(" · ")}
                  </p>
                  <p className="text-caption font-read text-ink-soft">
                    Reason: {req.reason}
                  </p>
                  {req.admin_note && (
                    <p className="text-caption font-ui text-ink-muted">
                      Admin note: {req.admin_note}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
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

      {/* Request Profile Change Modal */}
      <ConfirmDialog
        open={reqOpen}
        onClose={() => {
          if (!reqBusy) setReqOpen(false);
        }}
        title="Request Profile Change"
        description="Edit only the fields you want the administrator to update, and state your reason."
      >
        <form onSubmit={handleSubmitChangeRequest} className="space-y-3">
          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Full Name
            </label>
            <input
              type="text"
              maxLength={120}
              value={reqFullName}
              onChange={(e) => setReqFullName(e.target.value)}
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
            />
          </div>

          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Username
            </label>
            <input
              type="text"
              maxLength={32}
              value={reqUsername}
              onChange={(e) => setReqUsername(e.target.value)}
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui font-mono text-ink"
            />
          </div>

          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Email
            </label>
            <input
              type="email"
              value={reqEmail}
              onChange={(e) => setReqEmail(e.target.value)}
              className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui font-mono text-ink"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Phone
              </label>
              <input
                type="tel"
                maxLength={24}
                value={reqPhone}
                onChange={(e) => setReqPhone(e.target.value)}
                placeholder="03XX-XXXXXXX"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui font-mono text-ink"
              />
            </div>

            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                City
              </label>
              <input
                type="text"
                maxLength={80}
                value={reqCity}
                onChange={(e) => setReqCity(e.target.value)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
              />
            </div>
          </div>

          <div>
            <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
              Reason for Change (required)
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="Explain why these identity details need updating..."
              className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
            />
          </div>

          {reqError && (
            <p role="alert" className="text-caption text-sindoor">
              {reqError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-rule">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReqOpen(false)}
              disabled={reqBusy}
            >
              Cancel
            </Button>
            <Button type="submit" variant="lapis" size="sm" disabled={reqBusy}>
              {reqBusy ? "Submitting..." : "Submit Request"}
            </Button>
          </div>
        </form>
      </ConfirmDialog>
    </div>
  );
}
