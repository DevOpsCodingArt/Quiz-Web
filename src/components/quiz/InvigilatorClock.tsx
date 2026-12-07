"use client";

import { useEffect, useRef, useState } from "react";

interface InvigilatorClockProps {
  mode: "countdown" | "stopwatch";
  initialSeconds: number;
  paused?: boolean;
  onExpire?: () => void;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function InvigilatorClock({
  mode,
  initialSeconds,
  paused = false,
  onExpire,
}: InvigilatorClockProps) {
  const [seconds, setSeconds] = useState(Math.max(0, Math.floor(initialSeconds)));
  const expiredCalledRef = useRef(false);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    if (paused) return;
    if (mode === "countdown" && seconds <= 0) {
      if (!expiredCalledRef.current) {
        expiredCalledRef.current = true;
        onExpireRef.current?.();
      }
      return;
    }

    const timer = window.setInterval(() => {
      setSeconds((prev) => {
        if (mode === "stopwatch") return prev + 1;
        if (prev <= 1) {
          if (!expiredCalledRef.current) {
            expiredCalledRef.current = true;
            queueMicrotask(() => onExpireRef.current?.());
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [mode, paused, seconds]);

  const isUrgent = mode === "countdown" && !paused && seconds > 0 && seconds <= 120;
  const isWarning =
    mode === "countdown" && !paused && seconds > 120 && seconds <= 600;

  const badgeClass = paused
    ? "border-rule bg-sunk text-ink-muted opacity-70"
    : isUrgent
      ? "border-sindoor-border bg-sindoor-tint text-sindoor animate-clock-urgent"
      : isWarning
        ? "border-turmeric-border bg-turmeric-tint text-turmeric-ink"
        : "border-rule bg-sunk text-ink";

  return (
    <div
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border text-num font-mono font-semibold ${badgeClass}`}
      aria-label={
        mode === "countdown"
          ? `Time remaining ${formatClock(seconds)}${paused ? ", paused" : ""}`
          : `Elapsed time ${formatClock(seconds)}`
      }
    >
      <span className="mono-wide">{formatClock(seconds)}</span>
      {paused && (
        <span className="text-caption font-ui uppercase tracking-wide">
          Paused
        </span>
      )}
    </div>
  );
}
