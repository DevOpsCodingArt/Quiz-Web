export interface PasswordChangeInput {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

const TEMP_PASSWORD_CHARSET =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#";

/**
 * Validates self-service password rotation inputs on client & unit tests.
 * Returns null when valid, or a user-facing error message.
 */
export function validatePasswordChange(input: PasswordChangeInput): string | null {
  if (!input.currentPassword) {
    return "Enter your current password.";
  }
  if (input.newPassword.length < 8) {
    return "New password must be at least 8 characters.";
  }
  if (input.newPassword.length > 128) {
    return "New password must be 128 characters or fewer.";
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
