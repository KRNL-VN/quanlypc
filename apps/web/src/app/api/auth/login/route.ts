import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createServerSupabase,
  createServiceRoleSupabase,
} from "@/lib/supabase/server";
import { getClientIp, writeAuditLog } from "@/lib/auth";
import {
  getPasswordExpiryStatus,
  isValidUsername,
  usernameToInternalEmail,
} from "@quanlypc/shared";

const loginSchema = z.object({
  username: z.string().min(3).max(32),
  password: z.string().min(1).max(200),
});

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MINUTES = 15;

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const userAgent = request.headers.get("user-agent") || "unknown";

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu yêu cầu không hợp lệ." },
      { status: 400 }
    );
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success || !isValidUsername(parsed.data.username)) {
    return NextResponse.json(
      { error: "Tên đăng nhập hoặc mật khẩu không hợp lệ." },
      { status: 400 }
    );
  }

  const username = parsed.data.username.trim().toLowerCase();
  const admin = createServiceRoleSupabase();

  // Check rate limit in last 15 minutes
  const windowStart = new Date(
    Date.now() - LOCKOUT_WINDOW_MINUTES * 60 * 1000
  ).toISOString();

  const { count: failedCount } = await admin
    .from("login_attempts")
    .select("*", { count: "exact", head: true })
    .eq("username", username)
    .eq("ip_address", ip)
    .eq("success", false)
    .gte("attempted_at", windowStart);

  if ((failedCount ?? 0) >= MAX_FAILED_ATTEMPTS) {
    await writeAuditLog({
      actorUsername: username,
      action: "login_rate_limited",
      category: "auth",
      status: "blocked",
      ipAddress: ip,
      userAgent,
      details: { failedCount },
    });
    return NextResponse.json(
      {
        error: `Tài khoản tạm khóa đăng nhập trong ${LOCKOUT_WINDOW_MINUTES} phút do nhập sai quá nhiều lần.`,
      },
      { status: 429 }
    );
  }

  const email = usernameToInternalEmail(username);
  const supabase = await createServerSupabase();

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    await admin.from("login_attempts").insert({
      username,
      ip_address: ip,
      success: false,
    });
    await writeAuditLog({
      actorUsername: username,
      action: "login_failed",
      category: "auth",
      status: "failure",
      ipAddress: ip,
      userAgent,
    });
    return NextResponse.json(
      { error: "Tên đăng nhập hoặc mật khẩu không chính xác." },
      { status: 401 }
    );
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("*")
    .eq("id", data.user.id)
    .maybeSingle();

  if (!profile || !profile.is_active) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: "Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên." },
      { status: 403 }
    );
  }

  await admin.from("login_attempts").insert({
    username,
    ip_address: ip,
    success: true,
  });

  await admin
    .from("profiles")
    .update({ last_login_at: new Date().toISOString() })
    .eq("id", data.user.id);

  await writeAuditLog({
    actorId: data.user.id,
    actorUsername: username,
    action: "login_success",
    category: "auth",
    status: "success",
    ipAddress: ip,
    userAgent,
  });

  // Check MFA status
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const requiresMfa =
    aal?.nextLevel === "aal2" && aal?.currentLevel !== "aal2";

  const passwordStatus = getPasswordExpiryStatus(
    profile.password_changed_at,
    profile.must_change_password
  );

  return NextResponse.json({
    ok: true,
    requiresMfa,
    mustChangePassword: passwordStatus.mustChange || profile.is_default_password,
    redirectTo:
      passwordStatus.mustChange || profile.is_default_password
        ? "/change-password"
        : "/dashboard",
  });
}
