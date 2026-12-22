import { NextResponse } from "next/server";
import crypto from "crypto";
import {
  checkDeviceAccess,
  getClientIp,
  getCurrentUserContext,
  writeAuditLog,
} from "@/lib/auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";
import { isDeviceOnline } from "@quanlypc/shared";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getCurrentUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }

  const { id: targetDeviceId } = await context.params;
  const canOperate = await checkDeviceAccess(
    ctx.profile.id,
    ctx.profile.role,
    targetDeviceId,
    true
  );
  if (!canOperate) {
    return NextResponse.json(
      { error: "Bạn không có quyền gửi Wake-on-LAN cho thiết bị này." },
      { status: 403 }
    );
  }

  const admin = createServiceRoleSupabase();
  const { data: target } = await admin
    .from("devices")
    .select("id, hostname, custom_name, mac_address, wol_relay_device_id")
    .eq("id", targetDeviceId)
    .maybeSingle();

  if (!target) {
    return NextResponse.json({ error: "Không tìm thấy thiết bị." }, { status: 404 });
  }

  if (!target.mac_address) {
    return NextResponse.json(
      {
        error:
          "Thiết bị chưa có thông tin địa chỉ MAC. Wake-on-LAN chưa khả dụng.",
      },
      { status: 400 }
    );
  }

  if (!target.wol_relay_device_id) {
    return NextResponse.json(
      {
        error:
          "Chưa cấu hình thiết bị Relay cùng mạng LAN. Vercel không thể gửi trực tiếp Magic Packet vào mạng LAN.",
      },
      { status: 400 }
    );
  }

  // Verify user can operate relay device & relay is online
  const canOperateRelay = await checkDeviceAccess(
    ctx.profile.id,
    ctx.profile.role,
    target.wol_relay_device_id,
    true
  );
  if (!canOperateRelay) {
    return NextResponse.json(
      { error: "Bạn không có quyền sử dụng thiết bị Relay đã cấu hình." },
      { status: 403 }
    );
  }

  const { data: relayStatus } = await admin
    .from("device_status")
    .select("last_seen_at")
    .eq("device_id", target.wol_relay_device_id)
    .maybeSingle();

  if (!isDeviceOnline(relayStatus?.last_seen_at)) {
    return NextResponse.json(
      {
        error:
          "Thiết bị Relay trong mạng LAN hiện đang ngoại tuyến. Wake-on-LAN chưa khả dụng.",
      },
      { status: 409 }
    );
  }

  const expiresAt = new Date(Date.now() + 120 * 1000).toISOString();
  const { data: cmd, error } = await admin
    .from("device_commands")
    .insert({
      device_id: target.wol_relay_device_id,
      requested_by: ctx.profile.id,
      command_type: "wol_relay",
      payload: {
        targetDeviceId: target.id,
        targetName: target.custom_name || target.hostname,
        macAddress: target.mac_address,
        port: 9,
      },
      idempotency_key: crypto.randomUUID(),
      status: "pending",
      expires_at: expiresAt,
    })
    .select("id")
    .single();

  if (error || !cmd) {
    return NextResponse.json(
      { error: "Không thể gửi yêu cầu Wake-on-LAN tới thiết bị Relay." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    actorId: ctx.profile.id,
    actorUsername: ctx.profile.username,
    deviceId: target.id,
    action: "wol_relay_dispatched",
    category: "command",
    status: "success",
    ipAddress: getClientIp(request),
    details: {
      relayDeviceId: target.wol_relay_device_id,
      macAddress: target.mac_address,
      commandId: cmd.id,
    },
  });

  return NextResponse.json({
    ok: true,
    commandId: cmd.id,
    message: "Đã gửi yêu cầu phát Magic Packet qua thiết bị Relay trong mạng LAN.",
  });
}
