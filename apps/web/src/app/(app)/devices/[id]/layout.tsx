import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createServerSupabase } from "@/lib/supabase/server";
import { Badge, StatusDot } from "@/components/ui/primitives";
import { DeviceTabs } from "@/components/layout/device-tabs";
import { isDeviceOnline } from "@quanlypc/shared";
import { formatRelativeVi } from "@/lib/utils";

export default async function DeviceDetailLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createServerSupabase();

  const { data: device } = await supabase
    .from("devices")
    .select("id, hostname, custom_name, group_name, local_ip, agent_version, device_status(last_seen_at)")
    .eq("id", id)
    .maybeSingle();

  if (!device) {
    notFound();
  }

  const st = Array.isArray(device.device_status)
    ? device.device_status[0]
    : device.device_status;
  const online = isDeviceOnline(st?.last_seen_at);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/devices"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            title="Quay lại danh sách PC"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <StatusDot online={online} />
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                {device.custom_name || device.hostname}
              </h1>
              <Badge tone={online ? "success" : "neutral"}>
                {online ? "Trực tuyến" : "Ngoại tuyến"}
              </Badge>
            </div>
            <div className="text-xs text-slate-500">
              {device.hostname} · Nhóm: {device.group_name} · IP:{" "}
              {device.local_ip || "N/A"} · Agent: v{device.agent_version || "N/A"}{" "}
              · Đồng bộ: {formatRelativeVi(st?.last_seen_at)}
            </div>
          </div>
        </div>
      </div>

      <DeviceTabs deviceId={device.id} />
      {children}
    </div>
  );
}
