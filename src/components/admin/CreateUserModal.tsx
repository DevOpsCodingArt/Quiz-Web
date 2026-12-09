"use client";

import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import type { StaffExamRow } from "@/lib/types/admin";

interface CreateUserModalProps {
  open: boolean;
  onClose: () => void;
  exams: StaffExamRow[];
  onCreated: (summary: {
    userId: string;
    email: string;
    username: string;
  }) => void;
}

function generateTempPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#";
  const bytes = new Uint8Array(12);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function suggestUsername(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 28);
}

const VALIDITY_PRESETS = [
  { days: 30, label: "30 Days" },
  { days: 90, label: "90 Days" },
  { days: 365, label: "1 Year" },
  { days: 36500, label: "Lifetime" },
] as const;

export function CreateUserModal({
  open,
  onClose,
  exams,
  onCreated,
}: CreateUserModalProps) {
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("Lahore");
  const [role, setRole] = useState<"candidate" | "moderator" | "support">(
    "candidate"
  );

  const firstPublished = exams.find((e) => e.is_published);
  const [enrollIds, setEnrollIds] = useState<number[]>(
    firstPublished ? [firstPublished.id] : []
  );
  const [accessMode, setAccessMode] = useState<
    "free_standard" | "free_full_access" | "paid_pass"
  >("free_standard");
  const [accessScope, setAccessScope] = useState<"all_access" | "jobs">(
    "all_access"
  );
  const [accessExamIds, setAccessExamIds] = useState<number[]>(
    firstPublished ? [firstPublished.id] : []
  );
  const [validDays, setValidDays] = useState<number>(90);
  const [amountPkr, setAmountPkr] = useState<number>(1000);
  const [paymentRef, setPaymentRef] = useState("");
  const [reason, setReason] = useState("Created from Superadmin Control Room");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdCreds, setCreatedCreds] = useState<{
    email: string;
    username: string;
    password: string;
    accessMode: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  function resetAll() {
    setFullName("");
    setUsername("");
    setUsernameTouched(false);
    setEmail("");
    setPassword("");
    setPhone("");
    setCity("Lahore");
    setRole("candidate");
    setEnrollIds(firstPublished ? [firstPublished.id] : []);
    setAccessMode("free_standard");
    setAccessScope("all_access");
    setAccessExamIds(firstPublished ? [firstPublished.id] : []);
    setValidDays(90);
    setAmountPkr(1000);
    setPaymentRef("");
    setReason("Created from Superadmin Control Room");
    setError(null);
    setCreatedCreds(null);
    setCopied(false);
  }

  function toggleId(list: number[], setList: (next: number[]) => void, id: number) {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  function handleFullNameChange(val: string) {
    setFullName(val);
    if (!usernameTouched) {
      setUsername(suggestUsername(val));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (
      accessMode !== "free_standard" &&
      accessScope === "jobs" &&
      accessExamIds.length === 0
    ) {
      setError("Select at least one published job track for Specific Job(s) access.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/admin/users/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          username: username.trim().toLowerCase(),
          email: email.trim().toLowerCase(),
          password,
          phone: phone.trim(),
          city: city.trim() || "Lahore",
          role,
          enroll_exam_ids: enrollIds,
          access_mode: accessMode,
          access_scope: accessScope,
          access_exam_ids: accessScope === "jobs" ? accessExamIds : enrollIds,
          valid_days: validDays,
          amount_pkr: accessMode === "paid_pass" ? amountPkr : 0,
          payment_ref: paymentRef.trim(),
          reason: reason.trim(),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        user_id?: string;
        email?: string;
        username?: string;
      };
      if (!res.ok || !data.user_id) {
        throw new Error(data.error || "Could not create user.");
      }

      setCreatedCreds({
        email: data.email || email.trim().toLowerCase(),
        username: data.username || username.trim().toLowerCase(),
        password,
        accessMode,
      });
      onCreated({
        userId: data.user_id,
        email: data.email || email,
        username: data.username || username,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create user.");
    } finally {
      setBusy(false);
    }
  }

  async function copyCredentials() {
    if (!createdCreds) return;
    const text = `Email: ${createdCreds.email}\nUsername: @${createdCreds.username}\nPassword: ${createdCreds.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onClose={() => {
        if (!busy) {
          resetAll();
          onClose();
        }
      }}
      title="Create User & Assign Access"
      description="Create an immediately active account and set Free Tier, Complimentary Free Full Access, or Paid Pass permissions."
      maxWidthClass="max-w-2xl"
    >
      {createdCreds ? (
        <div className="space-y-4">
          <div className="p-4 rounded-sm border border-sabz-border bg-sabz-tint space-y-2 text-ui">
            <p className="font-semibold text-sabz">
              Account created &amp; ready to log in immediately
            </p>
            <div className="font-mono text-caption text-ink space-y-1">
              <div>Email: {createdCreds.email}</div>
              <div>Username: @{createdCreds.username}</div>
              <div>Password: {createdCreds.password}</div>
              <div>Access Mode: {createdCreds.accessMode.replace(/_/g, " ")}</div>
            </div>
          </div>

          <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-rule">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={copyCredentials}
            >
              {copied ? "Copied ✓" : "Copy Login Credentials"}
            </Button>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetAll}
              >
                Create Another
              </Button>
              <Button
                type="button"
                variant="lapis"
                size="sm"
                onClick={() => {
                  resetAll();
                  onClose();
                }}
              >
                Done
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Full Name
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => handleFullNameChange(e.target.value)}
                placeholder="e.g. Candidate Name"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
              />
            </div>

            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Username
              </label>
              <input
                type="text"
                required
                pattern="[a-z0-9_]{3,32}"
                value={username}
                onChange={(e) => {
                  setUsernameTouched(true);
                  setUsername(e.target.value.toLowerCase());
                }}
                placeholder="candidate_handle"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
            </div>

            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="candidate@example.com"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
            </div>

            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Password
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  required
                  minLength={8}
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

            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Phone (optional)
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0300-1234567"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                  City
                </label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-ui text-ink"
                />
              </div>
              <div>
                <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                  Role
                </label>
                <select
                  value={role}
                  onChange={(e) =>
                    setRole(
                      e.target.value as "candidate" | "moderator" | "support"
                    )
                  }
                  className="w-full h-9 px-2 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
                >
                  <option value="candidate">Candidate</option>
                  <option value="moderator">Moderator</option>
                  <option value="support">Support</option>
                </select>
              </div>
            </div>
          </div>

          {exams.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-rule">
              <span className="block text-caption font-semibold uppercase text-ink-soft">
                Pre-Enroll in Job Tracks
              </span>
              <div className="flex flex-wrap gap-2">
                {exams.map((ex) => {
                  const checked = enrollIds.includes(ex.id);
                  return (
                    <button
                      key={ex.id}
                      type="button"
                      disabled={!ex.is_published}
                      title={!ex.is_published ? "Publish job before enrolling candidates" : undefined}
                      onClick={() => toggleId(enrollIds, setEnrollIds, ex.id)}
                      className={`px-2.5 py-1 rounded-sm border text-caption font-mono transition-colors ${
                        !ex.is_published
                          ? "border-rule bg-paper text-ink-muted opacity-50 cursor-not-allowed"
                          : checked
                            ? "border-lapis bg-lapis-tint text-lapis font-semibold cursor-pointer"
                            : "border-rule bg-sunk text-ink-soft hover:text-ink cursor-pointer"
                      }`}
                    >
                      {checked ? "✓ " : ""}
                      {ex.short_title}
                      {!ex.is_published ? " [Draft]" : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2.5 pt-2 border-t border-rule">
            <span className="block text-caption font-semibold uppercase text-ink-soft">
              Access &amp; Entitlement Level
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    k: "free_standard",
                    t: "Free Standard Tier",
                    d: "Default free trial limits + open 0-PKR jobs.",
                  },
                  {
                    k: "free_full_access",
                    t: "Free Full Access",
                    d: "Complimentary PKR 0 unlimited unlock.",
                  },
                  {
                    k: "paid_pass",
                    t: "Paid Pass",
                    d: "Records paid PKR fee & unlocks full mocks.",
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.k}
                  type="button"
                  onClick={() => setAccessMode(opt.k)}
                  className={`p-2.5 rounded-sm border text-left cursor-pointer transition-colors ${
                    accessMode === opt.k
                      ? "border-lapis bg-lapis-tint text-ink"
                      : "border-rule bg-paper text-ink-soft hover:bg-paper-hover"
                  }`}
                >
                  <div className="text-caption font-ui font-semibold text-ink">
                    {opt.t}
                  </div>
                  <div className="text-caption text-ink-muted">{opt.d}</div>
                </button>
              ))}
            </div>

            {accessMode !== "free_standard" && (
              <div className="p-3 rounded-sm border border-rule bg-sunk space-y-3">
                <div className="flex flex-wrap gap-2 items-center justify-between">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setAccessScope("all_access")}
                      className={`px-2.5 py-1 rounded-sm border text-caption font-ui cursor-pointer ${
                        accessScope === "all_access"
                          ? "border-lapis bg-lapis text-on-lapis"
                          : "border-rule bg-paper text-ink-soft"
                      }`}
                    >
                      All Jobs (All-Access)
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccessScope("jobs")}
                      className={`px-2.5 py-1 rounded-sm border text-caption font-ui cursor-pointer ${
                        accessScope === "jobs"
                          ? "border-lapis bg-lapis text-on-lapis"
                          : "border-rule bg-paper text-ink-soft"
                      }`}
                    >
                      Specific Job(s)
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {VALIDITY_PRESETS.map((p) => (
                      <button
                        key={p.days}
                        type="button"
                        onClick={() => setValidDays(p.days)}
                        className={`px-2 py-1 rounded-xs border text-caption font-mono cursor-pointer ${
                          validDays === p.days
                            ? "border-turmeric bg-turmeric-tint text-turmeric-ink font-semibold"
                            : "border-rule bg-paper text-ink-muted"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {accessScope === "jobs" && exams.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {exams.map((ex) => {
                      const picked = accessExamIds.includes(ex.id);
                      return (
                        <button
                          key={ex.id}
                          type="button"
                          disabled={!ex.is_published}
                          title={!ex.is_published ? "Publish job first" : undefined}
                          onClick={() =>
                            toggleId(accessExamIds, setAccessExamIds, ex.id)
                          }
                          className={`px-2 py-1 rounded-xs border text-caption font-mono ${
                            !ex.is_published
                              ? "border-rule bg-paper text-ink-muted opacity-50 cursor-not-allowed"
                              : picked
                                ? "border-sabz-border bg-sabz-tint text-sabz font-semibold cursor-pointer"
                                : "border-rule bg-paper text-ink-soft cursor-pointer"
                          }`}
                        >
                          {picked ? "✓ " : ""}
                          {ex.short_title} (
                          {!ex.is_published
                            ? "Draft"
                            : (ex.access_price_pkr ?? 0) === 0
                              ? "Free"
                              : `PKR ${ex.access_price_pkr}`}
                          )
                        </button>
                      );
                    })}
                  </div>
                )}

                {accessMode === "paid_pass" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-caption text-ink-soft mb-1">
                        Amount Received (PKR)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={amountPkr}
                        onChange={(e) =>
                          setAmountPkr(Math.max(0, Number(e.target.value) || 0))
                        }
                        className="w-full h-8 px-2.5 rounded-sm border border-rule bg-paper font-mono text-caption"
                      />
                    </div>
                    <div>
                      <label className="block text-caption text-ink-soft mb-1">
                        Payment Ref (optional)
                      </label>
                      <input
                        type="text"
                        value={paymentRef}
                        onChange={(e) => setPaymentRef(e.target.value)}
                        placeholder="JazzCash / Bank Ref"
                        className="w-full h-8 px-2.5 rounded-sm border border-rule bg-paper text-caption"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Audit Note / Reason
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption text-ink"
              />
            </div>
          </div>

          {error && (
            <p role="alert" className="text-caption text-sindoor">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-rule">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" variant="lapis" size="sm" disabled={busy}>
              {busy ? "Creating User..." : "Create Account & Apply Access"}
            </Button>
          </div>
        </form>
      )}
    </ConfirmDialog>
  );
}
