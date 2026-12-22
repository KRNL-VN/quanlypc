import { NextResponse } from "next/server";
import { z } from "zod";
import { authenticateAgentRequest } from "@/lib/agent-auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";
import {
  DEFAULT_HEARTBEAT_INTERVAL_SEC,
  HIGH_FREQ_HEARTBEAT_INTERVAL_SEC,
} from "@quanlypc/shared";

const metricSampleSchema = z.object({
  recordedAt: z.string().optional(),
  cpuPercent: z.number().nullable().optional(),
  cpuTempC: z.number().nullable().optional(),
  cpuClockMhz: z.number().nullable().optional(),
  gpuPercent: z.number().nullable().optional(),
  gpuTempC: z.number().nullable().optional(),
  gpuVramUsedMb: z.number().nullable().optional(),
  gpuVramTotalMb: z.number().nullable().optional(),
  gpuClockMhz: z.number().nullable().optional(),
  ramUsedMb: z.number().nullable().optional(),
  ramAvailableMb: z.number().nullable().optional(),
  ramTotalMb: z.number().nullable().optional(),
  ramPercent: z.number().nullable().optional(),
  diskUsedGb: z.number().nullable().optional(),
  diskFreeGb: z.number().nullable().optional(),
  diskReadMbps: z.number().nullable().optional(),
  diskWriteMbps: z.number().nullable().optional(),
  netUploadKbps: z.number().nullable().optional(),
  netDownloadKbps: z.number().nullable().optional(),
  netTotalSentMb: z.number().nullable().optional(),
  netTotalRecvMb: z.number().nullable().optional(),
  batteryPercent: z.number().nullable().optional(),
  batteryCharging: z.boolean().nullable().optional(),
  batteryDesignMwh: z.number().nullable().optional(),
  batteryFullChargeMwh: z.number().nullable().optional(),
  batteryWearPercent: z.number().nullable().optional(),
});

const heartbeatSchema = z.object({
  agentVersion: z.string().max(32),
  uptimeSeconds: z.number().nonnegative().optional(),
  localIp: z.string().max(64).nullable().optional(),
  hardware: z.record(z.any()).optional(),
  metrics: z.array(metricSampleSchema).max(30).optional(),
});

