import type { JobProgressPayload } from "@/lib/types/candidate";

interface KashiHeatmapProps {
  heatmap: JobProgressPayload["activity"]["heatmap_84d"];
  dailyGoal: number;
  todayIso: string; // YYYY-MM-DD (computed on server)
  streakDays: number;
  studySeconds: number;
  prepareSessions: number;
  mocksFull: number;
}

function build84DayGrid(
  todayIso: string,
  heatmap: JobProgressPayload["activity"]["heatmap_84d"]
) {
  const byDay = new Map(heatmap.map((h) => [h.day, h]));
  const [y, m, d] = todayIso.split("-").map(Number);
  const endUtc = Date.UTC(y || 2026, (m || 1) - 1, d || 1);
  const days: Array<{
    day: string;
    answers: number;
    correct: number;
    mocks: number;
  }> = [];

  for (let offset = 83; offset >= 0; offset--) {
    const dt = new Date(endUtc - offset * 86400000);
    const iso = dt.toISOString().slice(0, 10);
    const rec = byDay.get(iso);
    days.push({
      day: iso,
      answers: rec?.answers_count ?? 0,
      correct: rec?.correct_count ?? 0,
      mocks: rec?.mocks ?? 0,
    });
  }
  return days;
}

function formatStudyTime(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${Math.max(0, mins)}m`;
}

export function KashiHeatmap({
  heatmap,
  dailyGoal,
  todayIso,
  streakDays,
  studySeconds,
  prepareSessions,
  mocksFull,
}: KashiHeatmapProps) {
  const days = build84DayGrid(todayIso, heatmap);
  const goal = Math.max(10, dailyGoal);

  // Organize into 12 columns of 7 days
  const weeks: Array<typeof days> = [];
  for (let w = 0; w < 12; w++) {
    weeks.push(days.slice(w * 7, w * 7 + 7));
  }

  return (
    <section className="sheet-card p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-section font-ui font-semibold text-ink">
            12-Week Study Activity
          </h2>
          <p className="text-caption font-ui text-ink-muted">
            Last 84 days (PKT) · Turmeric center dot marks daily goal ({goal}{" "}
            MCQs)
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-caption font-mono text-ink-muted">
          <span>Less</span>
          <span className="size-3 rounded-xs bg-heat-0 border border-rule" />
          <span className="size-3 rounded-xs bg-heat-1" />
          <span className="size-3 rounded-xs bg-heat-2" />
          <span className="size-3 rounded-xs bg-heat-3" />
          <span className="size-3 rounded-xs bg-heat-4" />
          <span>More</span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div
          className="inline-grid grid-flow-col gap-1.5"
          aria-label="84-day activity heatmap"
        >
          {weeks.map((week, wIdx) => (
            <div key={wIdx} className="grid grid-rows-7 gap-1.5">
              {week.map((cell) => {
                const heatClass =
                  cell.answers === 0
                    ? "bg-heat-0 border border-rule/70"
                    : cell.answers < Math.ceil(goal * 0.35)
                      ? "bg-heat-1"
                      : cell.answers < Math.ceil(goal * 0.7)
                        ? "bg-heat-2"
                        : cell.answers < goal
                          ? "bg-heat-3"
                          : "bg-heat-4";
                const hitGoal = cell.answers >= goal;

                return (
                  <div
                    key={cell.day}
                    title={`${cell.day}: ${cell.answers} MCQs answered (${cell.correct} correct${
                      cell.mocks > 0 ? `, ${cell.mocks} mock` : ""
                    })`}
                    className={`size-4 sm:size-4.5 rounded-xs relative flex items-center justify-center ${heatClass}`}
                  >
                    {hitGoal && (
                      <span
                        aria-hidden="true"
                        className="size-1.5 rounded-full bg-turmeric"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-rule font-mono">
        <div>
          <dt className="text-caption font-ui uppercase text-ink-muted">
            Job Streak
          </dt>
          <dd className="text-num font-semibold text-ink mt-0.5">
            {streakDays} day{streakDays === 1 ? "" : "s"}
          </dd>
        </div>
        <div>
          <dt className="text-caption font-ui uppercase text-ink-muted">
            Study Time
          </dt>
          <dd className="text-num font-semibold text-ink mt-0.5">
            {formatStudyTime(studySeconds)}
          </dd>
        </div>
        <div>
          <dt className="text-caption font-ui uppercase text-ink-muted">
            Prepare Papers
          </dt>
          <dd className="text-num font-semibold text-ink mt-0.5">
            {prepareSessions}
          </dd>
        </div>
        <div>
          <dt className="text-caption font-ui uppercase text-ink-muted">
            Full Mocks
          </dt>
          <dd className="text-num font-semibold text-ink mt-0.5">
            {mocksFull}
          </dd>
        </div>
      </dl>
    </section>
  );
}
