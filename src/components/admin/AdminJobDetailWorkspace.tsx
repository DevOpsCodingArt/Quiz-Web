"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  AdminJobAnalyticsPayload,
  StaffExamRow,
  StaffSubjectRow,
} from "@/lib/types/admin";
import { InkProgressBar } from "@/components/ui/InkProgressBar";
import { Button } from "@/components/ui/Button";

interface AdminJobDetailWorkspaceProps {
  exam: StaffExamRow;
  analytics: AdminJobAnalyticsPayload | null;
}

export function AdminJobDetailWorkspace({
  exam,
  analytics,
}: AdminJobDetailWorkspaceProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"cohort" | "config" | "subjects">("cohort");

  // Config form state
  const [title, setTitle] = useState(exam.title);
  const [shortTitle, setShortTitle] = useState(exam.short_title);
  const [bps, setBps] = useState(exam.bps_scale);
  const [testDate, setTestDate] = useState(exam.official_test_date ?? "");
  const [mockQ, setMockQ] = useState(exam.mock_total_questions);
  const [mockMin, setMockMin] = useState(exam.mock_duration_minutes);
  const [negPen, setNegPen] = useState(Number(exam.negative_marking_penalty));
  const [passPct, setPassPct] = useState(Number(exam.passing_percentage));
  const [freeDaily, setFreeDaily] = useState(exam.free_daily_mcq_limit);
  const [freeMocks, setFreeMocks] = useState(exam.free_mock_limit);
  const [published, setPublished] = useState(exam.is_published);
  const [savingCfg, setSavingCfg] = useState(false);
  const [cfgNotice, setCfgNotice] = useState<string | null>(null);

  // Subject add form
  const [newSubjName, setNewSubjName] = useState("");
  const [newSubjSlug, setNewSubjSlug] = useState("");
  const [newSubjWeight, setNewSubjWeight] = useState(10);
  const [newSubjAlloc, setNewSubjAlloc] = useState(10);
  const [savingSubj, setSavingSubj] = useState(false);
  const [subjNotice, setSubjNotice] = useState<string | null>(null);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingCfg(true);
    setCfgNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("admin_upsert_exam", {
        p_payload: {
          id: exam.id,
          title: title.trim(),
          short_title: shortTitle.trim(),
          bps_scale: bps.trim(),
          official_test_date: testDate || null,
          mock_total_questions: mockQ,
          mock_duration_minutes: mockMin,
          negative_marking_penalty: negPen,
          passing_percentage: passPct,
          free_daily_mcq_limit: freeDaily,
          free_mock_limit: freeMocks,
          is_published: published,
        },
      });
      if (error) throw new Error(error.message);
      setCfgNotice("Job configuration saved & audited.");
      router.refresh();
    } catch (err) {
      setCfgNotice(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleAddSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!newSubjName.trim() || !newSubjSlug.trim()) return;
    setSavingSubj(true);
    setSubjNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("admin_upsert_subject", {
        p_payload: {
          exam_id: exam.id,
          name: newSubjName.trim(),
          slug: newSubjSlug.trim().toLowerCase(),
          syllabus_weight_label: `${newSubjWeight}%`,
          weight_pct: newSubjWeight,
          mock_allocation: newSubjAlloc,
          display_order: exam.subjects.length + 1,
          is_active: true,
        },
      });
      if (error) throw new Error(error.message);
      setNewSubjName("");
      setNewSubjSlug("");
      setSubjNotice("Subject added.");
      router.refresh();
    } catch (err) {
      setSubjNotice(err instanceof Error ? err.message : "Could not add subject.");
    } finally {
      setSavingSubj(false);
    }
  }

  async function toggleSubjectActive(s: StaffSubjectRow) {
    const supabase = createSupabaseBrowserClient();
    await supabase.rpc("admin_upsert_subject", {
      p_payload: {
        id: s.id,
        exam_id: exam.id,
        is_active: !s.is_active,
      },
    });
    router.refresh();
  }

  return (
    <div className="space-y-6 text-admin">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/admin/jobs"
            className="text-caption font-ui font-semibold text-lapis hover:underline"
          >
            ← All Jobs CMS
          </Link>
          <h1 className="font-display text-display-m text-ink mt-1">
            {exam.title}
          </h1>
          <p className="text-caption font-mono text-ink-muted">
            {exam.agency_short} · /{exam.slug} · {exam.total_mcqs} verified MCQs
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href={`/admin/notifications?audience=exam&exam=${exam.id}`}
            className="inline-flex items-center min-h-9 px-3.5 rounded-sm border border-rule bg-sheet hover:bg-paper-hover text-caption font-ui font-semibold text-ink"
          >
            Notify Cohort →
          </Link>
          <Link
            href={`/admin/mcqs?exam=${exam.id}`}
            className="btn-lapis inline-flex items-center min-h-9 px-3.5 text-caption font-ui font-semibold"
          >
            Open MCQ Bank →
          </Link>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-rule">
        {(
          [
            { k: "cohort", l: "Cohort Analytics" },
            { k: "config", l: "Exam Configuration" },
            { k: "subjects", l: `Syllabus Subjects (${exam.subjects.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => setTab(t.k)}
            className={`px-4 py-2 text-ui font-ui font-semibold border-b-2 cursor-pointer ${
              tab === t.k
                ? "border-turmeric text-ink"
                : "border-transparent text-ink-soft hover:text-ink"
            }`}
          >
            {t.l}
          </button>
        ))}
      </div>

      {/* Tab 1: Cohort Analytics */}
      {tab === "cohort" && analytics && (
        <div className="space-y-6">
          {/* Funnel + Readiness Histogram */}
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
                  { l: "80–100% (Exam Ready)", v: analytics.readiness_histogram.band_80_100, t: "sabz" as const },
                  { l: "60–79% (Strong)", v: analytics.readiness_histogram.band_60_79, t: "firoza" as const },
                  { l: "40–59% (Building)", v: analytics.readiness_histogram.band_40_59, t: "lapis" as const },
                  { l: "20–39% (Early)", v: analytics.readiness_histogram.band_20_39, t: "turmeric" as const },
                  { l: "0–19% (At Risk)", v: analytics.readiness_histogram.band_0_19, t: "sindoor" as const },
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

          {/* Subject Cohort Table */}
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

          {/* Top 50 Ready Candidates */}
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
        </div>
      )}

      {/* Tab 2: Exam Configuration */}
      {tab === "config" && (
        <form
          onSubmit={handleSaveConfig}
          className="sheet-card p-5 max-w-2xl space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Full Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui"
              />
            </div>
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Short Title
              </label>
              <input
                type="text"
                value={shortTitle}
                onChange={(e) => setShortTitle(e.target.value)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-ui"
              />
            </div>
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                BPS Scale
              </label>
              <input
                type="text"
                value={bps}
                onChange={(e) => setBps(e.target.value)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
            <div>
              <label className="block text-caption font-semibold uppercase text-ink-soft mb-1">
                Official Test Date
              </label>
              <input
                type="date"
                value={testDate}
                onChange={(e) => setTestDate(e.target.value)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper text-caption font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Mock Questions
              </label>
              <input
                type="number"
                value={mockQ}
                onChange={(e) => setMockQ(Number(e.target.value) || 100)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono"
              />
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Mock Duration (min)
              </label>
              <input
                type="number"
                value={mockMin}
                onChange={(e) => setMockMin(Number(e.target.value) || 90)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono"
              />
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Negative Penalty
              </label>
              <input
                type="number"
                step="0.05"
                value={negPen}
                onChange={(e) => setNegPen(Number(e.target.value) || 0)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono"
              />
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Passing %
              </label>
              <input
                type="number"
                value={passPct}
                onChange={(e) => setPassPct(Number(e.target.value) || 40)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono"
              />
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Free Daily MCQs
              </label>
              <input
                type="number"
                value={freeDaily}
                onChange={(e) => setFreeDaily(Number(e.target.value) || 0)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono"
              />
            </div>
            <div>
              <label className="block text-caption text-ink-soft mb-1">
                Free Full Mocks
              </label>
              <input
                type="number"
                value={freeMocks}
                onChange={(e) => setFreeMocks(Number(e.target.value) || 0)}
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-ui cursor-pointer">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
              className="accent-lapis"
            />
            <span>Published (visible in candidate catalog &amp; SEO pages)</span>
          </label>

          {cfgNotice && (
            <p className="text-caption font-medium text-sabz">{cfgNotice}</p>
          )}

          <Button type="submit" variant="lapis" size="md" disabled={savingCfg}>
            {savingCfg ? "Saving..." : "Save Configuration"}
          </Button>
        </form>
      )}

      {/* Tab 3: Syllabus Subjects Editor */}
      {tab === "subjects" && (
        <div className="space-y-5">
          <div className="sheet-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                  <th className="py-2 px-4">Subject</th>
                  <th className="py-2 px-3 text-right">Weight %</th>
                  <th className="py-2 px-3 text-right">Mock Alloc</th>
                  <th className="py-2 px-3 text-right">MCQs</th>
                  <th className="py-2 px-3">State</th>
                  <th className="py-2 px-4 text-right">Toggle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {exam.subjects.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 px-4 font-medium text-ink">
                      {s.name}{" "}
                      <span className="text-caption font-mono text-ink-muted">
                        ({s.slug})
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {s.weight_pct}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {s.mock_allocation}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {s.question_count}
                    </td>
                    <td className="py-2.5 px-3 text-caption font-mono uppercase">
                      {s.is_active ? "Active" : "Inactive"}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void toggleSubjectActive(s)}
                        className="text-caption font-semibold text-lapis hover:underline cursor-pointer"
                      >
                        {s.is_active ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={handleAddSubject}
            className="sheet-card p-4 flex flex-wrap items-end gap-3"
          >
            <div className="flex-1 min-w-44">
              <label className="block text-caption text-ink-soft mb-1">
                New Subject Name
              </label>
              <input
                type="text"
                required
                value={newSubjName}
                onChange={(e) => setNewSubjName(e.target.value)}
                placeholder="e.g. Geography"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper"
              />
            </div>
            <div className="w-40">
              <label className="block text-caption text-ink-soft mb-1">
                Slug
              </label>
              <input
                type="text"
                required
                value={newSubjSlug}
                onChange={(e) => setNewSubjSlug(e.target.value)}
                placeholder="geography"
                className="w-full h-9 px-3 rounded-sm border border-rule bg-paper font-mono text-caption"
              />
            </div>
            <div className="w-24">
              <label className="block text-caption text-ink-soft mb-1">
                Weight %
              </label>
              <input
                type="number"
                value={newSubjWeight}
                onChange={(e) => setNewSubjWeight(Number(e.target.value) || 0)}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper font-mono"
              />
            </div>
            <div className="w-24">
              <label className="block text-caption text-ink-soft mb-1">
                Mock Qs
              </label>
              <input
                type="number"
                value={newSubjAlloc}
                onChange={(e) => setNewSubjAlloc(Number(e.target.value) || 0)}
                className="w-full h-9 px-2.5 rounded-sm border border-rule bg-paper font-mono"
              />
            </div>
            <Button type="submit" variant="lapis" size="sm" disabled={savingSubj}>
              {savingSubj ? "Adding..." : "+ Add Subject"}
            </Button>
            {subjNotice && (
              <span className="text-caption text-sabz">{subjNotice}</span>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
