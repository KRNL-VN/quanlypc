import { createServiceRoleSupabase } from "@/lib/supabase/server";
import { sha256Hex } from "@/lib/crypto";

export interface AuthenticatedDevice {
  deviceId: string;
  credentialId: string;
  hostname: string;
}

/**
 * Authenticates Windows Agent requests via Bearer token + X-Device-Id.
 * Guarantees that a device token can ONLY access its own deviceId and is not revoked.
 */
export async function authenticateAgentRequest(
  request: Request
): Promise<AuthenticatedDevice | null> {
  const authHeader = request.headers.get("authorization") || "";
  const deviceIdHeader = request.headers.get("x-device-id")?.trim();

  if (!authHeader.startsWith("Bearer ") || !deviceIdHeader) {
    return null;
  }

  const plainToken = authHeader.slice(7).trim();
  if (!plainToken || plainToken.length < 20) {
    return null;
  }

  const tokenHash = sha256Hex(plainToken);
  const admin = createServiceRoleSupabase();

  const { data: cred, error } = await admin
    .from("device_credentials")
    .select("id, device_id, revoked_at, devices(hostname, is_archived)")
    .eq("token_hash", tokenHash)
    .eq("device_id", deviceIdHeader)
    .is("revoked_at", null)
    .maybeSingle();

  if (error || !cred) {
    return null;
  }

  const deviceData = Array.isArray(cred.devices)
    ? cred.devices[0]
    : cred.devices;
  if (!deviceData || deviceData.is_archived) {
    return null;
  }

  // Update last_used_at asynchronously (non-blocking best effort)
  await admin
    .from("device_credentials")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", cred.id);

  return {
    deviceId: cred.device_id,
    credentialId: cred.id,
    hostname: deviceData.hostname,
  };
}
