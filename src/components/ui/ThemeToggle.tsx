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
      aria-label={isDark ? "Switch to Light mode" : "Switch to Dark mode"}
      title={isDark ? "Dark mode" : "Light mode"}
      className="inline-flex items-center justify-center size-10 rounded-bubble text-ink-soft hover:text-ink hover:bg-paper-hover transition-colors duration-100 cursor-pointer"
    >
      {isDark ? (
        /* Moon icon (Dark mode) */
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="text-turmeric"
        >
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      ) : (
        /* Sun icon (Light mode) */
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2" />
          <path d="M12 20v2" />
          <path d="m4.93 4.93 1.41 1.41" />
          <path d="m17.66 17.66 1.41 1.41" />
          <path d="M2 12h2" />
          <path d="M20 12h2" />
          <path d="m6.34 17.66-1.41 1.41" />
          <path d="m19.07 4.93-1.41 1.41" />
        </svg>
      )}
    </button>
  );
}
