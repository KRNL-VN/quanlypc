import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  Cpu,
  Flame,
  Gauge,
  MemoryStick,
  Monitor,
  MonitorOff,
  Plus,
} from "lucide-react";
import { createServerSupabase } from "@/lib/supabase/server";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  StatusDot,
} from "@/components/ui/primitives";
import { formatDateTimeVi, formatNumber, formatRelativeVi } from "@/lib/utils";
import { isDeviceOnline } from "@quanlypc/shared";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = await createServerSupabase();

  const [{ data: devices }, { data: alerts }, { data: recentAudit }] =
    await Promise.all([
      supabase
        .from("devices")
        .select(
          "id, hostname, custom_name, group_name, cpu_name, gpu_name, agent_version, device_status(*)"
        )
        .eq("is_archived", false)
        .order("created_at", { ascending: false }),
      supabase
        .from("alerts")
        .select("id, device_id, title, message, severity, created_at")
        .eq("is_acknowledged", false)
        .order("created_at", { ascending: false })
        .limit(8),
      supabase
        .from("audit_logs")
        .select("id, actor_username, action, category, status, created_at")
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

  const list = (devices ?? []).map((d) => {
    const status = Array.isArray(d.device_status)
      ? d.device_status[0]
      : d.device_status;
    const online = isDeviceOnline(status?.last_seen_at);
    return { ...d, status, online };
  });

  const totalCount = list.length;
  const onlineDevices = list.filter((d) => d.online);
  const offlineCount = totalCount - onlineDevices.length;
  const alertDeviceIds = new Set((alerts ?? []).map((a) => a.device_id));

  const avg = (vals: Array<number | null | undefined>) => {
    const valid = vals.filter(
      (v): v is number => typeof v === "number" && !Number.isNaN(v)
    );
    if (valid.length === 0) return null;
    return valid.reduce((a, b) => a + b, 0) / valid.length;
  };

  const avgCpu = avg(onlineDevices.map((d) => d.status?.cpu_percent));
  const avgGpu = avg(onlineDevices.map((d) => d.status?.gpu_percent));
  const avgRam = avg(onlineDevices.map((d) => d.status?.ram_percent));

  const highTempDevices = onlineDevices.filter(
    (d) =>
      (typeof d.status?.cpu_temp_c === "number" && d.status.cpu_temp_c >= 75) ||
      (typeof d.status?.gpu_temp_c === "number" && d.status.gpu_temp_c >= 75)
  );

  const kpis = [
    {
      label: "Tổng số PC",
      value: String(totalCount),
      icon: Monitor,
      tone: "text-blue-600 dark:text-blue-400",
    },
    {
      label: "Trực tuyến",
      value: String(onlineDevices.length),
      icon: Activity,
      tone: "text-emerald-600 dark:text-emerald-400",
    },
    {
      label: "Ngoại tuyến",
      value: String(offlineCount),
      icon: MonitorOff,
      tone: "text-slate-500",
    },
    {
      label: "Đang cảnh báo",
      value: String(alertDeviceIds.size),
      icon: AlertTriangle,
      tone: "text-amber-600 dark:text-amber-400",
    },
    {
      label: "CPU trung bình",
      value: formatNumber(avgCpu, 1, "%"),
      icon: Cpu,
      tone: "text-indigo-600 dark:text-indigo-400",
    },
    {
      label: "GPU trung bình",
      value: formatNumber(avgGpu, 1, "%"),
      icon: Gauge,
      tone: "text-violet-600 dark:text-violet-400",
    },
    {
      label: "RAM trung bình",
      value: formatNumber(avgRam, 1, "%"),
      icon: MemoryStick,
      tone: "text-cyan-600 dark:text-cyan-400",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Tổng quan hệ thống
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Theo dõi trạng thái thời gian thực và hiệu năng toàn bộ máy tính
            Windows đang quản lý.
          </p>
        </div>
        <Link
          href="/devices?pair=1"
          className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-3.5 text-sm font-medium text-white hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" />
          Thêm PC mới
        </Link>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <Card key={k.label}>
              <CardContent className="p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {k.label}
                  </span>
                  <Icon className={`h-4 w-4 ${k.tone}`} />
                </div>
                <div className="tabular-nums mt-2 text-xl font-bold text-slate-900 dark:text-white">
                  {k.value}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Device Quick List */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Thiết bị gần đây</CardTitle>
            <Link
              href="/devices"
              className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
            >
              Xem tất cả ({totalCount})
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {list.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Chưa có máy tính nào được liên kết. Bấm{" "}
                <Link
                  href="/devices?pair=1"
                  className="font-medium text-blue-600 underline"
                >
                  Thêm PC mới
                </Link>{" "}
                và cài đặt QuanLyPC Agent trên Windows để bắt đầu.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {list.slice(0, 8).map((d) => (
                  <Link
                    key={d.id}
                    href={`/devices/${d.id}/overview`}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <StatusDot online={d.online} />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {d.custom_name || d.hostname}
                        </div>
                        <div className="truncate text-xs text-slate-500">
                          {d.group_name} · Đồng bộ:{" "}
                          {formatRelativeVi(d.status?.last_seen_at)}
                        </div>
                      </div>
                    </div>

                    <div className="tabular-nums flex items-center gap-4 text-xs">
                      <div className="text-right">
                        <div className="text-slate-400">CPU</div>
                        <div className="font-semibold">
                          {formatNumber(d.status?.cpu_percent, 0, "%")}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-slate-400">RAM</div>
                        <div className="font-semibold">
                          {formatNumber(d.status?.ram_percent, 0, "%")}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-slate-400">GPU</div>
                        <div className="font-semibold">
                          {formatNumber(d.status?.gpu_percent, 0, "%")}
                        </div>
                      </div>
                      <Badge tone={d.online ? "success" : "neutral"}>
                        {d.online ? "Trực tuyến" : "Ngoại tuyến"}
                      </Badge>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* High Temp & Active Alerts */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Flame className="h-4 w-4 text-rose-500" />
                Thiết bị nhiệt độ cao (≥75°C)
              </CardTitle>
            </CardHeader>
            <CardContent>
              {highTempDevices.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Không có thiết bị nào vượt ngưỡng nhiệt độ cảnh báo.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {highTempDevices.map((d) => (
                    <Link
                      key={d.id}
                      href={`/devices/${d.id}/performance`}
                      className="flex items-center justify-between rounded-md border border-rose-200 bg-rose-50/50 px-3 py-2 text-xs dark:border-rose-900/60 dark:bg-rose-950/30"
                    >
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {d.custom_name || d.hostname}
                      </span>
                      <span className="tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                        CPU {formatNumber(d.status?.cpu_temp_c, 0, "°C")} / GPU{" "}
                        {formatNumber(d.status?.gpu_temp_c, 0, "°C")}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Hoạt động quản trị gần đây</CardTitle>
              <Link
                href="/activity"
                className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                Chi tiết
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {!recentAudit || recentAudit.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">
                  Chưa có hoạt động nào được ghi nhận.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentAudit.slice(0, 6).map((a) => (
                    <div key={a.id} className="px-4 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {a.action}
                        </span>
                        <Badge
                          tone={a.status === "success" ? "success" : "danger"}
                        >
                          {a.status}
                        </Badge>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {a.actor_username || "Hệ thống"} ·{" "}
                        {formatDateTimeVi(a.created_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
