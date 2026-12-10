"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import type { ReportReason } from "@/lib/types/session";
import { Button } from "@/components/ui/Button";

const REPORT_REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: "wrong_answer", label: "Wrong answer key" },
  { value: "typo", label: "Typo or formatting error" },
  { value: "unclear", label: "Question is ambiguous" },
  { value: "no_explanation", label: "Needs better explanation" },
  { value: "duplicate", label: "Duplicate question" },
  { value: "other", label: "Other issue" },
];

interface McqToolsProps {
  mcqId: number;
  sessionId?: string;
  initialNote?: string;
  initialBookmarked?: boolean;
  showBookmarkButton?: boolean;
  onBookmarkChange?: (bookmarked: boolean) => void;
  onNoteSaved?: (note: string) => void;
  defaultOpenReport?: boolean;
}

export function McqTools({
  mcqId,
  sessionId,
  initialNote = "",
  initialBookmarked = false,
  showBookmarkButton = false,
  onBookmarkChange,
  onNoteSaved,
  defaultOpenReport = false,
}: McqToolsProps) {
  const [bookmarked, setBookmarked] = useState(initialBookmarked);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);

  const [noteOpen, setNoteOpen] = useState(Boolean(initialNote));
  const [noteText, setNoteText] = useState(initialNote);
  const [noteStatus, setNoteStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const [reportOpen, setReportOpen] = useState<boolean | null>(null);
  const isReportOpen = reportOpen ?? defaultOpenReport;
  const [reportReason, setReportReason] = useState<ReportReason>("wrong_answer");
  const [reportDetails, setReportDetails] = useState("");
  const [reportStatus, setReportStatus] = useState<"idle" | "submitting" | "sent" | "error">("idle");
  const [reportError, setReportError] = useState<string | null>(null);

  async function handleToggleBookmark() {
    setBookmarkBusy(true);
    const next = !bookmarked;
    setBookmarked(next);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.rpc("toggle_mcq_bookmark", {
        p_mcq_id: mcqId,
        p_bookmarked: next,
      });
      if (error) throw error;
      const finalVal = Boolean(data);
      setBookmarked(finalVal);
      onBookmarkChange?.(finalVal);
    } catch {
      setBookmarked(!next);
    } finally {
      setBookmarkBusy(false);
    }
  }

  async function handleSaveNote() {
    setNoteStatus("saving");
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("save_mcq_note", {
        p_mcq_id: mcqId,
        p_note: noteText.trim(),
      });
      if (error) throw error;
      setNoteStatus("saved");
      onNoteSaved?.(noteText.trim());
    } catch {
      setNoteStatus("error");
    }
  }

  async function handleSubmitReport() {
    setReportStatus("submitting");
    setReportError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("submit_mcq_report", {
        p_mcq_id: mcqId,
        p_reason: reportReason,
        p_details: reportDetails.trim(),
        p_session_id: sessionId ?? null,
      });
      if (error) throw new Error(error.message);
      setReportStatus("sent");
      setReportDetails("");
    } catch (err) {
      setReportStatus("error");
      setReportError(formatAppError(err, "Could not submit report."));
    }
  }

  return (
    <div className="pt-3 mt-3 border-t border-rule space-y-3 font-ui">
      <div className="flex flex-wrap items-center gap-3 text-caption">
        {showBookmarkButton && (
          <button
            type="button"
            onClick={handleToggleBookmark}
            disabled={bookmarkBusy}
            className={`font-medium cursor-pointer transition-colors ${
              bookmarked
                ? "text-turmeric-ink font-semibold"
                : "text-ink-soft hover:text-ink"
            }`}
          >
            {bookmarked ? "★ Saved" : "☆ Bookmark"}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setNoteOpen((o) => !o);
            if (!noteOpen) setReportOpen(false);
          }}
          className="text-lapis font-medium hover:underline cursor-pointer"
        >
          {noteOpen
            ? "Hide note"
            : noteText
              ? "Edit personal note"
              : "+ Personal note"}
        </button>

        <span className="text-rule-strong" aria-hidden="true">
          ·
        </span>

        <button
          type="button"
          onClick={() => {
            const next = !isReportOpen;
            setReportOpen(next);
            if (next) setNoteOpen(false);
          }}
          className="text-ink-soft hover:text-sindoor transition-colors cursor-pointer"
        >
          {reportStatus === "sent" ? "Reported ✓" : "Report issue"}
        </button>
      </div>

      {noteOpen && (
        <div className="rounded-sm border border-rule bg-sheet p-3 space-y-2">
          <label
            htmlFor={`note-${mcqId}`}
            className="block text-caption font-semibold uppercase tracking-wide text-ink-muted"
          >
            Personal Study Note (private to you)
          </label>
          <textarea
            id={`note-${mcqId}`}
            rows={2}
            maxLength={2000}
            value={noteText}
            onChange={(e) => {
              setNoteText(e.target.value);
              if (noteStatus !== "idle") setNoteStatus("idle");
            }}
            placeholder="Write a mnemonic, shortcut, or date to remember..."
            className="w-full rounded-sm border border-rule bg-paper px-3 py-2 text-ui font-read text-ink placeholder:text-ink-muted"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-caption text-ink-muted">
              {noteStatus === "saved"
                ? "Saved to your question bank."
                : noteStatus === "error"
                  ? "Save failed — try again."
                  : "Synced with your Question Bank"}
            </span>
            <Button
              variant="lapis"
              size="sm"
              onClick={handleSaveNote}
              disabled={noteStatus === "saving"}
            >
              {noteStatus === "saving" ? "Saving..." : "Save Note"}
            </Button>
          </div>
        </div>
      )}

      {isReportOpen && (
        <div className="rounded-sm border border-rule bg-sheet p-3 space-y-2.5">
          {reportStatus === "sent" ? (
            <p className="text-caption text-sabz font-medium">
              Thank you — flagged for examiner review. If the answer key is
              corrected, affected mock scores are re-graded automatically.
            </p>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row gap-2">
                <label className="sr-only" htmlFor={`report-reason-${mcqId}`}>
                  Issue reason
                </label>
                <select
                  id={`report-reason-${mcqId}`}
                  value={reportReason}
                  onChange={(e) =>
                    setReportReason(e.target.value as ReportReason)
                  }
                  className="h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-ui text-ink"
                >
                  {REPORT_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  maxLength={500}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Optional reference or detail..."
                  className="flex-1 h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-ui text-ink placeholder:text-ink-muted"
                />
              </div>

              {reportError && (
                <p role="alert" className="text-caption text-sindoor">
                  {reportError}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setReportOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleSubmitReport}
                  disabled={reportStatus === "submitting"}
                >
                  {reportStatus === "submitting"
                    ? "Submitting..."
                    : "Submit Report"}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
