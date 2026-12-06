"use client";

import { useSyncExternalStore } from "react";

type Theme = "kaghaz" | "lalten";

const THEME_EVENT = "tayyari-theme-change";

function getThemeSnapshot(): Theme {
  const explicit = document.documentElement.getAttribute("data-theme");
  if (explicit === "kaghaz" || explicit === "lalten") return explicit;
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "lalten"
    : "kaghaz";
}

function getServerSnapshot(): Theme {
  return "kaghaz";
}

function subscribeTheme(onStoreChange: () => void) {
  const mql = window.matchMedia("(prefers-color-scheme: dark)");
  mql.addEventListener("change", onStoreChange);
  window.addEventListener(THEME_EVENT, onStoreChange);
  return () => {
    mql.removeEventListener("change", onStoreChange);
    window.removeEventListener(THEME_EVENT, onStoreChange);
  };
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerSnapshot
  );
  const isDark = theme === "lalten";

  function toggleTheme() {
    const next: Theme = isDark ? "kaghaz" : "lalten";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("tayyari-theme", next);
    } catch {
      // Ignore storage errors in restricted browsing modes
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={
        isDark
          ? "Switch to Kaghaz light paper theme"
          : "Switch to Lalten dark lantern theme"
      }
      title={isDark ? "Paper mode (Kaghaz)" : "Lantern mode (Lalten)"}
      className="inline-flex items-center gap-2 min-h-10 px-3 rounded-sheet border border-rule bg-sheet text-ink-soft hover:text-ink hover:border-rule-strong transition-colors cursor-pointer"
    >
      {/* Custom Lantern SVG mark */}
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={isDark ? "text-turmeric" : "text-ink-soft"}
      >
        <path d="M9 4h6" />
        <path d="M10 4v2h4V4" />
        <path d="M7 8a5 5 0 0 1 10 0v6a5 5 0 0 1-10 0V8Z" />
        <path d="M8 19h8" />
        <path d="M12 10v3" />
        {isDark && <circle cx="12" cy="11.5" r="1.5" fill="currentColor" />}
      </svg>
      <span className="hidden sm:inline text-caption font-mono uppercase tracking-wider">
        {isDark ? "Lalten" : "Kaghaz"}
      </span>
    </button>
  );
}
