"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Battery,
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  Network,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/primitives";
import { createClient } from "@/lib/supabase/client";
import { formatNumber } from "@/lib/utils";
import { formatBytes } from "@quanlypc/shared";

type Timeframe = "5m" | "1h" | "24h" | "7d" | "30d";

interface DeviceStatusRow {
  cpu_percent?: number | null;
  cpu_temp_c?: number | null;
  cpu_clock_mhz?: number | null;
  gpu_percent?: number | null;
  gpu_temp_c?: number | null;
  gpu_vram_used_mb?: number | null;
  gpu_clock_mhz?: number | null;
  ram_used_mb?: number | null;
  ram_available_mb?: number | null;
  ram_percent?: number | null;
  disk_used_gb?: number | null;
  disk_free_gb?: number | null;
  disk_read_mbps?: number | null;
  disk_write_mbps?: number | null;
  net_upload_kbps?: number | null;
  net_download_kbps?: number | null;
  net_total_sent_mb?: number | null;
  net_total_recv_mb?: number | null;
  battery_percent?: number | null;
  battery_charging?: boolean | null;
  battery_design_mwh?: number | null;
  battery_full_charge_mwh?: number | null;
  battery_wear_percent?: number | null;
}

export function PerformanceClient({
  device,
  initialStatus,
  rawMetrics,
  aggregates,
}: {
  device: {
    id: string;
    cpu_cores: number | null;
    cpu_threads: number | null;
    ram_total_mb: number | null;
    gpu_vram_total_mb: number | null;
    has_battery: boolean;
  };
  initialStatus: DeviceStatusRow | null;
  rawMetrics: Array<Record<string, unknown>>;
  aggregates: Array<Record<string, unknown>>;
}) {
  const [status, setStatus] = React.useState<DeviceStatusRow | null>(
    initialStatus
  );
  const [timeframe, setTimeframe] = React.useState<Timeframe>("1h");
  const [livePoints, setLivePoints] = React.useState(rawMetrics);

  // Activate high-frequency telemetry ONLY while user is viewing this page
  React.useEffect(() => {
    const pingHighFreq = () => {
      fetch(`/api/devices/${device.id}/high-freq`, { method: "POST" }).catch(
        () => {}
      );
    };
    pingHighFreq();
    const interval = setInterval(pingHighFreq, 60_000);
    return () => clearInterval(interval);
  }, [device.id]);

  // Subscribe to Supabase Realtime updates on device_status
  React.useEffect(() => {
    let channel: ReturnType<ReturnType<typeof createClient>["channel"]> | null =
      null;
    try {
      const supabase = createClient();
      channel = supabase
        .channel(`device-perf-${device.id}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "device_status",
            filter: `device_id=eq.${device.id}`,
          },
          (payload) => {
            const next = payload.new as DeviceStatusRow & {
              updated_at?: string;
            };
            setStatus(next);
            setLivePoints((prev) => [
              ...prev.slice(-400),
              {
                recorded_at: next.updated_at || new Date().toISOString(),
                cpu_percent: next.cpu_percent,
                gpu_percent: next.gpu_percent,
                ram_percent: next.ram_percent,
                cpu_temp_c: next.cpu_temp_c,
                gpu_temp_c: next.gpu_temp_c,
                net_download_kbps: next.net_download_kbps,
                net_upload_kbps: next.net_upload_kbps,
              },
            ]);
          }
        )
        .subscribe();
    } catch {
      // Realtime unavailable in local offline preview
    }
    return () => {
      if (channel) {
        try {
          createClient().removeChannel(channel);
        } catch {
          // ignore
        }
      }
    };
  }, [device.id]);

  const chartData = React.useMemo(() => {
    const now = Date.now();
    if (timeframe === "5m" || timeframe === "1h" || timeframe === "24h") {
      const windowMs =
        timeframe === "5m"
          ? 5 * 60_000
          : timeframe === "1h"
          ? 60 * 60_000
          : 24 * 60 * 60_000;
      return livePoints
        .filter((m) => now - new Date(String(m.recorded_at)).getTime() <= windowMs)
        .map((m) => ({
          label: new Date(String(m.recorded_at)).toLocaleTimeString("vi-VN", {
            hour: "2-digit",
            minute: "2-digit",
            second: timeframe === "5m" ? "2-digit" : undefined,
          }),
          cpu: typeof m.cpu_percent === "number" ? Number(m.cpu_percent.toFixed(1)) : null,
          gpu: typeof m.gpu_percent === "number" ? Number(m.gpu_percent.toFixed(1)) : null,
          ram: typeof m.ram_percent === "number" ? Number(m.ram_percent.toFixed(1)) : null,
          cpuTemp: typeof m.cpu_temp_c === "number" ? Number(m.cpu_temp_c.toFixed(1)) : null,
          gpuTemp: typeof m.gpu_temp_c === "number" ? Number(m.gpu_temp_c.toFixed(1)) : null,
          netDown: typeof m.net_download_kbps === "number" ? Number(m.net_download_kbps.toFixed(0)) : null,
          netUp: typeof m.net_upload_kbps === "number" ? Number(m.net_upload_kbps.toFixed(0)) : null,
        }));
    }

    const bucketSize = timeframe === "7d" ? "5m" : "1h";
    const windowMs =
      timeframe === "7d" ? 7 * 86_400_000 : 30 * 86_400_000;
    return aggregates
      .filter(
        (a) =>
          a.bucket_size === bucketSize &&
          now - new Date(String(a.bucket_start)).getTime() <= windowMs
      )
      .map((a) => ({
        label: new Date(String(a.bucket_start)).toLocaleDateString("vi-VN", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
        }),
        cpu: typeof a.cpu_avg === "number" ? Number(a.cpu_avg.toFixed(1)) : null,
        gpu: typeof a.gpu_avg === "number" ? Number(a.gpu_avg.toFixed(1)) : null,
        ram: typeof a.ram_avg === "number" ? Number(a.ram_avg.toFixed(1)) : null,
        cpuTemp: typeof a.cpu_temp_avg === "number" ? Number(a.cpu_temp_avg.toFixed(1)) : null,
        gpuTemp: typeof a.gpu_temp_avg === "number" ? Number(a.gpu_temp_avg.toFixed(1)) : null,
        netDown: typeof a.net_down_avg === "number" ? Number(a.net_down_avg.toFixed(0)) : null,
        netUp: typeof a.net_up_avg === "number" ? Number(a.net_up_avg.toFixed(0)) : null,
      }));
  }, [timeframe, livePoints, aggregates]);

  const timeframes: Array<{ id: Timeframe; label: string }> = [
    { id: "5m", label: "5 phút" },
    { id: "1h", label: "1 giờ" },
    { id: "24h", label: "24 giờ" },
    { id: "7d", label: "7 ngày" },
    { id: "30d", label: "30 ngày" },
  ];

  return (
    <div className="space-y-6">
      {/* Live Metric Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Cpu className="h-4 w-4 text-blue-600" />
              CPU
            </CardTitle>
            <span className="tabular-nums text-lg font-bold">
              {formatNumber(status?.cpu_percent, 1, "%")}
            </span>
          </CardHeader>
          <CardContent className="tabular-nums grid grid-cols-3 gap-2 text-xs">
            <div>
              <div className="text-slate-500">Nhiệt độ</div>
              <div className="font-semibold">
                {formatNumber(status?.cpu_temp_c, 1, "°C")}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Xung nhịp</div>
              <div className="font-semibold">
                {status?.cpu_clock_mhz
                  ? `${(status.cpu_clock_mhz / 1000).toFixed(2)} GHz`
                  : "N/A"}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Nhân / Luồng</div>
              <div className="font-semibold">
                {device.cpu_cores ?? "N/A"} / {device.cpu_threads ?? "N/A"}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Gauge className="h-4 w-4 text-violet-600" />
              GPU
            </CardTitle>
            <span className="tabular-nums text-lg font-bold">
              {formatNumber(status?.gpu_percent, 1, "%")}
            </span>
          </CardHeader>
          <CardContent className="tabular-nums grid grid-cols-3 gap-2 text-xs">
            <div>
              <div className="text-slate-500">Nhiệt độ</div>
              <div className="font-semibold">
                {formatNumber(status?.gpu_temp_c, 1, "°C")}
              </div>
            </div>
            <div>
              <div className="text-slate-500">VRAM</div>
              <div className="font-semibold">
                {status?.gpu_vram_used_mb != null
                  ? `${formatBytes(status.gpu_vram_used_mb)} / ${formatBytes(device.gpu_vram_total_mb)}`
                  : "N/A"}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Xung nhịp</div>
              <div className="font-semibold">
                {formatNumber(status?.gpu_clock_mhz, 0, " MHz")}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <MemoryStick className="h-4 w-4 text-cyan-600" />
              RAM
            </CardTitle>
            <span className="tabular-nums text-lg font-bold">
              {formatNumber(status?.ram_percent, 1, "%")}
            </span>
          </CardHeader>
          <CardContent className="tabular-nums grid grid-cols-3 gap-2 text-xs">
            <div>
              <div className="text-slate-500">Tổng</div>
              <div className="font-semibold">
                {formatBytes(device.ram_total_mb)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Đang dùng</div>
              <div className="font-semibold">
                {formatBytes(status?.ram_used_mb)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Khả dụng</div>
              <div className="font-semibold">
                {formatBytes(status?.ram_available_mb)}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <HardDrive className="h-4 w-4 text-emerald-600" />
              Ổ cứng (Disk)
            </CardTitle>
          </CardHeader>
          <CardContent className="tabular-nums grid grid-cols-2 gap-2 text-xs">
            <div>
              <div className="text-slate-500">Đã dùng / Còn trống</div>
              <div className="font-semibold">
                {formatNumber(status?.disk_used_gb, 1, " GB")} /{" "}
                {formatNumber(status?.disk_free_gb, 1, " GB")}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Đọc / Ghi</div>
              <div className="font-semibold">
                {formatNumber(status?.disk_read_mbps, 1, " MB/s")} /{" "}
                {formatNumber(status?.disk_write_mbps, 1, " MB/s")}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Network className="h-4 w-4 text-indigo-600" />
              Mạng (Network)
            </CardTitle>
          </CardHeader>
          <CardContent className="tabular-nums grid grid-cols-2 gap-2 text-xs">
            <div>
              <div className="text-slate-500">Tải lên / Tải xuống</div>
              <div className="font-semibold">
                {formatNumber(status?.net_upload_kbps, 0, " KB/s")} /{" "}
                {formatNumber(status?.net_download_kbps, 0, " KB/s")}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Tổng gửi / nhận</div>
              <div className="font-semibold">
                {formatBytes(status?.net_total_sent_mb)} /{" "}
                {formatBytes(status?.net_total_recv_mb)}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Battery className="h-4 w-4 text-amber-600" />
              Pin (Laptop)
            </CardTitle>
            <span className="tabular-nums text-sm font-bold">
              {device.has_battery
                ? formatNumber(status?.battery_percent, 0, "%")
                : "N/A"}
            </span>
          </CardHeader>
          <CardContent className="tabular-nums grid grid-cols-2 gap-2 text-xs">
            <div>
              <div className="text-slate-500">Trạng thái</div>
              <div className="font-semibold">
                {!device.has_battery
                  ? "Không có pin"
                  : status?.battery_charging === true
                  ? "Đang sạc"
                  : status?.battery_charging === false
                  ? "Dùng pin"
                  : "N/A"}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Độ chai pin</div>
              <div className="font-semibold">
                {device.has_battery
                  ? formatNumber(status?.battery_wear_percent, 1, "%")
                  : "N/A"}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Timeframe selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Biểu đồ lịch sử hiệu năng
        </h2>
        <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
          {timeframes.map((tf) => (
            <button
              key={tf.id}
              onClick={() => setTimeframe(tf.id)}
              className={`rounded px-2.5 py-1 text-xs font-medium ${
                timeframe === tf.id
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400"
              }`}
            >
              {tf.label}
            </button>
          ))}
        </div>
      </div>

      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>CPU / RAM / GPU (%)</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {chartData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                Chưa có dữ liệu lịch sử trong khoảng thời gian này.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="cpu"
                    name="CPU %"
                    stroke="#2563eb"
                    fill="#2563eb"
                    fillOpacity={0.12}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="ram"
                    name="RAM %"
                    stroke="#06b6d4"
                    fill="#06b6d4"
                    fillOpacity={0.08}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="gpu"
                    name="GPU %"
                    stroke="#8b5cf6"
                    fill="#8b5cf6"
                    fillOpacity={0.08}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Nhiệt độ CPU & GPU (°C)</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {chartData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                Chưa có dữ liệu nhiệt độ trong khoảng thời gian này.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis domain={[20, 105]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="cpuTemp"
                    name="CPU °C"
                    stroke="#f59e0b"
                    fill="#f59e0b"
                    fillOpacity={0.12}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="gpuTemp"
                    name="GPU °C"
                    stroke="#ef4444"
                    fill="#ef4444"
                    fillOpacity={0.1}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
