"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import type { JobProgressPayload } from "@/lib/types/candidate";

interface MockTrendChartProps {
  points: JobProgressPayload["mock_trend"];
  targetScore: number;
  passingScore: number;
  jobSlug: string;
  readOnly?: boolean;
}

export function MockTrendChart({
  points,
  targetScore,
  passingScore,
  jobSlug,
  readOnly = false,
}: MockTrendChartProps) {
  const router = useRouter();

  const width = 640;
  const height = 210;
  const padLeft = 36;
  const padRight = 64;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yForPct = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    return padTop + plotH * (1 - clamped / 100);
  };

  const xForIdx = (idx: number, total: number) => {
    if (total <= 1) return padLeft + plotW / 2;
    return padLeft + (idx / (total - 1)) * plotW;
  };

  if (points.length === 0) {
    return (
      <div className="sheet-card p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-section font-ui font-semibold text-ink">
            Mock Score Trajectory
          </h2>
          <span className="text-caption font-mono text-ink-muted">
            Target {targetScore}%
          </span>
        </div>

        <div className="rounded-sm border border-dashed border-rule-strong bg-sunk/60 p-6 text-center space-y-3">
          <p className="text-ui font-read text-ink-soft">
            Take your first Mock Test to plot your score trend against the{" "}
            <strong className="font-mono text-ink">{targetScore}%</strong>{" "}
            target line.
          </p>
          {!readOnly && (
            <Link
              href={`/jobs/${jobSlug}/mock`}
              className="btn-lapis inline-flex items-center min-h-10 px-4 text-ui font-ui font-semibold"
            >
              Take Mock Nº 1 →
            </Link>
          )}
        </div>
      </div>
    );
  }

  const coords = points.map((p, idx) => ({
    ...p,
    x: xForIdx(idx, points.length),
    y: yForPct(Number(p.percentage || 0)),
    pctNum: Number(p.percentage || 0),
  }));

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const yTarget = yForPct(targetScore);
  const yPass = yForPct(passingScore);

  return (
    <div className="sheet-card p-5 sm:p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-section font-ui font-semibold text-ink">
            Mock Score Trajectory
          </h2>
          <p className="text-caption font-ui text-ink-muted">
            {readOnly
              ? "Solid dots = Full Mock · Hollow rings = Mini Mock"
              : "Click any point to open its Gazette Result Card · Solid = Full · Ring = Mini"}
          </p>
        </div>
        <span className="text-caption font-mono text-ink-muted">
          {points.length} mock{points.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[440px] h-auto"
          role="img"
          aria-label={`Mock score trend across ${points.length} attempts`}
        >
          {/* Horizontal rules 0 / 25 / 50 / 75 / 100 */}
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = yForPct(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  x2={width - padRight}
                  y1={y}
                  y2={y}
                  stroke="var(--rule-subtle)"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="10"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-martian-stack)"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Passing reference line */}
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={yPass}
            y2={yPass}
            stroke="var(--rule-strong)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <text
            x={width - padRight + 6}
            y={yPass + 3}
            fontSize="10"
            fill="var(--ink-muted)"
            fontFamily="var(--font-martian-stack)"
          >
            Pass {passingScore}%
          </text>

          {/* Target reference line (turmeric dashed) */}
          <line
            x1={padLeft}
            x2={width - padRight}
            y1={yTarget}
            y2={yTarget}
            stroke="var(--turmeric)"
            strokeWidth="1.5"
            strokeDasharray="5 4"
          />
          <text
            x={width - padRight + 6}
            y={yTarget + 3}
            fontSize="10"
            fontWeight="700"
            fill="var(--turmeric-ink)"
            fontFamily="var(--font-martian-stack)"
          >
            Target {targetScore}%
          </text>

          {/* Connecting polyline */}
          {coords.length > 1 && (
            <polyline
              fill="none"
              stroke="var(--ink)"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polylinePoints}
            />
          )}

          {/* Data Points */}
          {coords.map((c, idx) => {
            const isFull = c.mode === "mock_full";
            return (
              <g
                key={c.attempt_id}
                className={readOnly ? "" : "cursor-pointer"}
                onClick={
                  readOnly
                    ? undefined
                    : () => router.push(`/mock/${c.session_id}/result`)
                }
              >
                <title>
                  {`${c.title}: ${c.pctNum.toFixed(1)}% (${c.final_score}/${c.max_score})`}
                </title>
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isFull ? 5.5 : 5}
                  fill={isFull ? "var(--lapis)" : "var(--paper-raised)"}
                  stroke="var(--lapis)"
                  strokeWidth="2.2"
                />
                <text
                  x={c.x}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-martian-stack)"
                >
                  #{idx + 1}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
