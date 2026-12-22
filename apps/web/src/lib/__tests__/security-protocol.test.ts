import { describe, expect, it } from "vitest";
import {
  getPasswordExpiryStatus,
  isDeviceOnline,
  isValidUsername,
  usernameToInternalEmail,
  validatePasswordStrength,
} from "@quanlypc/shared";
import {
  ALLOWED_COMMANDS,
  PROTECTED_PROCESS_NAMES,
} from "@quanlypc/protocol";
import {
  generateDeviceToken,
  generatePairingCode,
  normalizePairingCode,
  sha256Hex,
} from "@/lib/crypto";

describe("Security & Password Policy", () => {
  it("enforces strong password requirements", () => {
    expect(validatePasswordStrength("admin_quanlypc").valid).toBe(false);
    expect(validatePasswordStrength("short1!A").valid).toBe(false);
    expect(validatePasswordStrength("StrongPass2026!").valid).toBe(true);
  });

  it("enforces mandatory change on first login and 180-day expiry with 15-day warning", () => {
    const firstLogin = getPasswordExpiryStatus(null, true);
    expect(firstLogin.mustChange).toBe(true);
    expect(firstLogin.expired).toBe(true);

    const freshDate = new Date().toISOString();
    const fresh = getPasswordExpiryStatus(freshDate, false);
    expect(fresh.mustChange).toBe(false);
    expect(fresh.warning).toBe(false);
    expect(fresh.daysRemaining).toBe(180);

    const day170 = new Date(Date.now() - 170 * 86_400_000).toISOString();
    const warn = getPasswordExpiryStatus(day170, false);
    expect(warn.mustChange).toBe(false);
    expect(warn.warning).toBe(true);
    expect(warn.daysRemaining).toBeLessThanOrEqual(15);

    const day181 = new Date(Date.now() - 181 * 86_400_000).toISOString();
    const expired = getPasswordExpiryStatus(day181, false);
    expect(expired.mustChange).toBe(true);
    expect(expired.expired).toBe(true);
  });

  it("validates usernames and maps to internal email", () => {
    expect(isValidUsername("admin_quanlypc")).toBe(true);
    expect(isValidUsername("ab")).toBe(false);
    expect(isValidUsername("bad user!")).toBe(false);
    expect(usernameToInternalEmail("Admin_QuanLyPC")).toBe(
      "admin_quanlypc@quanlypc.local"
    );
  });
});

describe("Pairing Codes & Device Tokens", () => {
  it("generates formatted pairing codes and hashes deterministically", () => {
    const code = generatePairingCode();
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const norm = normalizePairingCode(code.toLowerCase());
    expect(norm).toHaveLength(8);
    expect(sha256Hex(norm)).toHaveLength(64);
  });

  it("generates 256-bit device tokens with prefix and SHA-256 hash", () => {
    const t1 = generateDeviceToken();
    const t2 = generateDeviceToken();
    expect(t1.plainToken.startsWith("qlpc_")).toBe(true);
    expect(t1.tokenHash).toBe(sha256Hex(t1.plainToken));
    expect(t1.plainToken).not.toBe(t2.plainToken);
  });
});

describe("Command Whitelist & Process Protection", () => {
  it("strictly excludes arbitrary shell/PowerShell execution", () => {
    const list = ALLOWED_COMMANDS as readonly string[];
    expect(list).toContain("shutdown");
    expect(list).toContain("wol_relay");
    expect(list).not.toContain("powershell");
    expect(list).not.toContain("cmd");
    expect(list).not.toContain("exec");
    expect(list).not.toContain("shell");
  });

  it("protects critical Windows system processes and QuanLyPC Agent", () => {
    const list = PROTECTED_PROCESS_NAMES as readonly string[];
    expect(list).toContain("lsass");
    expect(list).toContain("csrss");
    expect(list).toContain("quanlypc.agent");
  });

  it("accurately computes online/offline state from last_seen_at", () => {
    expect(isDeviceOnline(new Date().toISOString())).toBe(true);
    expect(
      isDeviceOnline(new Date(Date.now() - 200 * 1000).toISOString())
    ).toBe(false);
    expect(isDeviceOnline(null)).toBe(false);
  });
});
