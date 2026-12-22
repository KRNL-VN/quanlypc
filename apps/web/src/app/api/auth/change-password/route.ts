import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createServerSupabase,
  createServiceRoleSupabase,
} from "@/lib/supabase/server";
import { getClientIp, writeAuditLog } from "@/lib/auth";
import {
  usernameToInternalEmail,
  validatePasswordStrength,
} from "@quanlypc/shared";

const schema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(10).max(128),
});

export async function POST(request: Request) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu không hợp lệ." },
      { status: 400 }
    );
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới." },
      { status: 400 }
    );
  }

  const strength = validatePasswordStrength(parsed.data.newPassword);
  if (!strength.valid) {
    return NextResponse.json(
      { error: strength.errors.join(" ") },
      { status: 400 }
    );
  }

  if (parsed.data.newPassword === parsed.data.currentPassword) {
    return NextResponse.json(
      { error: "Mật khẩu mới không được trùng với mật khẩu hiện tại." },
      { status: 400 }
    );
  }

  const admin = createServiceRoleSupabase();
  const { data: profile } = await admin
    .from("profiles")
    .select("username")
    .eq("id", user.id)
    .single();

  if (!profile) {
    return NextResponse.json(
      { error: "Không tìm thấy hồ sơ người dùng." },
      { status: 404 }
    );
  }

  if (parsed.data.newPassword.toLowerCase().includes(profile.username.toLowerCase())) {
    return NextResponse.json(
      { error: "Mật khẩu mới không được chứa tên đăng nhập." },
      { status: 400 }
    );
  }

  // Re-verify current password
  const email = usernameToInternalEmail(profile.username);
  const { error: verifyError } = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.currentPassword,
  });

  if (verifyError) {
    return NextResponse.json(
      { error: "Mật khẩu hiện tại không chính xác." },
      { status: 400 }
    );
  }

  const { error: updateErr } = await supabase.auth.updateUser({
    password: parsed.data.newPassword,
  });

  if (updateErr) {
    return NextResponse.json(
      { error: `Không thể cập nhật mật khẩu: ${updateErr.message}` },
      { status: 500 }
    );
  }

  await admin
    .from("profiles")
    .update({
      must_change_password: false,
      is_default_password: false,
      password_changed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", user.id);

  await writeAuditLog({
    actorId: user.id,
    actorUsername: profile.username,
    action: "password_changed",
    category: "security",
    status: "success",
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json({ ok: true });
}
