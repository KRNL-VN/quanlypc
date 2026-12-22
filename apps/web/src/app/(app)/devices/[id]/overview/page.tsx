import { notFound } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/primitives";
import { DevicePowerControls } from "@/components/devices/device-power-controls";
import { formatDateTimeVi, formatRelativeVi } from "@/lib/utils";
import { formatBytes, formatUptime, isDeviceOnline } from "@quanlypc/shared";

export const dynamic = "force-dynamic";

export default async function DeviceOverviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await requireAuthenticatedUser();
  const supabase = await createServerSupabase();

  const [{ data: device }, { data: recentCommands }] = await Promise.all([
    supabase
      .from("devices")
      .select("*, device_status(*)")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("device_commands")
      .select("id, command_type, status, created_at, expires_at, command_results(success, message)")
      .eq("device_id", id)
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  if (!device) notFound();

  const status = Array.isArray(device.device_status)
    ? device.device_status[0]
    : device.device_status;
  const online = isDeviceOnline(status?.last_seen_at);
  const disks = Array.isArray(device.disks) ? device.disks : [];
  const nics = Array.isArray(device.network_adapters)
    ? device.network_adapters
    : [];

  const specs = [
    ["Tên máy tính (Hostname)", device.hostname],
    ["Tên tùy chỉnh", device.custom_name || "N/A"],
    ["Hệ điều hành", device.os_name || "N/A"],
    ["Phiên bản Windows", device.os_version || device.os_build || "N/A"],
    [
      "CPU",
      device.cpu_name
        ? `${device.cpu_name} (${device.cpu_cores ?? "?"} nhân / ${device.cpu_threads ?? "?"} luồng)`
        : "N/A",
    ],
    [
      "GPU",
      device.gpu_name
        ? `${device.gpu_name}${device.gpu_vram_total_mb ? ` (${formatBytes(device.gpu_vram_total_mb)} VRAM)` : ""}`
        : "N/A",
    ],
    ["RAM tổng", formatBytes(device.ram_total_mb)],
    ["Mainboard", device.motherboard || "N/A"],
    ["BIOS", device.bios_version || "N/A"],
    ["Địa chỉ IP nội bộ", device.local_ip || "N/A"],
    ["Địa chỉ MAC", device.mac_address || "N/A"],
    ["Thời gian khởi động", formatDateTimeVi(device.boot_time)],
    ["Uptime", formatUptime(status?.uptime_seconds)],
    ["Phiên bản Agent", device.agent_version ? `v${device.agent_version}` : "N/A"],
    ["Trạng thái kết nối", online ? "Trực tuyến" : "Ngoại tuyến"],
    ["Lần đồng bộ cuối", formatRelativeVi(status?.last_seen_at)],
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>Thông tin phần cứng & Hệ thống</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <dl className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {specs.map(([label, val]) => (
                <div
                  key={label}
                  className="grid grid-cols-1 gap-1 px-4 py-2.5 sm:grid-cols-3"
                >
                  <dt className="font-medium text-slate-500 dark:text-slate-400">
                    {label}
                  </dt>
                  <dd className="sm:col-span-2 font-medium text-slate-900 dark:text-slate-100">
                    {val}
                  </dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Ổ cứng (SSD / HDD)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {disks.length === 0 ? (
                <p className="text-slate-500">N/A</p>
              ) : (
                disks.map((disk: Record<string, unknown>, i: number) => (
                  <div
                    key={i}
                    className="rounded-md border border-slate-100 p-2.5 dark:border-slate-800"
                  >
                    <div className="font-semibold">
                      {String(disk.mountPoint || disk.name || `Ổ #${i + 1}`)}
                    </div>
                    <div className="text-slate-500">
                      {disk.mediaType ? `${String(disk.mediaType)} · ` : ""}
                      Dung lượng: {disk.totalGb ? `${Number(disk.totalGb).toFixed(1)} GB` : "N/A"}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Card mạng (NIC)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {nics.length === 0 ? (
                <p className="text-slate-500">N/A</p>
              ) : (
                nics.map((nic: Record<string, unknown>, i: number) => (
                  <div
                    key={i}
                    className="rounded-md border border-slate-100 p-2.5 dark:border-slate-800"
                  >
                    <div className="font-semibold">
                      {String(nic.name || `NIC #${i + 1}`)}
                    </div>
                    <div className="tabular-nums text-slate-500">
                      MAC: {String(nic.macAddress || "N/A")} · IP:{" "}
                      {String(nic.ipv4 || "N/A")}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="space-y-6">
        <DevicePowerControls
          deviceId={device.id}
          deviceName={device.custom_name || device.hostname}
          online={online}
          canOperate={ctx.profile.role !== "viewer"}
          wolConfigured={Boolean(device.mac_address && device.wol_relay_device_id)}
        />

        <Card>
          <CardHeader>
            <CardTitle>Lịch sử lệnh gần đây</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {!recentCommands || recentCommands.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">
                Chưa có lệnh điều khiển nào.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentCommands.map((c) => {
                  const res = Array.isArray(c.command_results)
                    ? c.command_results[0]
                    : c.command_results;
                  return (
                    <div key={c.id} className="px-4 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold">
                          {c.command_type}
                        </span>
                        <Badge
                          tone={
                            c.status === "completed"
                              ? "success"
                              : c.status === "failed" || c.status === "expired"
                              ? "danger"
                              : "warning"
                          }
                        >
                          {c.status}
                        </Badge>
                      </div>
                      {res?.message && (
                        <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                          {res.message}
                        </div>
                      )}
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {formatDateTimeVi(c.created_at)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
