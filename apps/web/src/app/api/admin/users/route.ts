import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, getCurrentUserContext, writeAuditLog } from "@/lib/auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";
import {
  isValidUsername,
  usernameToInternalEmail,
  validatePasswordStrength,
} from "@quanlypc/shared";

const createUserSchema = z.object({
  username: z.string().min(3).max(32),
  displayName: z.string().min(1).max(100),
  password: z.string().min(10).max(128),
  role: z.enum(["admin", "operator", "viewer"]),
});

export async function POST(request: Request) {
  const ctx = await getCurrentUserContext();
  if (!ctx || ctx.profile.role !== "admin") {
    return NextResponse.json(
      { error: "Chỉ quản trị viên mới có quyền tạo người dùng." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload không hợp lệ." }, { status: 400 });
  }

  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success || !isValidUsername(parsed.data.username)) {
    return NextResponse.json(
      { error: "Thông tin người dùng không hợp lệ." },
      { status: 400 }
    );
  }

  const strength = validatePasswordStrength(parsed.data.password);
  if (!strength.valid) {
    return NextResponse.json(
      { error: strength.errors.join(" ") },
      { status: 400 }
    );
  }

  const username = parsed.data.username.trim().toLowerCase();
  const email = usernameToInternalEmail(username);
  const admin = createServiceRoleSupabase();

  const { data: authUser, error: createErr } =
    await admin.auth.admin.createUser({
      email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: { username, role: parsed.data.role },
    });

  if (createErr || !authUser.user) {
    return NextResponse.json(
      { error: createErr?.message || "Không thể tạo tài khoản." },
      { status: 400 }
    );
  }

  await admin.from("profiles").insert({
    id: authUser.user.id,
    username,
    display_name: parsed.data.displayName.trim(),
    role: parsed.data.role,
    is_active: true,
    must_change_password: true,
    is_default_password: false,
  });

  await admin.from("user_settings").upsert({ user_id: authUser.user.id });

  await writeAuditLog({
    actorId: ctx.profile.id,
    actorUsername: ctx.profile.username,
    action: "admin_user_created",
    category: "admin",
    status: "success",
    ipAddress: getClientIp(request),
    details: { createdUsername: username, role: parsed.data.role },
  });

  return NextResponse.json({ ok: true, userId: authUser.user.id, username });
}
