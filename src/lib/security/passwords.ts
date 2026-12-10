export interface PasswordChangeInput {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

const TEMP_PASSWORD_CHARSET =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#";

/** Validates a single password against length bounds. Returns null when valid. */
export function validatePassword(password: string): string | null {
  if (password.length < 8) {
    return "Password must be at least 8 characters.";
  }
  if (password.length > 128) {
    return "Password must be 128 characters or fewer.";
  }
  return null;
}

/**
 * Validates self-service password rotation inputs on client & unit tests.
 * Returns null when valid, or a user-facing error message.
 */
export function validatePasswordChange(input: PasswordChangeInput): string | null {
  if (!input.currentPassword) {
    return "Enter your current password.";
  }
  const strengthErr = validatePassword(input.newPassword);
  if (strengthErr) {
    return strengthErr;
  }
  if (input.newPassword === input.currentPassword) {
    return "New password must differ from your current password.";
  }
  if (input.newPassword !== input.confirmPassword) {
    return "New password and confirmation do not match.";
  }
  return null;
}

/** Generates a random cryptographic temporary password for admin provisioning. */
export function generateTempPassword(length = 12): string {
  const bytes = new Uint8Array(Math.max(8, length));
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(
    bytes,
    (b) => TEMP_PASSWORD_CHARSET[b % TEMP_PASSWORD_CHARSET.length]
  ).join("");
}
