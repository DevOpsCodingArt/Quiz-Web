import type { ThemeAccent } from "@/lib/types/candidate";

export const ACCENT_TOP_BORDER: Record<ThemeAccent, string> = {
  lapis: "border-t-lapis",
  firoza: "border-t-firoza",
  sabz: "border-t-sabz",
  turmeric: "border-t-turmeric",
};

export const ACCENT_BADGE: Record<ThemeAccent, string> = {
  lapis: "text-lapis bg-lapis-tint border-lapis-border",
  firoza: "text-firoza-ink bg-firoza-tint border-firoza-border",
  sabz: "text-sabz bg-sabz-tint border-sabz-border",
  turmeric: "text-turmeric-ink bg-turmeric-tint border-turmeric-border",
};

export const ACCENT_BAR_BG: Record<ThemeAccent, string> = {
  lapis: "bg-lapis",
  firoza: "bg-firoza",
  sabz: "bg-sabz",
  turmeric: "bg-turmeric",
};
