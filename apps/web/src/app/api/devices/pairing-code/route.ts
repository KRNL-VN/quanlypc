import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, getCurrentUserContext, writeAuditLog } from "@/lib/auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";
import {
  generatePairingCode,
  normalizePairingCode,
  sha256Hex,
} from "@/lib/crypto";
import {
  PAIRING_CODE_TTL_MINUTES,
  PAIRING_MAX_ATTEMPTS,
} from "@quanlypc/shared";

const schema = z.object({
  groupName: z.string().min(1).max(64).optional(),
});

export async function POST(request: Request) {
  const ctx = await getCurrentUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }
  if (ctx.profile.role === "viewer") {
    return NextResponse.json(
      { error: "Tài khoản Viewer không có quyền thêm thiết bị." },
      { status: 403 }
    );
  }

  let groupName = "Mặc định";
  try {
    const body = await request.json();
    const parsed = schema.safeParse(body);
    if (parsed.success && parsed.data.groupName) {
      groupName = parsed.data.groupName.trim();
    }
  } catch {
    // default group
  }

  const plainCode = generatePairingCode();
  const normalized = normalizePairingCode(plainCode);
  const codeHash = sha256Hex(normalized);
  const expiresAt = new Date(
    Date.now() + PAIRING_CODE_TTL_MINUTES * 60 * 1000
  ).toISOString();

  const admin = createServiceRoleSupabase();
  const { data, error } = await admin
    .from("pairing_codes")
    .insert({
      created_by: ctx.profile.id,
      code_hash: codeHash,
      code_hint: `${plainCode.slice(0, 4)}-****`,
      target_group: groupName,
      max_attempts: PAIRING_MAX_ATTEMPTS,
      expires_at: expiresAt,
    })
    .select("id, expires_at")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: "Không thể tạo mã liên kết." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    actorId: ctx.profile.id,
    actorUsername: ctx.profile.username,
    action: "pairing_code_created",
    category: "device",
    status: "success",
    ipAddress: getClientIp(request),
    details: { pairingId: data.id, groupName, expiresAt },
  });

  return NextResponse.json({
    ok: true,
    id: data.id,
    code: plainCode,
    expiresAt: data.expires_at,
    ttlMinutes: PAIRING_CODE_TTL_MINUTES,
  });
}
