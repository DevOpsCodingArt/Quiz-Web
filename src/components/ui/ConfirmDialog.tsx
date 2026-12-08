"use client";

import { useEffect, type ReactNode } from "react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  maxWidthClass?: string;
  onClose: () => void;
  children: ReactNode;
}

export function ConfirmDialog({
  open,
  title,
  description,
  maxWidthClass = "max-w-md",
  onClose,
  children,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dialog-title"
      className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={`gazette-frame w-full ${maxWidthClass} p-6 space-y-4`}>
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2
              id="dialog-title"
              className="font-display text-display-m text-ink"
            >
              {title}
            </h2>
            {description && (
              <p className="text-ui font-read text-ink-soft">{description}</p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="size-9 inline-flex items-center justify-center rounded-sm text-ink-soft hover:text-ink hover:bg-paper-hover cursor-pointer"
          >
            ✕
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}
