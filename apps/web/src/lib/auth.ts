import { createServerSupabase, createServiceRoleSupabase } from "@/lib/supabase/server";
import { getPasswordExpiryStatus } from "@quanlypc/shared";
import type { UserRole } from "@quanlypc/protocol";
import { redirect } from "next/navigation";

export interface UserProfile {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  is_active: boolean;
  must_change_password: boolean;
  is_default_password: boolean;
  password_changed_at: string | null;
  mfa_enabled: boolean;
  last_login_at: string | null;
}

export async function getCurrentUserContext() {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || !profile.is_active) {
    return null;
  }

  const passwordStatus = getPasswordExpiryStatus(
    profile.password_changed_at,
    profile.must_change_password
  );

  return {
    user,
    profile: profile as UserProfile,
    passwordStatus,
  };
}

export async function requireAuthenticatedUser(options?: {
  allowPasswordChangePending?: boolean;
  requiredRoles?: UserRole[];
}) {
  const ctx = await getCurrentUserContext();
  if (!ctx) {
    redirect("/login");
  }

  if (
    !options?.allowPasswordChangePending &&
    (ctx.passwordStatus.mustChange || ctx.profile.is_default_password)
  ) {
    redirect("/change-password");
  }

  if (
    options?.requiredRoles &&
    !options.requiredRoles.includes(ctx.profile.role)
  ) {
    redirect("/dashboard");
  }

  return ctx;
}

export async function checkDeviceAccess(
  userId: string,
  role: UserRole,
  deviceId: string,
  requireOperate: boolean
): Promise<boolean> {
  if (role === "admin") return true;

  const admin = createServiceRoleSupabase();
  const { data: device } = await admin
    .from("devices")
    .select("owner_id")
    .eq("id", deviceId)
    .maybeSingle();

  if (!device) return false;
  if (device.owner_id === userId) {
    return requireOperate ? role === "operator" : true;
  }

  const { data: perm } = await admin
    .from("device_permissions")
    .select("access_level")
    .eq("device_id", deviceId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!perm) return false;
  if (requireOperate) {
    return perm.access_level === "operator" && role === "operator";
  }
  return true;
}

export async function writeAuditLog(entry: {
  actorId?: string | null;
  actorUsername?: string | null;
  deviceId?: string | null;
  action: string;
  category: "auth" | "device" | "command" | "remote" | "admin" | "security" | "system";
  status?: "success" | "failure" | "blocked";
  ipAddress?: string | null;
  userAgent?: string | null;
  details?: Record<string, unknown>;
}) {
  try {
    const admin = createServiceRoleSupabase();
    await admin.from("audit_logs").insert({
      actor_id: entry.actorId ?? null,
      actor_username: entry.actorUsername ?? null,
      device_id: entry.deviceId ?? null,
      action: entry.action,
      category: entry.category,
      status: entry.status ?? "success",
      ip_address: entry.ipAddress ?? null,
      user_agent: entry.userAgent ?? null,
      details: entry.details ?? {},
    });
  } catch {
    // Never break main request flow if audit logging hits transient error
  }
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") || "unknown";
}
