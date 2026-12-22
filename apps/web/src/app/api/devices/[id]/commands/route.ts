import { NextResponse } from "next/server";
import crypto from "crypto";
import { z } from "zod";
import {
  checkDeviceAccess,
  getClientIp,
  getCurrentUserContext,
  writeAuditLog,
} from "@/lib/auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";
import {
  ALLOWED_COMMANDS,
  PROTECTED_PROCESS_NAMES,
  type CommandType,
} from "@quanlypc/protocol";

const commandSchema = z.object({
  commandType: z.enum(ALLOWED_COMMANDS as unknown as [CommandType, ...CommandType[]]),
  payload: z.record(z.any()).optional(),
  idempotencyKey: z.string().min(8).max(128).optional(),
  ttlSeconds: z.number().int().min(30).max(900).optional(),
});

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
    await writeAuditLog({
      actorId: ctx.profile.id,
      actorUsername: ctx.profile.username,
      deviceId,
      action: "command_denied",
      category: "security",
      status: "blocked",
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(
      { error: "Bạn không có quyền điều khiển thiết bị này." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload không hợp lệ." }, { status: 400 });
  }

  const parsed = commandSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Lệnh không hợp lệ hoặc không nằm trong danh sách cho phép." },
      { status: 400 }
    );
  }

  const { commandType } = parsed.data;
  const payload = parsed.data.payload ?? {};

  // Extra safeguard for kill_process: block critical Windows processes & Agent itself
  if (commandType === "kill_process") {
    const pid = Number(payload.pid);
    const processName = String(payload.processName || "")
      .trim()
      .toLowerCase()
      .replace(/\.exe$/i, "");

    if (!Number.isInteger(pid) || pid <= 4) {
      return NextResponse.json(
        { error: "Không thể kết thúc tiến trình hệ thống (PID <= 4)." },
        { status: 400 }
      );
    }

    if (
      PROTECTED_PROCESS_NAMES.some(
        (protectedName) => processName === protectedName
      )
    ) {
      return NextResponse.json(
        {
          error: `Tiến trình '${payload.processName}' được bảo vệ và không thể kết thúc từ xa.`,
        },
        { status: 403 }
      );
    }
  }

  const idempotencyKey =
    parsed.data.idempotencyKey || crypto.randomUUID();
  const ttlSec = parsed.data.ttlSeconds ?? 180;
  const expiresAt = new Date(Date.now() + ttlSec * 1000).toISOString();

  const admin = createServiceRoleSupabase();

  // Check duplicate idempotency_key
  const { data: existing } = await admin
    .from("device_commands")
    .select("id, status")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({
      ok: true,
      commandId: existing.id,
      status: existing.status,
      deduplicated: true,
    });
  }

  const { data: created, error } = await admin
    .from("device_commands")
    .insert({
      device_id: deviceId,
      requested_by: ctx.profile.id,
      command_type: commandType,
      payload,
      idempotency_key: idempotencyKey,
      status: "pending",
      expires_at: expiresAt,
    })
    .select("id, status, expires_at")
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: "Không thể đưa lệnh vào hàng đợi." },
      { status: 500 }
    );
  }

  // Temporarily wake high-freq polling for faster command turnaround
  await admin
    .from("device_status")
    .update({
      high_freq_until: new Date(Date.now() + 90 * 1000).toISOString(),
    })
    .eq("device_id", deviceId);

  await writeAuditLog({
    actorId: ctx.profile.id,
    actorUsername: ctx.profile.username,
    deviceId,
    action: `command_${commandType}`,
    category: "command",
    status: "success",
    ipAddress: getClientIp(request),
    details: { commandId: created.id, payload, expiresAt },
  });

  return NextResponse.json({
    ok: true,
    commandId: created.id,
    status: created.status,
    expiresAt: created.expires_at,
  });
}
