"use client";

import { useEffect, useState } from "react";
import type { AppRole } from "@/lib/auth/session";
import type { StaffExamRow } from "@/lib/types/admin";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import {
  AUDIENCE_LABEL,
  NOTIFICATION_KIND_LABEL,
  priorityBadgeClass,
  priorityLeftBorderClass,
  type AdminCreatableKind,
  type AudiencePreview,
  type JobAnnouncementKind,
  type NotificationAudienceType,
  type NotificationPriority,
  type RecipientOption,
} from "@/lib/types/notifications";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

interface NotificationComposerFormProps {
  exams: StaffExamRow[];
  initialAudience?: NotificationAudienceType;
  initialExamId?: number | null;
  initialRecipient?: RecipientOption | null;
  onCampaignSent: (feedback: string) => void;
}

const AUDIENCE_CHOICES: readonly NotificationAudienceType[] = [
  "single",
  "selected_users",
  "all",
  "exam",
  "paid",
  "free",
  "inactive_7d",
  "role",
];

function toUtcIsoOrNull(localDateTime: string): string | null {
  if (!localDateTime.trim()) return null;
  const dt = new Date(localDateTime);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

export function NotificationComposerForm({
  exams,
  initialAudience = "all",
  initialExamId = null,
  initialRecipient = null,
  onCampaignSent,
}: NotificationComposerFormProps) {
  const [audienceType, setAudienceType] =
    useState<NotificationAudienceType>(initialAudience);
  const [selectedUsers, setSelectedUsers] = useState<RecipientOption[]>(
    initialRecipient ? [initialRecipient] : []
  );
  const [userSearch, setUserSearch] = useState("");
  const [userResults, setUserResults] = useState<RecipientOption[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);

  const [examId, setExamId] = useState<number>(
    initialExamId ?? exams[0]?.id ?? 1
  );
  const [targetRole, setTargetRole] = useState<AppRole>("candidate");

  const [kind, setKind] = useState<AdminCreatableKind>(
    initialAudience === "single"
      ? "personal"
      : initialAudience === "exam"
        ? "exam_alert"
        : "product_update"
  );
  const [priority, setPriority] = useState<NotificationPriority>("normal");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [actionUrl, setActionUrl] = useState("");
  const [actionLabel, setActionLabel] = useState("");
  const [isPinnedBanner, setIsPinnedBanner] = useState(false);
  const [showToNewSignups, setShowToNewSignups] = useState(true);
  const [publishToJobBoard, setPublishToJobBoard] = useState(false);
  const [jobAnnKind, setJobAnnKind] = useState<JobAnnouncementKind>("update");
  const [startsAtLocal, setStartsAtLocal] = useState("");
  const [expiresAtLocal, setExpiresAtLocal] = useState("");

  const [preview, setPreview] = useState<AudiencePreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Debounced user search for Single / Selected Users modes
  useEffect(() => {
    if (audienceType !== "single" && audienceType !== "selected_users") return;
    let active = true;
    const timer = window.setTimeout(async () => {
      setSearchingUsers(true);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: searchErr } = await supabase.rpc(
          "admin_search_notification_recipients",
          {
            p_query: userSearch.trim(),
            p_limit: 12,
          }
        );
        if (!active) return;
        if (searchErr) {
          setError(formatAppError(searchErr, "Could not search recipients."));
          return;
        }
        if (Array.isArray(data)) {
          setUserResults(data as RecipientOption[]);
        }
      } catch (err) {
        if (active) {
          setError(formatAppError(err, "Could not search recipients."));
        }
      } finally {
        if (active) setSearchingUsers(false);
      }
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [audienceType, userSearch]);

  // Live pre-flight reach count whenever audience targeting changes
  useEffect(() => {
    let active = true;
    async function loadPreview() {
      if (
        (audienceType === "single" || audienceType === "selected_users") &&
        selectedUsers.length === 0
      ) {
        setPreview({ estimated_count: 0, sample_recipients: [] });
        return;
      }

      setPreviewBusy(true);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error: previewErr } = await supabase.rpc(
          "admin_preview_notification_audience",
          {
            p_audience_type: audienceType,
            p_target_user_ids: selectedUsers.map((u) => u.id),
            p_exam_id: audienceType === "exam" ? examId : null,
            p_target_role: audienceType === "role" ? targetRole : null,
          }
        );
        if (!active) return;
        if (previewErr) {
          setError(formatAppError(previewErr, "Could not preview recipient count."));
          return;
        }
        if (data && typeof data === "object") {
          setPreview(data as AudiencePreview);
        }
      } catch (err) {
        if (active) {
          setError(formatAppError(err, "Could not preview recipient count."));
        }
      } finally {
        if (active) setPreviewBusy(false);
      }
    }
    void loadPreview();
    return () => {
      active = false;
    };
  }, [audienceType, selectedUsers, examId, targetRole]);

  function selectAudience(next: NotificationAudienceType) {
    setAudienceType(next);
    setError(null);
    if (next === "single") {
      setSelectedUsers((prev) => prev.slice(0, 1));
      setKind("personal");
    } else if (next === "exam") {
      setKind("exam_alert");
    } else if (kind === "personal" && next !== "selected_users") {
      setKind("product_update");
    }
  }

  function addRecipient(user: RecipientOption) {
    setError(null);
    if (audienceType === "single") {
      setSelectedUsers([user]);
      return;
    }
    setSelectedUsers((prev) =>
      prev.some((u) => u.id === user.id) ? prev : [...prev, user]
    );
  }

  function removeRecipient(userId: string) {
    setSelectedUsers((prev) => prev.filter((u) => u.id !== userId));
  }

  function validateBeforeSend(): string | null {
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 160) {
      return "Title must be between 2 and 160 characters.";
    }
    if (body.trim().length > 2000) {
      return "Message body cannot exceed 2000 characters.";
    }
    if (audienceType === "single" && selectedUsers.length !== 1) {
      return "Select exactly 1 user for Single Person delivery.";
    }
    if (audienceType === "selected_users" && selectedUsers.length === 0) {
      return "Select at least 1 recipient.";
    }
    const startIso = toUtcIsoOrNull(startsAtLocal);
    const expIso = toUtcIsoOrNull(expiresAtLocal);
    if (expIso && startIso && new Date(expIso) <= new Date(startIso)) {
      return "Expiry time must be later than scheduled start time.";
    }
    return null;
  }

  function handlePrimarySubmit(e: React.FormEvent) {
    e.preventDefault();
    const validationErr = validateBeforeSend();
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setError(null);

    if (audienceType === "single") {
      void executeDispatch();
    } else {
      setConfirmOpen(true);
    }
  }

  async function executeDispatch() {
    setSending(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const useExamId =
        audienceType === "exam"
          ? examId
          : publishToJobBoard
            ? examId
            : null;

      const { data, error: rpcErr } = await supabase.rpc(
        "admin_send_notification",
        {
          p_payload: {
            idempotency_key: idemKey,
            audience_type: audienceType,
            target_user_ids:
              audienceType === "single" || audienceType === "selected_users"
                ? selectedUsers.map((u) => u.id)
                : [],
            exam_id: useExamId,
            target_role: audienceType === "role" ? targetRole : null,
            kind,
            priority,
            title: title.trim(),
            body: body.trim(),
            action_url: actionUrl.trim(),
            action_label: actionLabel.trim(),
            is_pinned_banner: isPinnedBanner,
            show_to_new_signups: showToNewSignups,
            publish_to_job_announcements:
              audienceType === "exam" && publishToJobBoard,
            job_announcement_kind: jobAnnKind,
            starts_at: toUtcIsoOrNull(startsAtLocal),
            expires_at: toUtcIsoOrNull(expiresAtLocal),
          },
        }
      );

      if (rpcErr) throw new Error(rpcErr.message);

      const res = (data ?? {}) as {
        campaign_id?: number;
        estimated_recipients?: number;
        delivery_mode?: string;
        job_announcement_id?: number | null;
      };

      setConfirmOpen(false);
      setTitle("");
      setBody("");
      setActionUrl("");
      setActionLabel("");
      setIsPinnedBanner(false);
      setPublishToJobBoard(false);
      setStartsAtLocal("");
      setExpiresAtLocal("");
      setIdemKey(crypto.randomUUID());

      onCampaignSent(
        `Campaign #${res.campaign_id ?? ""} dispatched (${res.delivery_mode ?? "sent"}, estimated reach: ${res.estimated_recipients ?? 0}).`
      );
    } catch (err) {
      setConfirmOpen(false);
      setError(
        err instanceof Error ? err.message : "Failed to dispatch notification."
      );
    } finally {
      setSending(false);
    }
  }

  const selectedExam = exams.find((x) => x.id === examId);
  const urlPresets = [
    { label: "My Jobs", url: "/my-jobs" },
    { label: "Profile", url: "/profile" },
    ...(selectedExam
      ? [
          { label: `${selectedExam.short_title} Hub`, url: `/jobs/${selectedExam.slug}/home` },
          { label: `${selectedExam.short_title} Mock`, url: `/jobs/${selectedExam.slug}/mock` },
        ]
      : []),
  ];

  return (
    <form onSubmit={handlePrimarySubmit} className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Left 8 Cols: Targeting & Content */}
      <div className="xl:col-span-8 space-y-5">
        {/* Step 1: Audience Selector */}
        <section className="sheet-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3">
            <h2 className="text-ui font-ui font-semibold text-ink">
              1. Target Audience
            </h2>
            <span className="px-2.5 py-0.5 rounded-xs border border-lapis-border bg-lapis-tint text-lapis text-caption font-mono font-semibold">
              {previewBusy
                ? "Calculating reach..."
                : `Estimated reach: ${preview?.estimated_count ?? 0} account(s)`}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {AUDIENCE_CHOICES.map((choice) => (
              <button
                key={choice}
                type="button"
                onClick={() => selectAudience(choice)}
                className={`min-h-9 px-3 rounded-sm border text-caption font-ui font-semibold cursor-pointer transition-colors ${
                  audienceType === choice
                    ? "border-lapis bg-lapis text-on-lapis"
                    : "border-rule bg-sunk text-ink-soft hover:text-ink"
                }`}
              >
                {AUDIENCE_LABEL[choice]}
              </button>
            ))}
          </div>

          {/* Single or Multi-user picker */}
          {(audienceType === "single" || audienceType === "selected_users") && (
            <div className="space-y-3 pt-1">
              {selectedUsers.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedUsers.map((u) => (
                    <span
                      key={u.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border border-lapis-border bg-lapis-tint text-lapis text-caption font-mono"
                    >
                      <span>
                        @{u.username} ({u.email})
                      </span>
                      <button
                        type="button"
                        onClick={() => removeRecipient(u.id)}
                        aria-label={`Remove ${u.username}`}
                        className="font-bold hover:text-sindoor cursor-pointer"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div>
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search user by username, name, email, or city..."
                  aria-label="Search target users"
                  className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-admin font-ui text-ink"
                />
              </div>

              <div className="max-h-44 overflow-y-auto rounded-sm border border-rule bg-paper divide-y divide-rule">
                {searchingUsers ? (
                  <p className="p-3 text-caption font-mono text-ink-muted">
                    Searching profiles...
                  </p>
                ) : userResults.length === 0 ? (
                  <p className="p-3 text-caption font-mono text-ink-muted">
                    No active users matched.
                  </p>
                ) : (
                  userResults.map((u) => {
                    const isPicked = selectedUsers.some((s) => s.id === u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => addRecipient(u)}
                        className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-caption hover:bg-paper-hover cursor-pointer ${
                          isPicked ? "bg-lapis-tint/60" : ""
                        }`}
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-semibold text-ink">
                            {u.full_name || u.username}
                          </span>{" "}
                          <span className="font-mono text-ink-muted">
                            @{u.username} · {u.email} · {u.city}
                          </span>
                        </div>
                        <span className="font-mono uppercase text-lapis shrink-0">
                          {isPicked ? "Selected" : "+ Select"}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Exam Cohort Controls */}
          {audienceType === "exam" && (
            <div className="space-y-3 pt-1">
              <div>
                <label
                  htmlFor="comp-exam-select"
                  className="block text-caption font-semibold uppercase text-ink-soft mb-1"
                >
                  Enrolled Job Track
                </label>
                <select
                  id="comp-exam-select"
                  value={examId}
                  onChange={(e) => setExamId(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
                >
                  {exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title} ({ex.agency_short})
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-sm border border-rule bg-sunk p-3 space-y-2.5">
                <label className="flex items-center gap-2 text-caption font-ui font-semibold text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={publishToJobBoard}
                    onChange={(e) => setPublishToJobBoard(e.target.checked)}
                    className="accent-lapis"
                  />
                  <span>
                    Also publish to Job Hub &quot;Official Updates &amp; Notices&quot;
                  </span>
                </label>

                {publishToJobBoard && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-caption font-mono text-ink-muted">
                      Notice Type:
                    </span>
                    {(
                      [
                        "update",
                        "test_date",
                        "syllabus",
                        "admit_card",
                        "result",
                      ] as const
                    ).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setJobAnnKind(k)}
                        className={`px-2 py-1 rounded-xs border text-caption font-mono uppercase cursor-pointer ${
                          jobAnnKind === k
                            ? "border-lapis bg-lapis text-on-lapis"
                            : "border-rule bg-sheet text-ink-soft"
                        }`}
                      >
                        {k.replace("_", " ")}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Role Selector */}
          {audienceType === "role" && (
            <div>
              <label
                htmlFor="comp-role-select"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                Account Role
              </label>
              <select
                id="comp-role-select"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value as AppRole)}
                className="w-full max-w-xs h-9 px-3 rounded-sm border border-rule bg-paper text-ui font-mono text-ink"
              >
                <option value="candidate">candidate</option>
                <option value="moderator">moderator</option>
                <option value="support">support</option>
                <option value="superadmin">superadmin</option>
              </select>
            </div>
          )}

          {preview && preview.sample_recipients.length > 0 && (
            <p className="text-caption font-mono text-ink-muted">
              Sample recipients:{" "}
              {preview.sample_recipients.map((s) => `@${s.username}`).join(", ")}
              {preview.estimated_count > 5 ? ", ..." : ""}
            </p>
          )}
        </section>

        {/* Step 2: Message Content & Update Metadata */}
        <section className="sheet-card p-5 space-y-4">
          <h2 className="text-ui font-ui font-semibold text-ink border-b border-rule pb-3">
            2. Message, Product Update &amp; Scheduling
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="comp-kind"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                Category
              </label>
              <select
                id="comp-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as AdminCreatableKind)}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
              >
                {(audienceType === "single" || audienceType === "selected_users") && (
                  <option value="personal">Personal Message</option>
                )}
                <option value="product_update">Product Update / Changelog</option>
                <option value="exam_alert">Exam Schedule / Job Alert</option>
                <option value="announcement">Platform Announcement</option>
                <option value="maintenance">Maintenance Notice</option>
                <option value="system">System Alert</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="comp-priority"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                Priority Level
              </label>
              <select
                id="comp-priority"
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as NotificationPriority)
                }
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
              >
                <option value="normal">Normal (Respects User Opt-out)</option>
                <option value="important">Important Highlight</option>
                <option value="urgent">Urgent (Always Delivered &amp; Pinned)</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="comp-title"
              className="block text-caption font-semibold uppercase text-ink-soft mb-1"
            >
              Headline / Title
            </label>
            <input
              id="comp-title"
              type="text"
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Exam Schedule & Syllabus Update"
              className="w-full h-10 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
            />
          </div>

          <div>
            <label
              htmlFor="comp-body"
              className="block text-caption font-semibold uppercase text-ink-soft mb-1"
            >
              Update Details ({body.length}/2000)
            </label>
            <textarea
              id="comp-body"
              rows={4}
              maxLength={2000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Explain what changed, what candidates should do next, or write a personal message..."
              className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-ui font-read text-ink"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="comp-action-url"
                className="block text-caption font-semibold uppercase text-ink-soft"
              >
                Action URL (optional relative `/...` or `https://...`)
              </label>
              <input
                id="comp-action-url"
                type="text"
                value={actionUrl}
                onChange={(e) => setActionUrl(e.target.value)}
                placeholder="/my-jobs"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
              <div className="flex flex-wrap gap-1.5">
                {urlPresets.map((p) => (
                  <button
                    key={p.url}
                    type="button"
                    onClick={() => setActionUrl(p.url)}
                    className="px-2 py-0.5 rounded-xs border border-rule bg-sunk text-caption font-mono text-ink-soft hover:text-ink cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="comp-action-label"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                Button Label (optional)
              </label>
              <input
                id="comp-action-label"
                type="text"
                maxLength={40}
                value={actionLabel}
                onChange={(e) => setActionLabel(e.target.value)}
                placeholder="Open Update →"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui font-ui text-ink"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-rule">
            <div>
              <label
                htmlFor="comp-starts-at"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                Schedule Start (optional · blank = immediately)
              </label>
              <input
                id="comp-starts-at"
                type="datetime-local"
                value={startsAtLocal}
                onChange={(e) => setStartsAtLocal(e.target.value)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
            </div>

            <div>
              <label
                htmlFor="comp-expires-at"
                className="block text-caption font-semibold uppercase text-ink-soft mb-1"
              >
                Auto-Expire At (optional)
              </label>
              <input
                id="comp-expires-at"
                type="datetime-local"
                value={expiresAtLocal}
                onChange={(e) => setExpiresAtLocal(e.target.value)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-5 pt-1">
            <label className="flex items-center gap-2 text-caption font-ui text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={isPinnedBanner}
                onChange={(e) => setIsPinnedBanner(e.target.checked)}
                className="accent-lapis"
              />
              <span>Pin Gazette notice banner across candidate workspaces</span>
            </label>

            {audienceType !== "single" && audienceType !== "selected_users" && (
              <label className="flex items-center gap-2 text-caption font-ui text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={showToNewSignups}
                  onChange={(e) => setShowToNewSignups(e.target.checked)}
                  className="accent-lapis"
                />
                <span>Show active update to new signups before expiry</span>
              </label>
            )}
          </div>

          {error && (
            <p role="alert" className="text-caption text-sindoor font-medium">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-rule">
            <Button type="submit" variant="turmeric" size="md" disabled={sending}>
              {sending
                ? "Dispatching..."
                : audienceType === "single"
                  ? "Send to User Now"
                  : "Review & Publish Update"}
            </Button>
          </div>
        </section>
      </div>

      {/* Right 4 Cols: Live Candidate Preview */}
      <aside className="xl:col-span-4 space-y-4">
        <div className="sheet-card p-4 space-y-3">
          <span className="block text-caption font-mono uppercase text-ink-muted">
            Live Candidate Preview (Bell Popover &amp; Banner)
          </span>

          <div
            className={`rounded-md border border-rule bg-paper p-3.5 space-y-2 ${priorityLeftBorderClass(priority)}`}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`px-1.5 py-0.5 rounded-xs border text-caption font-mono uppercase ${priorityBadgeClass(priority)}`}
              >
                {NOTIFICATION_KIND_LABEL[kind]}
              </span>
              {priority !== "normal" && (
                <span className="text-caption font-mono uppercase text-turmeric-ink font-semibold">
                  {priority}
                </span>
              )}
              {isPinnedBanner && (
                <span className="text-caption font-mono uppercase text-lapis">
                  · Pinned
                </span>
              )}
            </div>

            <p className="text-ui font-ui font-semibold text-ink">
              {title.trim() || "Notification headline appears here..."}
            </p>

            <p className="text-caption font-read text-ink-soft whitespace-pre-line">
              {body.trim() ||
                "Message body and instructions appear here cleanly in Literata serif for budget mobile readability."}
            </p>

            {actionUrl.trim() && (
              <span className="inline-block text-caption font-ui font-semibold text-lapis underline decoration-dotted">
                {actionLabel.trim() || "Open →"} ({actionUrl.trim()})
              </span>
            )}
          </div>

          <div className="rounded-sm border border-rule bg-sunk p-3 space-y-1 text-caption font-mono text-ink-muted">
            <div>Mode: {audienceType === "single" || audienceType === "selected_users" ? "Direct Inbox (1:1)" : "O(1) Broadcast Notice"}</div>
            <div>Distraction-Free Guard: Banners auto-hidden inside timed Prepare &amp; Mock runners.</div>
          </div>
        </div>
      </aside>

      {/* Multi-User / Broadcast Confirmation Dialog */}
      <ConfirmDialog
        open={confirmOpen}
        onClose={() => {
          if (!sending) setConfirmOpen(false);
        }}
        title="Confirm Notification Broadcast"
        description={`Ready to send "${title.trim()}" to ${AUDIENCE_LABEL[audienceType]} (estimated reach: ${preview?.estimated_count ?? 0} active accounts).`}
      >
        <div className="space-y-4 text-admin">
          <div className="rounded-sm border border-rule bg-sunk p-3 space-y-1 text-caption font-mono text-ink-soft">
            <div>Category: {NOTIFICATION_KIND_LABEL[kind]} · Priority: {priority}</div>
            <div>Pinned Gazette Banner: {isPinnedBanner ? "Yes" : "No"}</div>
            {audienceType === "exam" && publishToJobBoard && (
              <div>Job Hub Notice Sync: Yes ({jobAnnKind})</div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-rule">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmOpen(false)}
              disabled={sending}
            >
              Back &amp; Edit
            </Button>
            <Button
              variant="turmeric"
              size="sm"
              onClick={executeDispatch}
              disabled={sending}
            >
              {sending ? "Sending..." : "Confirm & Dispatch"}
            </Button>
          </div>
        </div>
      </ConfirmDialog>
    </form>
  );
}
