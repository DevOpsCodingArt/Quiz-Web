"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatAppError } from "@/lib/errors/mapError";
import { useRouteReturnReset } from "@/lib/hooks/useRouteReturnReset";
import type { MockLobbyData } from "@/lib/data/mock";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { JaaliEmptyState } from "@/components/ui/JaaliEmptyState";
import { ACCENT_BADGE } from "@/components/jobs/accentStyles";

type MockKind = "full" | "mini_50" | "mini_25";

interface MockLobbyWorkspaceProps {
  lobby: MockLobbyData;
}

function formatDurationMinSec(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

function formatShortDate(iso: string): string {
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

export function MockLobbyWorkspace({ lobby }: MockLobbyWorkspaceProps) {
  const router = useRouter();
  const {
    progress,
    freeMockLimit,
    fullMocksTaken,
    marksPerCorrect,
    activeMock,
    pastMocks,
  } = lobby;
  const { job, enrollment, coverage, subjects } = progress;

  const [pendingKind, setPendingKind] = useState<MockKind | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useRouteReturnReset(() => {
    setStarting(false);
    setPendingKind(null);
    setError(null);
  });

  const penalty = Number(job.negative_marking_penalty || 0);
  const hasNegative = penalty > 0;
  const fullLocked =
    !enrollment.has_paid_pass &&
    freeMockLimit > 0 &&
    fullMocksTaken >= freeMockLimit;

  const availableBank = coverage.total_mcqs;
  const fullEffectiveQ = Math.min(job.mock_total_questions, availableBank);
  const mini50Target = Math.min(50, job.mock_total_questions);
  const mini50EffectiveQ = Math.min(mini50Target, availableBank);
  const mini25Target = Math.min(25, job.mock_total_questions);
  const mini25EffectiveQ = Math.min(mini25Target, availableBank);

  const calcMinutes = (qCount: number) =>
    Math.max(
      5,
      Math.round(
        (job.mock_duration_minutes * qCount) /
          Math.max(1, job.mock_total_questions)
      )
    );

  async function handleStartMock() {
    if (!pendingKind) return;
    setStarting(true);
    setError(null);

    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: rpcErr } = await supabase.rpc("create_mock_session", {
        p_exam_id: job.exam_id,
        p_kind: pendingKind,
      });
      if (rpcErr || !data?.session_id) {
        throw new Error(rpcErr?.message || "Could not start Mock Test.");
      }

      router.push(`/mock/${data.session_id}`);
    } catch (err) {
      setError(formatAppError(err, "Could not create mock session."));
      setStarting(false);
    }
  }

  const pendingMeta =
    pendingKind === "full"
      ? {
          title: "Official Full Mock",
          questions: fullEffectiveQ,
          minutes: calcMinutes(fullEffectiveQ),
        }
      : pendingKind === "mini_50"
        ? {
            title: "Mini Mock — Half Paper",
            questions: mini50EffectiveQ,
            minutes: calcMinutes(mini50EffectiveQ),
          }
        : {
            title: "Quick Sprint Mock",
            questions: mini25EffectiveQ,
            minutes: calcMinutes(mini25EffectiveQ),
          };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-xs border text-caption font-mono font-semibold uppercase ${ACCENT_BADGE[job.theme_accent]}`}
          >
            {job.agency_short}
          </span>
          <span className="text-caption font-mono uppercase text-ink-muted">
            Examination Hall · Strict Server Timer ·{" "}
            {hasNegative
              ? `-${penalty.toFixed(2)} Negative Marking`
              : "No Negative Marking"}
          </span>
        </div>
        <h1 className="font-display text-display-m sm:text-display-l text-ink">
          Mock Test Lobby
        </h1>
        <p className="text-body font-read text-ink-soft max-w-2xl">
          Simulate real {job.agency_short} exam pressure for {job.short_title}.
          Zero answer keys or hints leave the server until you submit your OMR
          paper.
        </p>
      </div>

      {/* Active Unsubmitted Mock Banner */}
      {activeMock && (
        <section className="sheet-card border-l-4 border-l-turmeric p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-caption font-mono uppercase tracking-wider text-turmeric-ink font-semibold">
              Mock In Progress — Clock Is Running
            </p>
            <p className="text-body font-ui font-semibold text-ink">
              {activeMock.title} ({activeMock.total_questions} MCQs ·{" "}
              <span className="font-mono">
                {formatDurationMinSec(activeMock.remaining_seconds)}
              </span>{" "}
              left)
            </p>
          </div>
          <Link
            href={`/mock/${activeMock.session_id}`}
            className="btn-turmeric inline-flex items-center justify-center min-h-11 px-5 text-ui font-ui font-semibold whitespace-nowrap"
          >
            Re-enter Exam Hall →
          </Link>
        </section>
      )}

      {/* Mock Selection Cards */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Card 1: Featured Official Full Mock */}
        <article className="gazette-frame p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-caption font-mono uppercase font-semibold text-lapis">
                Official Simulation
              </span>
              <span className="text-caption font-mono uppercase text-ink-muted">
                {enrollment.has_paid_pass
                  ? "Job Pass · Unlimited"
                  : fullLocked
                    ? `Free Limit (${fullMocksTaken}/${freeMockLimit})`
                    : `${freeMockLimit - fullMocksTaken} Free Left`}
              </span>
            </div>

            <div>
              <h2 className="font-display text-display-m text-ink">
                Official Full Mock
              </h2>
              <p className="mt-1 text-caption font-mono text-ink-soft">
                {job.mock_total_questions} MCQs pattern ·{" "}
                {job.mock_duration_minutes} min · +{marksPerCorrect.toFixed(2)}{" "}
                / {hasNegative ? `-${penalty.toFixed(2)}` : "0.00"}
              </p>
            </div>

            <p className="text-ui font-read text-ink-soft">
              Weighted proportionally across all {subjects.length} syllabus
              subjects. Prioritizes MCQs you have never seen in a mock.
            </p>

            {availableBank < job.mock_total_questions && availableBank > 0 && (
              <p className="text-caption font-mono text-turmeric-ink bg-turmeric-tint border border-turmeric-border rounded-xs px-2.5 py-1.5">
                Starter bank active: draws all {fullEffectiveQ} verified MCQs (
                {calcMinutes(fullEffectiveQ)} min scaled clock).
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Button
              variant="turmeric"
              size="lg"
              disabled={fullLocked || availableBank === 0 || Boolean(activeMock)}
              onClick={() => {
                setError(null);
                setPendingKind("full");
              }}
              className="w-full"
            >
              {activeMock
                ? "Finish Active Mock First"
                : fullLocked
                  ? `Free Limit Reached (${fullMocksTaken}/${freeMockLimit})`
                  : "Start Official Full Mock →"}
            </Button>
            {fullLocked && !activeMock && (
              <p className="text-caption font-ui text-ink-muted text-center">
                Free tier includes {freeMockLimit} Official Full Mock per job (Mini Mocks remain unlimited). Ask an administrator to activate a Job Pass for unlimited Full Mocks.
              </p>
            )}
          </div>
        </article>

        {/* Card 2: Mini Mock 50 */}
        <article className="sheet-card p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <span className="text-caption font-mono uppercase font-semibold text-firoza">
              Half Paper
            </span>

            <div>
              <h2 className="font-display text-display-m text-ink">
                Mini Mock ({mini50EffectiveQ})
              </h2>
              <p className="mt-1 text-caption font-mono text-ink-soft">
                {mini50EffectiveQ} MCQs · {calcMinutes(mini50EffectiveQ)} min ·{" "}
                {hasNegative ? `-${penalty.toFixed(2)} wrong` : "No penalty"}
              </p>
            </div>

            <p className="text-ui font-read text-ink-soft">
              Same official syllabus proportions and negative marking, compressed
              into a focused half-length sitting.
            </p>
          </div>

          <Button
            variant="lapis"
            size="md"
            disabled={availableBank === 0 || Boolean(activeMock)}
            onClick={() => {
              setError(null);
              setPendingKind("mini_50");
            }}
            className="w-full"
          >
            {activeMock ? "Finish Active Mock First" : "Start Mini Mock →"}
          </Button>
        </article>

        {/* Card 3: Quick Sprint 25 */}
        <article className="sheet-card p-6 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <span className="text-caption font-mono uppercase font-semibold text-ink-muted">
              Weeknight Speed Check
            </span>

            <div>
              <h2 className="font-display text-display-m text-ink">
                Quick Sprint ({mini25EffectiveQ})
              </h2>
              <p className="mt-1 text-caption font-mono text-ink-soft">
                {mini25EffectiveQ} MCQs · {calcMinutes(mini25EffectiveQ)} min ·{" "}
                {hasNegative ? `-${penalty.toFixed(2)} wrong` : "No penalty"}
              </p>
            </div>

            <p className="text-ui font-read text-ink-soft">
              Fast timed simulation under real marking pressure to sharpen pace
              and elimination discipline.
            </p>
          </div>

          <Button
            variant="outline"
            size="md"
            disabled={availableBank === 0 || Boolean(activeMock)}
            onClick={() => {
              setError(null);
              setPendingKind("mini_25");
            }}
            className="w-full"
          >
            {activeMock ? "Finish Active Mock First" : "Start Quick Sprint →"}
          </Button>
        </article>
      </section>

      {/* Past Mock Attempts Ledger */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-section font-ui font-semibold text-ink">
            Past Mock Attempts ({pastMocks.length})
          </h2>
          <span className="text-caption font-mono text-ink-muted">
            Target {enrollment.target_score}% · Pass {job.passing_percentage}%
          </span>
        </div>

        {pastMocks.length === 0 ? (
          <JaaliEmptyState
            title="No Mock Papers Submitted Yet"
            description="Start your first Official Full Mock or Mini Mock above to generate your Gazette Result Card and score trend."
          />
        ) : (
          <div className="sheet-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-rule bg-sunk text-caption font-mono uppercase text-ink-muted">
                  <th className="py-3 px-4 font-semibold">Attempt</th>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold text-right">Score</th>
                  <th className="py-3 px-4 font-semibold text-right">Result</th>
                  <th className="py-3 px-4 font-semibold text-right">
                    C / W / S
                  </th>
                  <th className="py-3 px-4 font-semibold text-right">Time</th>
                  <th className="py-3 px-4 font-semibold text-right">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-ui font-ui">
                {pastMocks.map((m) => (
                  <tr
                    key={m.id}
                    className="hover:bg-paper-hover transition-colors"
                  >
                    <td className="py-3 px-4 font-semibold text-ink whitespace-nowrap">
                      {m.title}
                      {m.was_auto_submitted && (
                        <span className="ml-2 text-caption font-mono text-ink-muted">
                          (auto)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-caption font-mono text-ink-soft whitespace-nowrap">
                      {formatShortDate(m.created_at)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-ink whitespace-nowrap">
                      {m.final_score.toFixed(2)} / {m.max_score.toFixed(0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                      <span className="font-semibold text-ink">
                        {m.percentage.toFixed(1)}%
                      </span>
                      {m.delta_pct !== null && m.delta_pct !== 0 && (
                        <span
                          className={`ml-1.5 text-caption font-semibold ${
                            m.delta_pct > 0 ? "text-sabz" : "text-sindoor"
                          }`}
                        >
                          {m.delta_pct > 0 ? `▲ +${m.delta_pct}` : `▼ ${m.delta_pct}`}%
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-caption whitespace-nowrap">
                      <span className="text-sabz">{m.correct}</span>
                      {" / "}
                      <span className="text-sindoor">{m.wrong}</span>
                      {" / "}
                      <span className="text-ink-muted">{m.skipped}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-caption text-ink-soft whitespace-nowrap">
                      {formatDurationMinSec(m.duration_seconds)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <Link
                        href={`/mock/${m.session_id}/result`}
                        className="text-caption font-ui font-semibold text-lapis hover:underline"
                      >
                        Forensic Review →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Invigilator Rules Confirmation Modal */}
      <ConfirmDialog
        open={pendingKind !== null}
        onClose={() => {
          if (!starting) setPendingKind(null);
        }}
        title={`Invigilator Rules · ${pendingMeta.title}`}
        description={`${pendingMeta.questions} MCQs · ${pendingMeta.minutes} minutes · Strict exam conditions`}
      >
        <div className="space-y-4">
          <ol className="list-decimal list-inside space-y-2 text-ui font-read text-ink-soft">
            <li>
              The exam clock runs continuously on the server and{" "}
              <strong className="text-ink">cannot be paused</strong>.
            </li>
            <li>
              <strong className="text-ink">Zero answers or explanations</strong>{" "}
              are revealed until you submit your OMR sheet or time expires.
            </li>
            <li>
              {hasNegative ? (
                <>
                  Each wrong answer deducts{" "}
                  <strong className="font-mono text-sindoor">
                    -{penalty.toFixed(2)}
                  </strong>{" "}
                  marks; unanswered items deduct{" "}
                  <strong className="font-mono text-ink">0.00</strong> (use
                  Clear Answer strategically).
                </>
              ) : (
                <>No negative marking applies to this job pattern.</>
              )}
            </li>
            <li>
              Your answers autosave continuously. If 4G drops or you reload, you
              resume right where you left off.
            </li>
          </ol>

          {error && (
            <p
              role="alert"
              className="text-caption font-ui text-sindoor bg-sindoor-tint border border-sindoor-border rounded-sm px-3 py-2"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-rule">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPendingKind(null)}
              disabled={starting}
            >
              Cancel
            </Button>
            <Button
              variant="turmeric"
              size="sm"
              onClick={handleStartMock}
              disabled={starting}
            >
              {starting ? "Opening Exam Hall..." : "I Understand — Start Clock →"}
            </Button>
          </div>
        </div>
      </ConfirmDialog>
    </div>
  );
}
