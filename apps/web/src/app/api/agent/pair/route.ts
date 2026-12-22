import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceRoleSupabase } from "@/lib/supabase/server";
import {
  generateDeviceToken,
  normalizePairingCode,
  sha256Hex,
} from "@/lib/crypto";
import { getClientIp, writeAuditLog } from "@/lib/auth";

const pairSchema = z.object({
  code: z.string().min(4).max(20),
  agentVersion: z.string().min(1).max(32),
  hardware: z.object({
    hostname: z.string().min(1).max(128),
    osName: z.string().max(128).optional(),
    osVersion: z.string().max(128).optional(),
    osBuild: z.string().max(64).optional(),
    cpuName: z.string().max(256).optional(),
    cpuCores: z.number().int().nonnegative().optional(),
    cpuThreads: z.number().int().nonnegative().optional(),
    gpuName: z.string().max(256).nullable().optional(),
    gpuVramTotalMb: z.number().int().nonnegative().nullable().optional(),
    ramTotalMb: z.number().int().nonnegative().optional(),
    motherboard: z.string().max(256).nullable().optional(),
    biosVersion: z.string().max(256).nullable().optional(),
    disks: z.array(z.any()).optional(),
    networkAdapters: z.array(z.any()).optional(),
    macAddress: z.string().max(64).nullable().optional(),
    localIp: z.string().max(64).nullable().optional(),
    bootTimeIso: z.string().nullable().optional(),
    hasBattery: z.boolean().optional(),
  }),
});

export async function POST(request: Request) {
  const ip = getClientIp(request);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload không hợp lệ." }, { status: 400 });
  }

  const parsed = pairSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Thiếu thông tin liên kết thiết bị." },
      { status: 400 }
    );
  }

  const normalized = normalizePairingCode(parsed.data.code);
  const codeHash = sha256Hex(normalized);
  const admin = createServiceRoleSupabase();

  const { data: pairing } = await admin
    .from("pairing_codes")
    .select("*")
    .eq("code_hash", codeHash)
    .maybeSingle();

  if (!pairing) {
    await writeAuditLog({
      action: "device_pair_invalid_code",
      category: "security",
      status: "failure",
      ipAddress: ip,
      details: { hostname: parsed.data.hardware.hostname },
    });
    return NextResponse.json(
      { error: "Mã liên kết không tồn tại hoặc không chính xác." },
      { status: 401 }
    );
  }

  if (pairing.used_at) {
    return NextResponse.json(
      { error: "Mã liên kết này đã được sử dụng." },
      { status: 409 }
    );
  }

  if (new Date(pairing.expires_at).getTime() < Date.now()) {
    return NextResponse.json(
      { error: "Mã liên kết đã hết hạn (hiệu lực 5 phút)." },
      { status: 410 }
    );
  }

  if (pairing.attempts >= pairing.max_attempts) {
    return NextResponse.json(
      { error: "Mã liên kết đã vượt quá số lần thử cho phép." },
      { status: 429 }
    );
  }

  // Increment attempts immediately
  await admin
    .from("pairing_codes")
    .update({ attempts: pairing.attempts + 1 })
    .eq("id", pairing.id);

  const hw = parsed.data.hardware;
  const primaryAdapter = Array.isArray(hw.networkAdapters)
    ? hw.networkAdapters[0]
    : null;

  // Create device record
  const { data: device, error: deviceErr } = await admin
    .from("devices")
    .insert({
      owner_id: pairing.created_by,
      hostname: hw.hostname,
      custom_name: hw.hostname,
      group_name: pairing.target_group || "Mặc định",
      os_name: hw.osName ?? null,
      os_version: hw.osVersion ?? null,
      os_build: hw.osBuild ?? null,
      cpu_name: hw.cpuName ?? null,
      cpu_cores: hw.cpuCores ?? null,
      cpu_threads: hw.cpuThreads ?? null,
      gpu_name: hw.gpuName ?? null,
      gpu_vram_total_mb: hw.gpuVramTotalMb ?? null,
      ram_total_mb: hw.ramTotalMb ?? null,
      motherboard: hw.motherboard ?? null,
      bios_version: hw.biosVersion ?? null,
      disks: hw.disks ?? [],
      network_adapters: hw.networkAdapters ?? [],
      mac_address: hw.macAddress ?? primaryAdapter?.macAddress ?? null,
      network_adapter_primary: primaryAdapter?.name ?? null,
      local_ip: hw.localIp ?? primaryAdapter?.ipv4 ?? null,
      wol_supported: primaryAdapter?.wolSupported ?? null,
      has_battery: Boolean(hw.hasBattery),
      agent_version: parsed.data.agentVersion,
      boot_time: hw.bootTimeIso ?? null,
    })
    .select("id, hostname, custom_name")
    .single();

  if (deviceErr || !device) {
    return NextResponse.json(
      { error: "Không thể đăng ký thiết bị mới." },
      { status: 500 }
    );
  }

  // Generate per-device token (store hash only!)
  const { plainToken, tokenHash, tokenPrefix } = generateDeviceToken();

  await admin.from("device_credentials").insert({
    device_id: device.id,
    token_hash: tokenHash,
    token_prefix: tokenPrefix,
    created_by: pairing.created_by,
  });

  await admin.from("device_status").upsert({
    device_id: device.id,
    is_online: true,
    last_seen_at: new Date().toISOString(),
  });

  await admin.from("alert_rules").upsert({
    device_id: device.id,
    updated_by: pairing.created_by,
  });

  // Mark pairing code as consumed
  await admin
    .from("pairing_codes")
    .update({
      used_at: new Date().toISOString(),
      used_by_device_id: device.id,
    })
    .eq("id", pairing.id);

  // Lookup owner username for display in Agent UI
  const { data: ownerProfile } = await admin
    .from("profiles")
    .select("username")
    .eq("id", pairing.created_by)
    .maybeSingle();

  await writeAuditLog({
    actorId: pairing.created_by,
    actorUsername: ownerProfile?.username ?? null,
    deviceId: device.id,
    action: "device_paired",
    category: "device",
    status: "success",
    ipAddress: ip,
    details: { hostname: hw.hostname, agentVersion: parsed.data.agentVersion },
  });

  return NextResponse.json({
    ok: true,
    deviceId: device.id,
    deviceToken: plainToken,
    linkedAccount: ownerProfile?.username ?? "admin",
    deviceName: device.custom_name || device.hostname,
  });
}
