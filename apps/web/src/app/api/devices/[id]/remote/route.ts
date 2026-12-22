import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkDeviceAccess,
  getClientIp,
  getCurrentUserContext,
  writeAuditLog,
} from "@/lib/auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";
import { generateSessionToken } from "@/lib/crypto";

const remoteActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    viewOnly: z.boolean().default(true),
    monitorIndex: z.number().int().min(0).max(8).default(0),
    quality: z.enum(["low", "medium", "high"]).default("medium"),
    offerSdp: z.string().max(50000).optional(),
  }),
  z.object({
    action: z.literal("signal"),
    sessionId: z.string().uuid(),
    offerSdp: z.string().max(50000).optional(),
    iceCandidate: z.any().optional(),
    viewOnly: z.boolean().optional(),
    monitorIndex: z.number().int().min(0).max(8).optional(),
    quality: z.enum(["low", "medium", "high"]).optional(),
  }),
  z.object({
    action: z.literal("end"),
    sessionId: z.string().uuid(),
  }),
]);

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
      { error: "Bạn không có quyền điều khiển màn hình thiết bị này." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload không hợp lệ." }, { status: 400 });
  }

  const parsed = remoteActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Tham số phiên điều khiển không hợp lệ." }, { status: 400 });
  }

  const admin = createServiceRoleSupabase();

  if (parsed.data.action === "start") {
    const { plainToken, tokenHash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const { data: session, error } = await admin
      .from("remote_sessions")
      .insert({
        device_id: deviceId,
        initiated_by: ctx.profile.id,
        session_token_hash: tokenHash,
        status: parsed.data.offerSdp ? "signaling" : "requested",
        view_only: parsed.data.viewOnly,
        monitor_index: parsed.data.monitorIndex,
        quality: parsed.data.quality,
        offer_sdp: parsed.data.offerSdp ?? null,
        expires_at: expiresAt,
      })
      .select("id, status, expires_at")
      .single();

    if (error || !session) {
      return NextResponse.json(
        { error: "Không thể khởi tạo phiên điều khiển từ xa." },
        { status: 500 }
      );
    }

    await admin
      .from("device_status")
      .update({
        high_freq_until: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      })
      .eq("device_id", deviceId);

    await writeAuditLog({
      actorId: ctx.profile.id,
      actorUsername: ctx.profile.username,
      deviceId,
      action: "remote_session_started",
      category: "remote",
      status: "success",
      ipAddress: getClientIp(request),
      details: {
        sessionId: session.id,
        viewOnly: parsed.data.viewOnly,
        quality: parsed.data.quality,
      },
    });

    return NextResponse.json({
      ok: true,
      sessionId: session.id,
      sessionToken: plainToken,
      expiresAt: session.expires_at,
    });
  }

  if (parsed.data.action === "signal") {
    const { data: session } = await admin
      .from("remote_sessions")
      .select("id, caller_ice_candidates")
      .eq("id", parsed.data.sessionId)
      .eq("device_id", deviceId)
      .maybeSingle();

    if (!session) {
      return NextResponse.json({ error: "Không tìm thấy phiên." }, { status: 404 });
    }

    const updates: Record<string, unknown> = {};
    if (parsed.data.offerSdp) {
      updates.offer_sdp = parsed.data.offerSdp;
      updates.status = "signaling";
    }
    if (parsed.data.viewOnly !== undefined) updates.view_only = parsed.data.viewOnly;
    if (parsed.data.monitorIndex !== undefined) updates.monitor_index = parsed.data.monitorIndex;
    if (parsed.data.quality !== undefined) updates.quality = parsed.data.quality;
    if (parsed.data.iceCandidate) {
      const existing = Array.isArray(session.caller_ice_candidates)
        ? session.caller_ice_candidates
        : [];
      updates.caller_ice_candidates = [
        ...existing.slice(-40),
        parsed.data.iceCandidate,
      ];
    }

    await admin.from("remote_sessions").update(updates).eq("id", session.id);
    return NextResponse.json({ ok: true });
  }

  // End session
  await admin
    .from("remote_sessions")
    .update({
      status: "ended_by_user",
      ended_at: new Date().toISOString(),
    })
    .eq("id", parsed.data.sessionId)
    .eq("device_id", deviceId);

  await writeAuditLog({
    actorId: ctx.profile.id,
    actorUsername: ctx.profile.username,
    deviceId,
    action: "remote_session_ended",
    category: "remote",
    status: "success",
    ipAddress: getClientIp(request),
    details: { sessionId: parsed.data.sessionId },
  });

  return NextResponse.json({ ok: true });
}