export async function POST(request: Request) {
  const authDevice = await authenticateAgentRequest(request);
  if (!authDevice) {
    return NextResponse.json(
      { error: "Token thiết bị không hợp lệ hoặc đã bị thu hồi." },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload không hợp lệ." }, { status: 400 });
  }

  const parsed = heartbeatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Dữ liệu heartbeat sai định dạng." },
      { status: 400 }
    );
  }

  const admin = createServiceRoleSupabase();
  const nowIso = new Date().toISOString();
  const deviceId = authDevice.deviceId;
  const metrics = parsed.data.metrics ?? [];
  const latest = metrics.length > 0 ? metrics[metrics.length - 1] : null;

  // Update device metadata if hardware payload included or agent version changed
  const deviceUpdates: Record<string, unknown> = {
    agent_version: parsed.data.agentVersion,
    updated_at: nowIso,
  };
  if (parsed.data.localIp) {
    deviceUpdates.local_ip = parsed.data.localIp;
  }
  if (parsed.data.hardware) {
    const hw = parsed.data.hardware;
    if (hw.osName) deviceUpdates.os_name = hw.osName;
    if (hw.osVersion) deviceUpdates.os_version = hw.osVersion;
    if (hw.cpuName) deviceUpdates.cpu_name = hw.cpuName;
    if (typeof hw.cpuCores === "number") deviceUpdates.cpu_cores = hw.cpuCores;
    if (typeof hw.cpuThreads === "number") deviceUpdates.cpu_threads = hw.cpuThreads;
    if (hw.gpuName !== undefined) deviceUpdates.gpu_name = hw.gpuName;
    if (hw.gpuVramTotalMb !== undefined) deviceUpdates.gpu_vram_total_mb = hw.gpuVramTotalMb;
    if (typeof hw.ramTotalMb === "number") deviceUpdates.ram_total_mb = hw.ramTotalMb;
    if (hw.motherboard !== undefined) deviceUpdates.motherboard = hw.motherboard;
    if (hw.biosVersion !== undefined) deviceUpdates.bios_version = hw.biosVersion;
    if (Array.isArray(hw.disks)) deviceUpdates.disks = hw.disks;
    if (Array.isArray(hw.networkAdapters)) deviceUpdates.network_adapters = hw.networkAdapters;
    if (hw.macAddress) deviceUpdates.mac_address = hw.macAddress;
    if (hw.bootTimeIso) deviceUpdates.boot_time = hw.bootTimeIso;
    if (typeof hw.hasBattery === "boolean") deviceUpdates.has_battery = hw.hasBattery;
  }

  await admin.from("devices").update(deviceUpdates).eq("id", deviceId);

  // Upsert live device_status
  const statusPayload: Record<string, unknown> = {
    device_id: deviceId,
    is_online: true,
    last_seen_at: nowIso,
    updated_at: nowIso,
  };

  if (parsed.data.uptimeSeconds !== undefined) {
    statusPayload.uptime_seconds = Math.floor(parsed.data.uptimeSeconds);
  }

  if (latest) {
    Object.assign(statusPayload, {
      cpu_percent: latest.cpuPercent ?? null,
      cpu_temp_c: latest.cpuTempC ?? null,
      cpu_clock_mhz: latest.cpuClockMhz ?? null,
      gpu_percent: latest.gpuPercent ?? null,
      gpu_temp_c: latest.gpuTempC ?? null,
      gpu_vram_used_mb: latest.gpuVramUsedMb ?? null,
      gpu_clock_mhz: latest.gpuClockMhz ?? null,
      ram_used_mb: latest.ramUsedMb ?? null,
      ram_available_mb: latest.ramAvailableMb ?? null,
      ram_percent: latest.ramPercent ?? null,
      disk_used_gb: latest.diskUsedGb ?? null,
      disk_free_gb: latest.diskFreeGb ?? null,
      disk_read_mbps: latest.diskReadMbps ?? null,
      disk_write_mbps: latest.diskWriteMbps ?? null,
      net_upload_kbps: latest.netUploadKbps ?? null,
      net_download_kbps: latest.netDownloadKbps ?? null,
      net_total_sent_mb: latest.netTotalSentMb ?? null,
      net_total_recv_mb: latest.netTotalRecvMb ?? null,
      battery_percent: latest.batteryPercent ?? null,
      battery_charging: latest.batteryCharging ?? null,
      battery_design_mwh: latest.batteryDesignMwh ?? null,
      battery_full_charge_mwh: latest.batteryFullChargeMwh ?? null,
      battery_wear_percent: latest.batteryWearPercent ?? null,
    });
  }

  const { data: currentStatus } = await admin
    .from("device_status")
    .upsert(statusPayload)
    .select("high_freq_until")
    .single();

  // Batch insert time-series metrics
  if (metrics.length > 0) {
    const rows = metrics.map((m) => ({
      device_id: deviceId,
      recorded_at: m.recordedAt || nowIso,
      cpu_percent: m.cpuPercent ?? null,
      cpu_temp_c: m.cpuTempC ?? null,
      cpu_clock_mhz: m.cpuClockMhz ?? null,
      gpu_percent: m.gpuPercent ?? null,
      gpu_temp_c: m.gpuTempC ?? null,
      gpu_vram_used_mb: m.gpuVramUsedMb ?? null,
      ram_used_mb: m.ramUsedMb ?? null,
      ram_percent: m.ramPercent ?? null,
      disk_read_mbps: m.diskReadMbps ?? null,
      disk_write_mbps: m.diskWriteMbps ?? null,
      net_upload_kbps: m.netUploadKbps ?? null,
      net_download_kbps: m.netDownloadKbps ?? null,
      battery_percent: m.batteryPercent ?? null,
    }));
    await admin.from("device_metrics").insert(rows);

    // Evaluate alert rules against latest sample
    if (latest) {
      await evaluateAlerts(admin, deviceId, authDevice.hostname, latest);
    }
  }

  // Expire stale pending commands for this device
  await admin
    .from("device_commands")
    .update({ status: "expired" })
    .eq("device_id", deviceId)
    .in("status", ["pending", "dispatched"])
    .lt("expires_at", nowIso);

  // Fetch non-expired pending commands
  const { data: pendingCommands } = await admin
    .from("device_commands")
    .select("id, command_type, payload, idempotency_key, expires_at")
    .eq("device_id", deviceId)
    .eq("status", "pending")
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: true })
    .limit(10);

  if (pendingCommands && pendingCommands.length > 0) {
    const ids = pendingCommands.map((c) => c.id);
    await admin
      .from("device_commands")
      .update({ status: "dispatched", dispatched_at: nowIso })
      .in("id", ids);
  }

  // Check active remote session signaling
  const { data: activeRemote } = await admin
    .from("remote_sessions")
    .select("id, view_only, monitor_index, quality, offer_sdp, caller_ice_candidates, status")
    .eq("device_id", deviceId)
    .in("status", ["requested", "signaling", "connected"])
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const highFreqActive = Boolean(
    activeRemote ||
      (currentStatus?.high_freq_until &&
        new Date(currentStatus.high_freq_until).getTime() > Date.now())
  );

  return NextResponse.json({
    ok: true,
    serverTime: nowIso,
    pollIntervalSec: highFreqActive
      ? HIGH_FREQ_HEARTBEAT_INTERVAL_SEC
      : DEFAULT_HEARTBEAT_INTERVAL_SEC,
    highFrequencyMode: highFreqActive,
    pendingCommands: (pendingCommands ?? []).map((c) => ({
      id: c.id,
      commandType: c.command_type,
      payload: c.payload ?? {},
      idempotencyKey: c.idempotency_key,
      expiresAt: c.expires_at,
    })),
    activeRemoteSession: activeRemote
      ? {
          id: activeRemote.id,
          viewOnly: activeRemote.view_only,
          monitorIndex: activeRemote.monitor_index,
          quality: activeRemote.quality,
          offerSdp: activeRemote.offer_sdp,
          callerIceCandidates: activeRemote.caller_ice_candidates ?? [],
          status: activeRemote.status,
        }
      : null,
  });
}

