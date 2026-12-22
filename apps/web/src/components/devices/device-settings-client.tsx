"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Radio, Save } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Input,
} from "@/components/ui/primitives";
import { createClient } from "@/lib/supabase/client";

export function DeviceSettingsClient({
  device,
  alertRule,
  relayCandidates,
  canOperate,
}: {
  device: {
    id: string;
    hostname: string;
    custom_name: string | null;
    group_name: string;
    mac_address: string | null;
    network_adapter_primary: string | null;
    wol_supported: boolean | null;
    wol_relay_device_id: string | null;
  };
  alertRule: {
    cpu_threshold_percent: number;
    cpu_temp_threshold_c: number;
    gpu_temp_threshold_c: number;
    ram_threshold_percent: number;
    disk_threshold_percent: number;
  } | null;
  relayCandidates: Array<{
    id: string;
    hostname: string;
    custom_name: string | null;
    local_ip: string | null;
  }>;
  canOperate: boolean;
}) {
  const router = useRouter();
  const [customName, setCustomName] = React.useState(
    device.custom_name || device.hostname
  );
  const [groupName, setGroupName] = React.useState(device.group_name);
  const [relayId, setRelayId] = React.useState(device.wol_relay_device_id || "");

  const [cpuTh, setCpuTh] = React.useState(alertRule?.cpu_threshold_percent ?? 90);
  const [cpuTempTh, setCpuTempTh] = React.useState(
    alertRule?.cpu_temp_threshold_c ?? 90
  );
  const [gpuTempTh, setGpuTempTh] = React.useState(
    alertRule?.gpu_temp_threshold_c ?? 85
  );
  const [ramTh, setRamTh] = React.useState(alertRule?.ram_threshold_percent ?? 90);
  const [diskTh, setDiskTh] = React.useState(
    alertRule?.disk_threshold_percent ?? 90
  );

  const [saving, setSaving] = React.useState(false);
  const [revokeOpen, setRevokeOpen] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);

  async function saveAll(e: React.FormEvent) {
    e.preventDefault();
    if (!canOperate) return;
    setSaving(true);
    setMsg(null);
    try {
      const supabase = createClient();
      const { error: devErr } = await supabase
        .from("devices")
        .update({
          custom_name: customName.trim() || device.hostname,
          group_name: groupName.trim() || "Mặc định",
          wol_relay_device_id: relayId || null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", device.id);

      const { error: ruleErr } = await supabase.from("alert_rules").upsert({
        device_id: device.id,
        cpu_threshold_percent: Number(cpuTh),
        cpu_temp_threshold_c: Number(cpuTempTh),
        gpu_temp_threshold_c: Number(gpuTempTh),
        ram_threshold_percent: Number(ramTh),
        disk_threshold_percent: Number(diskTh),
        updated_at: new Date().toISOString(),
      });

      if (devErr || ruleErr) {
        setMsg("Không thể lưu cài đặt. Kiểm tra quyền truy cập.");
      } else {
        setMsg("Đã lưu cài đặt thiết bị và ngưỡng cảnh báo.");
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function revokeTokens() {
    setSaving(true);
    try {
      const res = await fetch(`/api/devices/${device.id}/revoke`, {
        method: "POST",
      });
      const data = await res.json();
      setMsg(data.message || data.error);
      setRevokeOpen(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={saveAll} className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Thông tin hiển thị & Phân nhóm</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium">
                Tên thiết bị tùy chỉnh
              </label>
              <Input
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                disabled={!canOperate}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">
                Nhóm thiết bị
              </label>
              <Input
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                disabled={!canOperate}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Ngưỡng cảnh báo riêng cho PC này</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="mb-1 block font-medium">CPU (%)</label>
              <Input
                type="number"
                min={50}
                max={100}
                value={cpuTh}
                onChange={(e) => setCpuTh(Number(e.target.value))}
                disabled={!canOperate}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">RAM (%)</label>
              <Input
                type="number"
                min={50}
                max={100}
                value={ramTh}
                onChange={(e) => setRamTh(Number(e.target.value))}
                disabled={!canOperate}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Nhiệt độ CPU (°C)</label>
              <Input
                type="number"
                min={50}
                max={110}
                value={cpuTempTh}
                onChange={(e) => setCpuTempTh(Number(e.target.value))}
                disabled={!canOperate}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Nhiệt độ GPU (°C)</label>
              <Input
                type="number"
                min={50}
                max={110}
                value={gpuTempTh}
                onChange={(e) => setGpuTempTh(Number(e.target.value))}
                disabled={!canOperate}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Ổ cứng đầy (%)</label>
              <Input
                type="number"
                min={50}
                max={99}
                value={diskTh}
                onChange={(e) => setDiskTh(Number(e.target.value))}
                disabled={!canOperate}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Wake-on-LAN Config & Guide */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-blue-600" />
            Wake-on-LAN (LAN Relay)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <div className="text-slate-500">MAC Address</div>
              <div className="font-mono font-semibold">
                {device.mac_address || "N/A"}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Network Adapter</div>
              <div className="font-semibold">
                {device.network_adapter_primary || "N/A"}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Hỗ trợ WoL phần cứng</div>
              <div className="font-semibold">
                {device.wol_supported === true
                  ? "Có"
                  : device.wol_supported === false
                  ? "Không"
                  : "Chưa xác định (N/A)"}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium">
              Chọn PC Relay cùng mạng LAN (để gửi Magic Packet)
            </label>
            <select
              value={relayId}
              onChange={(e) => setRelayId(e.target.value)}
              disabled={!canOperate}
              className="h-9 w-full max-w-md rounded-md border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">-- Chưa cấu hình Relay --</option>
              {relayCandidates.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.custom_name || r.hostname} ({r.local_ip || "IP N/A"})
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-md bg-slate-50 p-3 text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            <div className="mb-1 font-semibold text-slate-900 dark:text-white">
              Hướng dẫn bật Wake-on-LAN trên máy Windows đích:
            </div>
            <ul className="list-disc space-y-1 pl-4">
              <li>
                <strong>BIOS/UEFI:</strong> Bật <em>Wake on LAN / Power On By PCI-E</em> và tắt <em>ErP Ready</em>.
              </li>
              <li>
                <strong>Device Manager → Network Adapter → Advanced:</strong> Bật <em>Wake on Magic Packet</em>.
              </li>
              <li>
                <strong>Power Management:</strong> Tick <em>Allow this device to wake the computer</em> và <em>Only allow a magic packet to wake the computer</em>.
              </li>
              <li>
                <strong>Windows Power Options:</strong> Tắt <em>Fast Startup</em> nếu máy không nhận gói WoL từ trạng thái S5 (Shutdown).
              </li>
            </ul>
          </div>
        </CardContent>
      </Card>

      {msg && (
        <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300">
          {msg}
        </div>
      )}

      {canOperate && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button type="submit" disabled={saving}>
            <Save className="h-4 w-4" />
            {saving ? "Đang lưu..." : "Lưu cài đặt"}
          </Button>

          <Button
            type="button"
            variant="danger"
            onClick={() => setRevokeOpen(true)}
          >
            <KeyRound className="h-4 w-4" />
            Thu hồi Token & Ngắt liên kết Agent
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={revokeOpen}
        title="Thu hồi Token thiết bị"
        description="Windows Agent trên máy tính này sẽ bị ngắt kết nối ngay lập tức và không thể đồng bộ dữ liệu cho đến khi bạn liên kết lại bằng mã mới."
        confirmLabel="Thu hồi ngay"
        danger
        loading={saving}
        onConfirm={revokeTokens}
        onCancel={() => setRevokeOpen(false)}
      />
    </form>
  );
}
