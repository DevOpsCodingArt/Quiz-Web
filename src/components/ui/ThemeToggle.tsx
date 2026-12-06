"use client";

import { useSyncExternalStore } from "react";

type Theme = "kaghaz" | "lalten";

const STORAGE_KEY = "tayyari-theme";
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

function applyThemeToDocument(next: Theme) {
  const root = document.documentElement;
  root.setAttribute("data-theme-switching", "true");
  root.setAttribute("data-theme", next);
  root.style.colorScheme = next === "lalten" ? "dark" : "light";

  // Force synchronous style recalc so all elements paint the new theme on the exact same frame
  void root.offsetHeight;

  window.requestAnimationFrame(() => {
    root.removeAttribute("data-theme-switching");
  });
}

function subscribeTheme(onStoreChange: () => void) {
  const mql = window.matchMedia("(prefers-color-scheme: dark)");

  const handleStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    if (e.newValue === "kaghaz" || e.newValue === "lalten") {
      applyThemeToDocument(e.newValue);
    } else {
      document.documentElement.removeAttribute("data-theme");
      document.documentElement.style.colorScheme = "";
    }
    onStoreChange();
  };

  mql.addEventListener("change", onStoreChange);
  window.addEventListener(THEME_EVENT, onStoreChange);
  window.addEventListener("storage", handleStorage);

  return () => {
    mql.removeEventListener("change", onStoreChange);
    window.removeEventListener(THEME_EVENT, onStoreChange);
    window.removeEventListener("storage", handleStorage);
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
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors in restricted browsing modes
    }
    applyThemeToDocument(next);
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
      className="inline-flex items-center justify-center size-10 rounded-bubble text-ink-soft hover:text-ink hover:bg-paper-hover transition-colors duration-100 cursor-pointer"
    >
      {/* Custom Lantern SVG mark */}
      <svg
        width="20"
        height="20"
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
    </button>
  );
}