async function evaluateAlerts(
  admin: ReturnType<typeof createServiceRoleSupabase>,
  deviceId: string,
  hostname: string,
  latest: z.infer<typeof metricSampleSchema>
) {
  const { data: rule } = await admin
    .from("alert_rules")
    .select("*")
    .eq("device_id", deviceId)
    .maybeSingle();

  if (!rule) return;

  const candidates: Array<{
    rule_type: string;
    severity: "warning" | "critical";
    title: string;
    message: string;
    metric_value: number;
    threshold_value: number;
  }> = [];

  if (
    latest.cpuPercent !== null &&
    latest.cpuPercent !== undefined &&
    latest.cpuPercent >= rule.cpu_threshold_percent
  ) {
    candidates.push({
      rule_type: "cpu_high",
      severity: latest.cpuPercent >= 95 ? "critical" : "warning",
      title: `CPU cao trên ${hostname}`,
      message: `CPU đạt ${latest.cpuPercent.toFixed(1)}% (ngưỡng ${rule.cpu_threshold_percent}%).`,
      metric_value: latest.cpuPercent,
      threshold_value: rule.cpu_threshold_percent,
    });
  }

  if (
    latest.gpuTempC !== null &&
    latest.gpuTempC !== undefined &&
    latest.gpuTempC >= rule.gpu_temp_threshold_c
  ) {
    candidates.push({
      rule_type: "gpu_temp",
      severity: "critical",
      title: `GPU quá nóng trên ${hostname}`,
      message: `Nhiệt độ GPU đạt ${latest.gpuTempC.toFixed(1)}°C (ngưỡng ${rule.gpu_temp_threshold_c}°C).`,
      metric_value: latest.gpuTempC,
      threshold_value: rule.gpu_temp_threshold_c,
    });
  }

  if (
    latest.cpuTempC !== null &&
    latest.cpuTempC !== undefined &&
    latest.cpuTempC >= rule.cpu_temp_threshold_c
  ) {
    candidates.push({
      rule_type: "cpu_temp",
      severity: "critical",
      title: `CPU quá nóng trên ${hostname}`,
      message: `Nhiệt độ CPU đạt ${latest.cpuTempC.toFixed(1)}°C (ngưỡng ${rule.cpu_temp_threshold_c}°C).`,
      metric_value: latest.cpuTempC,
      threshold_value: rule.cpu_temp_threshold_c,
    });
  }

  if (
    latest.ramPercent !== null &&
    latest.ramPercent !== undefined &&
    latest.ramPercent >= rule.ram_threshold_percent
  ) {
    candidates.push({
      rule_type: "ram_high",
      severity: latest.ramPercent >= 95 ? "critical" : "warning",
      title: `RAM gần đầy trên ${hostname}`,
      message: `RAM đang sử dụng ${latest.ramPercent.toFixed(1)}% (ngưỡng ${rule.ram_threshold_percent}%).`,
      metric_value: latest.ramPercent,
      threshold_value: rule.ram_threshold_percent,
    });
  }

  if (
    latest.diskUsedGb !== null &&
    latest.diskUsedGb !== undefined &&
    latest.diskFreeGb !== null &&
    latest.diskFreeGb !== undefined &&
    latest.diskUsedGb + latest.diskFreeGb > 0
  ) {
    const diskPercent =
      (latest.diskUsedGb / (latest.diskUsedGb + latest.diskFreeGb)) * 100;
    if (diskPercent >= rule.disk_threshold_percent) {
      candidates.push({
        rule_type: "disk_high",
        severity: diskPercent >= 95 ? "critical" : "warning",
        title: `Ổ cứng gần đầy trên ${hostname}`,
        message: `Ổ cứng đã dùng ${diskPercent.toFixed(1)}% (ngưỡng ${rule.disk_threshold_percent}%).`,
        metric_value: diskPercent,
        threshold_value: rule.disk_threshold_percent,
      });
    }
  }

  // Deduplicate: skip inserting if an unacknowledged alert of same rule_type exists in last 15 min
  const dedupWindow = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  for (const alert of candidates) {
    const { count } = await admin
      .from("alerts")
      .select("*", { count: "exact", head: true })
      .eq("device_id", deviceId)
      .eq("rule_type", alert.rule_type)
      .eq("is_acknowledged", false)
      .gte("created_at", dedupWindow);

    if ((count ?? 0) === 0) {
      await admin.from("alerts").insert({
        device_id: deviceId,
        ...alert,
      });
    }
  }
}
