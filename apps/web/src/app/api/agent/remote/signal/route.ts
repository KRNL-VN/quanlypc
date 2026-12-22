import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateAgentRequest } from "@/lib/agent-auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";

const signalSchema = z.object({
  sessionId: z.string().uuid(),
  status: z.enum(["signaling", "connected", "ended_by_pc", "failed"]).optional(),
  answerSdp: z.string().max(50000).optional(),
  iceCandidate: z.any().optional(),
  latencyMs: z.number().int().nonnegative().optional(),
});

export async function POST(request: Request) {
  const authDevice = await authenticateAgentRequest(request);
  if (!authDevice) {
    return NextResponse.json({ error: "Không được phép." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload không hợp lệ." }, { status: 400 });
  }

  const parsed = signalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Dữ liệu signaling không hợp lệ." }, { status: 400 });
  }

  const admin = createServiceRoleSupabase();
  const { data: session } = await admin
    .from("remote_sessions")
    .select("*")
    .eq("id", parsed.data.sessionId)
    .eq("device_id", authDevice.deviceId)
    .maybeSingle();

  if (!session) {
    return NextResponse.json({ error: "Phiên điều khiển không tồn tại." }, { status: 404 });
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.status) {
    updates.status = parsed.data.status;
    if (parsed.data.status === "connected" && !session.started_at) {
      updates.started_at = new Date().toISOString();
    }
    if (parsed.data.status === "ended_by_pc" || parsed.data.status === "failed") {
      updates.ended_at = new Date().toISOString();
    }
  }
  if (parsed.data.answerSdp) {
    updates.answer_sdp = parsed.data.answerSdp;
  }
  if (parsed.data.latencyMs !== undefined) {
    updates.latency_ms = parsed.data.latencyMs;
  }
  if (parsed.data.iceCandidate) {
    const existing = Array.isArray(session.callee_ice_candidates)
      ? session.callee_ice_candidates
      : [];
    updates.callee_ice_candidates = [...existing.slice(-40), parsed.data.iceCandidate];
  }

  await admin.from("remote_sessions").update(updates).eq("id", session.id);

  return NextResponse.json({ ok: true });
}
