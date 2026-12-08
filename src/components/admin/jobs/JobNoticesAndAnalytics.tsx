"use client";

import { useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  AdminJobAnalyticsPayload,
  StaffAnnouncementRow,
  StaffExamRow,
} from "@/lib/types/admin";
import { InkProgressBar } from "@/components/ui/InkProgressBar";
import { Button } from "@/components/ui/Button";

interface JobNoticesAndAnalyticsProps {
  exam: StaffExamRow;
  analytics: AdminJobAnalyticsPayload | null;
  onRefresh: () => void;
}

export function JobNoticesAndAnalytics({
  exam,
  analytics,
  onRefresh,
}: JobNoticesAndAnalyticsProps) {
  const announcements = exam.announcements ?? [];
  const [editId, setEditId] = useState<number | null>(null);
  const [kind, setKind] = useState<StaffAnnouncementRow["kind"]>("update");
  const [title, setTitle] = useState("");
  const [officialUrl, setOfficialUrl] = useState("");
  const [bodyMd, setBodyMd] = useState("");
  const [isPublished, setIsPublished] = useState(true);
  const [saving, setSaving] = useState(false);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function resetForm() {
    setEditId(null);
    setKind("update");
    setTitle("");
    setOfficialUrl("");
    setBodyMd("");
    setIsPublished(true);
    setError(null);
  }

  function startEdit(a: StaffAnnouncementRow) {
    setEditId(a.id);
    setKind(a.kind);
    setTitle(a.title);
    setOfficialUrl(a.official_url || "");
    setBodyMd(a.body_md || "");
    setIsPublished(a.is_published);
    setNoticeMsg(null);
    setError(null);
  }

  async function handleSaveAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError("Announcement title is required.");
      return;
    }
    setSaving(true);
    setNoticeMsg(null);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: rpcErr } = await supabase.rpc(
        "staff_upsert_job_announcement",
        {
          p_payload: {
            ...(editId ? { id: editId } : {}),
            exam_id: exam.id,
            kind,
            title: title.trim(),
            body_md: bodyMd.trim(),
            official_url: officialUrl.trim(),
            is_published: isPublished,
          },
        }
      );
      if (rpcErr) throw new Error(rpcErr.message);
      setNoticeMsg(editId ? "Updated job notice." : "Published job notice.");
      resetForm();
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save notice.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Job Notices CMS */}
      <section className="sheet-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2">
          <div>
            <h2 className="text-ui font-semibold text-ink">
              Job Notices &amp; Official Announcements ({announcements.length})
            </h2>
            <p className="text-caption text-ink-muted">
              Shown directly on the candidate job board &amp; public job page.
            </p>
          </div>
          {editId && (
            <Button type="button" variant="outline" size="sm" onClick={resetForm}>
              + New Notice
            </Button>
          )}
        </div>

        {noticeMsg && (
          <div className="rounded-sm border border-sabz-border bg-sabz-tint px-3.5 py-2 text-caption text-sabz">
            {noticeMsg}
          </div>
        )}
        {error && (
          <div className="rounded-sm border border-sindoor-border bg-sindoor-tint px-3.5 py-2 text-caption text-sindoor">
            {error}
          </div>
        )}

        {announcements.length > 0 && (
          <ul className="divide-y divide-rule">
            {announcements.map((a) => (
              <li
                key={a.id}
                className="py-2.5 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="space-y-0.5 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2 text-caption font-mono">
                    <span className="px-1.5 py-0.5 rounded-sm border border-rule bg-sunk uppercase text-ink-soft">
                      {a.kind.replace("_", " ")}
                    </span>
                    <span className={a.is_published ? "text-sabz" : "text-ink-muted"}>
                      {a.is_published ? "PUBLISHED" : "DRAFT"}
                    </span>
                    <span className="text-ink-muted">
                      {a.published_at?.slice(0, 10)}
                    </span>
                  </div>
                  <p className="text-ui font-semibold text-ink">{a.title}</p>
                  {a.body_md && (
                    <p className="text-caption text-ink-soft">{a.body_md}</p>
                  )}
                  {a.official_url && (
                    <a
                      href={a.official_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-caption font-mono text-lapis hover:underline inline-block"
                    >
                      {a.official_url} ↗
                    </a>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => startEdit(a)}
                  className="text-caption font-semibold text-lapis hover:underline cursor-pointer"
                >
                  Edit
                </button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={handleSaveAnnouncement} className="space-y-3 pt-2 border-t border-rule">
          <h3 className="text-caption font-semibold uppercase text-ink-soft">
            {editId ? `Edit Notice #${editId}` : "Post New Job Notice"}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-caption text-ink-soft mb-1">Kind</label>
              <select
                value={kind}
                onChange={(e) =>
                  setKind(e.target.value as StaffAnnouncementRow["kind"])
                }
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              >
                <option value="update">update</option>
                <option value="test_date">test_date</option>
                <option value="syllabus">syllabus</option>
                <option value="admit_card">admit_card</option>
                <option value="result">result</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-caption text-ink-soft mb-1">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Written Test Admit Cards Issued"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui text-ink"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Official URL (Optional)
              </label>
              <input
                type="url"
                value={officialUrl}
                onChange={(e) => setOfficialUrl(e.target.value)}
                placeholder="https://..."
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono text-ink"
              />
            </div>
            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-caption text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                  className="accent-lapis"
                />
                <span>Visible to candidates immediately</span>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-caption text-ink-soft mb-1">
              Notice Details
            </label>
            <textarea
              rows={2}
              value={bodyMd}
              onChange={(e) => setBodyMd(e.target.value)}
              placeholder="Summary, instructions, or deadline reminder..."
              className="w-full px-3 py-2 rounded-sm border border-rule bg-paper text-caption font-read text-ink"
            />
          </div>

          <Button type="submit" variant="lapis" size="sm" disabled={saving}>
            {saving ? "Saving..." : editId ? "Save Notice" : "+ Post Job Notice"}
          </Button>
        </form>
      </section>

      {/* Cohort Analytics */}
      {analytics && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="sheet-card p-5 space-y-3">
              <h2 className="text-ui font-semibold text-ink">
                Candidate Activation Funnel
              </h2>
              {(
                [
                  { l: "Enrolled", v: analytics.funnel.enrolled },
                  { l: "First Answer", v: analytics.funnel.first_answer },
                  { l: "Unlocked 20+ MCQs", v: analytics.funnel.unlocked_20_mcqs },
                  { l: "1+ Full Mock", v: analytics.funnel.first_full_mock },
                  { l: "3+ Full Mocks", v: analytics.funnel.three_full_mocks },
                ] as const
              ).map((step, idx) => {
                const denom = Math.max(1, analytics.funnel.enrolled);
                const pct = Math.round((step.v / denom) * 100);
                return (
                  <div key={step.l} className="space-y-1">
                    <div className="flex justify-between text-caption font-mono">
                      <span>{step.l}</span>
                      <span>
                        {step.v} ({pct}%)
                      </span>
                    </div>
                    <InkProgressBar value={pct} tone="lapis" index={idx} />
                  </div>
                );
              })}
            </section>

            <section className="sheet-card p-5 space-y-3">
              <h2 className="text-ui font-semibold text-ink">
                Readiness Score Distribution (Unlocked Candidates)
              </h2>
              {(
                [
                  { l: "80-100% (Exam Ready)", v: analytics.readiness_histogram.band_80_100, t: "sabz" as const },
                  { l: "60-79% (Strong)", v: analytics.readiness_histogram.band_60_79, t: "firoza" as const },
                  { l: "40-59% (Building)", v: analytics.readiness_histogram.band_40_59, t: "lapis" as const },
                  { l: "20-39% (Early)", v: analytics.readiness_histogram.band_20_39, t: "turmeric" as const },
                  { l: "0-19% (At Risk)", v: analytics.readiness_histogram.band_0_19, t: "sindoor" as const },
                ]
              ).map((b, idx) => {
                const totalUnlocked = Math.max(
                  1,
                  analytics.readiness_histogram.band_0_19 +
                    analytics.readiness_histogram.band_20_39 +
                    analytics.readiness_histogram.band_40_59 +
                    analytics.readiness_histogram.band_60_79 +
                    analytics.readiness_histogram.band_80_100
                );
                const pct = Math.round((b.v / totalUnlocked) * 100);
                return (
                  <div key={b.l} className="space-y-1">
                    <div className="flex justify-between text-caption font-mono">
                      <span>{b.l}</span>
                      <span>{b.v}</span>
                    </div>
                    <InkProgressBar value={pct} tone={b.t} index={idx} />
                  </div>
                );
              })}
            </section>
          </div>

          <section className="sheet-card overflow-hidden">
            <div className="px-4 py-3 border-b border-rule bg-sunk">
              <h2 className="text-ui font-semibold text-ink">
                Cohort Subject Difficulty (Weakest Accuracy First)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-rule text-caption font-mono uppercase text-ink-muted">
                    <th className="py-2 px-4">Subject</th>
                    <th className="py-2 px-3 text-right">Bank MCQs</th>
                    <th className="py-2 px-3 text-right">Avg Accuracy</th>
                    <th className="py-2 px-4 text-right">Avg Mastery</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {analytics.subjects_cohort.map((s) => (
                    <tr key={s.subject_id}>
                      <td className="py-2.5 px-4 font-medium text-ink">
                        {s.subject_name}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {s.question_count}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {Number(s.avg_accuracy).toFixed(1)}%
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono">
                        {Number(s.avg_mastery).toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="sheet-card overflow-hidden">
            <div className="px-4 py-3 border-b border-rule bg-sunk">
              <h2 className="text-ui font-semibold text-ink">
                Top Ready Candidates ({analytics.top_candidates.length})
              </h2>
            </div>
            {analytics.top_candidates.length === 0 ? (
              <p className="p-4 text-caption text-ink-muted">
                No candidates have answered 20+ MCQs in this job yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-rule text-caption font-mono uppercase text-ink-muted">
                      <th className="py-2 px-4">Candidate</th>
                      <th className="py-2 px-3 text-right">Readiness</th>
                      <th className="py-2 px-3 text-right">Mastered</th>
                      <th className="py-2 px-3 text-right">Best Mock</th>
                      <th className="py-2 px-4 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {analytics.top_candidates.map((c) => (
                      <tr key={c.user_id} className="hover:bg-paper-hover">
                        <td className="py-2 px-4 font-medium text-ink">
                          {c.full_name || c.username} ·{" "}
                          <span className="font-mono text-caption text-ink-muted">
                            @{c.username} ({c.city})
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-lapis">
                          {Number(c.readiness_score).toFixed(1)}%
                        </td>
                        <td className="py-2 px-3 text-right font-mono">
                          {c.mastered_count}
                        </td>
                        <td className="py-2 px-3 text-right font-mono">
                          {c.best_mock_pct !== null
                            ? `${Number(c.best_mock_pct).toFixed(1)}%`
                            : "—"}
                        </td>
                        <td className="py-2 px-4 text-right">
                          <Link
                            href={`/admin/users/${c.user_id}`}
                            className="text-caption font-semibold text-lapis hover:underline"
                          >
                            User-360 →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
