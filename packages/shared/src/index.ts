export const PASSWORD_MAX_AGE_DAYS = 180;
export const PASSWORD_WARN_BEFORE_DAYS = 15;
export const PAIRING_CODE_TTL_MINUTES = 5;
export const PAIRING_MAX_ATTEMPTS = 5;
export const DEVICE_OFFLINE_THRESHOLD_SECONDS = 150; // 2.5x default 60s heartbeat
export const DEFAULT_HEARTBEAT_INTERVAL_SEC = 60;
export const HIGH_FREQ_HEARTBEAT_INTERVAL_SEC = 5;
export const HIGH_FREQ_WINDOW_SECONDS = 120;

export function usernameToInternalEmail(username: string): string {
  const normalized = username.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
  return `${normalized}@quanlypc.local`;
}

export function isValidUsername(username: string): boolean {
  return /^[a-zA-Z0-9._-]{3,32}$/.test(username.trim());
}

export function validatePasswordStrength(password: string): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (password.length < 10) {
    errors.push("Mật khẩu phải có ít nhất 10 ký tự.");
  }
  if (!/[A-Z]/.test(password)) {
    errors.push("Mật khẩu phải chứa ít nhất 1 chữ in hoa.");
  }
  if (!/[a-z]/.test(password)) {
    errors.push("Mật khẩu phải chứa ít nhất 1 chữ thường.");
  }
  if (!/[0-9]/.test(password)) {
    errors.push("Mật khẩu phải chứa ít nhất 1 chữ số.");
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    errors.push("Mật khẩu phải chứa ít nhất 1 ký tự đặc biệt.");
  }
  return { valid: errors.length === 0, errors };
}

export function getPasswordExpiryStatus(
  passwordChangedAtIso: string | null | undefined,
  mustChangePassword: boolean
): {
  expired: boolean;
  mustChange: boolean;
  warning: boolean;
  daysRemaining: number;
} {
  if (mustChangePassword || !passwordChangedAtIso) {
    return { expired: true, mustChange: true, warning: true, daysRemaining: 0 };
  }
  const changedAt = new Date(passwordChangedAtIso).getTime();
  const ageMs = Date.now() - changedAt;
  const ageDays = ageMs / (1000 * 60 * 60 * 24);
  const daysRemaining = Math.max(0, Math.ceil(PASSWORD_MAX_AGE_DAYS - ageDays));
  const expired = ageDays >= PASSWORD_MAX_AGE_DAYS;
  const warning = !expired && daysRemaining <= PASSWORD_WARN_BEFORE_DAYS;
  return {
    expired,
    mustChange: expired,
    warning,
    daysRemaining,
  };
}

export function formatBytes(mb: number | null | undefined): string {
  if (mb === null || mb === undefined || Number.isNaN(mb)) return "N/A";
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(1)} GB`;
  }
  return `${Math.round(mb)} MB`;
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || seconds < 0) return "N/A";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d} ngày ${h} giờ ${m} phút`;
  if (h > 0) return `${h} giờ ${m} phút`;
  return `${m} phút`;
}

export function isDeviceOnline(lastSeenAt: string | null | undefined): boolean {
  if (!lastSeenAt) return false;
  const diffSec = (Date.now() - new Date(lastSeenAt).getTime()) / 1000;
  return diffSec <= DEVICE_OFFLINE_THRESHOLD_SECONDS;
}
