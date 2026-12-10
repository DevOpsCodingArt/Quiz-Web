/**
 * Ensures post-auth redirect targets stay strictly on-origin relative paths.
 * Rejects protocol-relative (`//`), backslash-prefixed (`/\`), external URLs,
 * and control characters.
 */
export function sanitizeNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return "/";
  }
  return trimmed;
}
