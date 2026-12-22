import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateAgentRequest } from "@/lib/agent-auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";

const resultSchema = z.object({
  success: z.boolean(),
  exitCode: z.number().int().nullable().optional(),
  message: z.string().max(4000).optional(),
  output: z.any().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authDevice = await authenticateAgentRequest(request);
  if (!authDevice) {
    return NextResponse.json({ error: "Không được phép." }, { status: 401 });
  }

  const { id: commandId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload không hợp lệ." }, { status: 400 });
  }

  const parsed = resultSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Dữ liệu kết quả sai định dạng." }, { status: 400 });
  }

  const admin = createServiceRoleSupabase();
  const { data: cmd } = await admin
    .from("device_commands")
    .select("id, device_id, command_type, status")
    .eq("id", commandId)
    .eq("device_id", authDevice.deviceId)
    .maybeSingle();

  if (!cmd) {
    return NextResponse.json(
      { error: "Không tìm thấy lệnh thuộc thiết bị này." },
      { status: 404 }
    );
  }

  // Prevent duplicate execution result overwrite
  if (cmd.status === "completed" || cmd.status === "failed") {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  const nowIso = new Date().toISOString();

  await admin.from("command_results").upsert({
    command_id: cmd.id,
    device_id: authDevice.deviceId,
    success: parsed.data.success,
    exit_code: parsed.data.exitCode ?? (parsed.data.success ? 0 : 1),
    message: parsed.data.message ?? null,
    output: parsed.data.output ?? null,
    executed_at: nowIso,
  });

  await admin
    .from("device_commands")
    .update({
      status: parsed.data.success ? "completed" : "failed",
      completed_at: nowIso,
    })
    .eq("id", cmd.id);

  // Special handling for on-demand Process List & Event Logs
  if (
    parsed.data.success &&
    cmd.command_type === "list_processes" &&
    Array.isArray(parsed.data.output?.processes)
  ) {
    await admin
      .from("device_status")
      .update({
        latest_processes: parsed.data.output.processes.slice(0, 250),
        latest_processes_at: nowIso,
      })
      .eq("device_id", authDevice.deviceId);
  }

  if (
    parsed.data.success &&
    cmd.command_type === "fetch_event_logs" &&
    Array.isArray(parsed.data.output?.logs)
  ) {
    const validLogNames = new Set([
      "System",
      "Application",
      "Windows Update",
      "QuanLyPC Agent",
    ]);
    const validLevels = new Set(["Critical", "Error", "Warning", "Information"]);

    const sanitizedLogs = parsed.data.output.logs
      .slice(0, 150)
      .filter(
        (l: Record<string, unknown>) =>
          validLogNames.has(String(l.logName)) &&
          validLevels.has(String(l.level))
      )
      .map((l: Record<string, unknown>) => ({
        device_id: authDevice.deviceId,
        log_name: String(l.logName),
        level: String(l.level),
        event_id: Number(l.eventId) || 0,
        source: String(l.source || "Unknown").slice(0, 128),
        message: String(l.message || "").slice(0, 1500),
        occurred_at: String(l.occurredAt || nowIso),
        fetched_at: nowIso,
      }));

    if (sanitizedLogs.length > 0) {
      await admin.from("system_logs").insert(sanitizedLogs);
    }
  }

  return NextResponse.json({ ok: true });
}
