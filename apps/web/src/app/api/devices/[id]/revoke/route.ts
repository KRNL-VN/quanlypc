import { NextResponse } from "next/server";
import {
  checkDeviceAccess,
  getClientIp,
  getCurrentUserContext,
  writeAuditLog,
} from "@/lib/auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getCurrentUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }

  const { id: deviceId } = await context.params;
  const canOperate = await checkDeviceAccess(
    ctx.profile.id,
    ctx.profile.role,
    deviceId,
    true
  );

  if (!canOperate) {
    return NextResponse.json(
      { error: "Bạn không có quyền thu hồi token thiết bị này." },
      { status: 403 }
    );
  }

  const admin = createServiceRoleSupabase();
  const nowIso = new Date().toISOString();

  await admin
    .from("device_credentials")
    .update({ revoked_at: nowIso })
    .eq("device_id", deviceId)
    .is("revoked_at", null);

  await admin
    .from("device_status")
    .update({ is_online: false, updated_at: nowIso })
    .eq("device_id", deviceId);

  await writeAuditLog({
    actorId: ctx.profile.id,
    actorUsername: ctx.profile.username,
    deviceId,
    action: "device_token_revoked",
    category: "security",
    status: "success",
    ipAddress: getClientIp(request),
  });

  return NextResponse.json({
    ok: true,
    message: "Đã thu hồi toàn bộ token của thiết bị. Windows Agent sẽ cần liên kết lại.",
  });
}
