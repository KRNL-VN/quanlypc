import crypto from "crypto";

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * Generates an unambiguous 8-character uppercase pairing code (e.g., "K7M2-9PX4").
 */
export function generatePairingCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(8);
  let raw = "";
  for (let i = 0; i < 8; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

export function normalizePairingCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Generates a 256-bit cryptographically random device token with prefix "qlpc_".
 */
export function generateDeviceToken(): {
  plainToken: string;
  tokenHash: string;
  tokenPrefix: string;
} {
  const secret = crypto.randomBytes(32).toString("base64url");
  const plainToken = `qlpc_${secret}`;
  return {
    plainToken,
    tokenHash: sha256Hex(plainToken),
    tokenPrefix: plainToken.slice(0, 12),
  };
}

export function generateSessionToken(): {
  plainToken: string;
  tokenHash: string;
} {
  const plainToken = `rs_${crypto.randomBytes(24).toString("base64url")}`;
  return {
    plainToken,
    tokenHash: sha256Hex(plainToken),
  };
}
