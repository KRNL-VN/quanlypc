"use client";

import * as React from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  Grid,
  List,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  StatusDot,
} from "@/components/ui/primitives";
import { formatNumber, formatRelativeVi } from "@/lib/utils";
import { isDeviceOnline } from "@quanlypc/shared";

interface DeviceRow {
  id: string;
  hostname: string;
  custom_name: string | null;
  group_name: string;
  os_name: string | null;
  os_version: string | null;
  cpu_name: string | null;
  gpu_name: string | null;
  ram_total_mb: number | null;
  local_ip: string | null;
  agent_version: string | null;
  device_status:
    | {
        last_seen_at: string | null;
        cpu_percent: number | null;
        cpu_temp_c: number | null;
        gpu_percent: number | null;
        ram_percent: number | null;
      }
    | Array<{
        last_seen_at: string | null;
        cpu_percent: number | null;
        cpu_temp_c: number | null;
        gpu_percent: number | null;
        ram_percent: number | null;
      }>
    | null;
}

export function DevicesClient({
  initialDevices,
  canOperate,
}: {
  initialDevices: DeviceRow[];
  canOperate: boolean;
}) {
  const [devices] = React.useState(initialDevices);
  const [view, setView] = React.useState<"grid" | "table">("grid");
  const [search, setSearch] = React.useState("");
  const [groupFilter, setGroupFilter] = React.useState("ALL");
  const [statusFilter, setStatusFilter] = React.useState<"ALL" | "ONLINE" | "OFFLINE">("ALL");
  const [sortBy, setSortBy] = React.useState<"name" | "cpu" | "ram">("name");

  // Pairing modal
  const [pairOpen, setPairOpen] = React.useState(false);
  const [pairGroup, setPairGroup] = React.useState("Mặc định");
  const [pairLoading, setPairLoading] = React.useState(false);
  const [pairResult, setPairResult] = React.useState<{
    code: string;
    expiresAt: string;
  } | null>(null);
  const [pairError, setPairError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const normalized = React.useMemo(() => {
    return devices.map((d) => {
      const st = Array.isArray(d.device_status)
        ? d.device_status[0]
        : d.device_status;
      return {
        ...d,
        status: st ?? null,
        online: isDeviceOnline(st?.last_seen_at),
        displayName: d.custom_name || d.hostname,
      };
    });
  }, [devices]);

  const groups = React.useMemo(
    () => Array.from(new Set(normalized.map((d) => d.group_name))).sort(),
    [normalized]
  );

  const filtered = React.useMemo(() => {
    return normalized
      .filter((d) => {
        if (groupFilter !== "ALL" && d.group_name !== groupFilter) return false;
        if (statusFilter === "ONLINE" && !d.online) return false;
        if (statusFilter === "OFFLINE" && d.online) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          return (
            d.displayName.toLowerCase().includes(q) ||
            d.hostname.toLowerCase().includes(q) ||
            (d.local_ip || "").toLowerCase().includes(q) ||
            d.group_name.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "cpu") {
          return (b.status?.cpu_percent ?? -1) - (a.status?.cpu_percent ?? -1);
        }
        if (sortBy === "ram") {
          return (b.status?.ram_percent ?? -1) - (a.status?.ram_percent ?? -1);
        }
        return a.displayName.localeCompare(b.displayName, "vi");
      });
  }, [normalized, groupFilter, statusFilter, search, sortBy]);

  async function generateCode() {
    setPairLoading(true);
    setPairError(null);
    setPairResult(null);
    try {
      const res = await fetch("/api/devices/pairing-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupName: pairGroup || "Mặc định" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPairError(data.error || "Không thể tạo mã liên kết.");
        return;
      }
      setPairResult({ code: data.code, expiresAt: data.expiresAt });
    } catch {
      setPairError("Lỗi kết nối máy chủ.");
    } finally {
      setPairLoading(false);
    }
  }

  function copyCode() {
    if (!pairResult) return;
    navigator.clipboard.writeText(pairResult.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Danh sách thiết bị PC
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Quản lý, tìm kiếm, phân nhóm và liên kết máy tính Windows qua
            QuanLyPC Agent.
          </p>
        </div>
        {canOperate && (
          <Button onClick={() => setPairOpen(true)}>
            <Plus className="h-4 w-4" />
            Thêm PC (Tạo mã liên kết)
          </Button>
        )}
      </div>

      {/* Filters Toolbar */}
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 p-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên PC, hostname, IP..."
              className="pl-9"
            />
          </div>

          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="ALL">Tất cả nhóm</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "ALL" | "ONLINE" | "OFFLINE")
            }
            className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="ALL">Mọi trạng thái</option>
            <option value="ONLINE">Trực tuyến</option>
            <option value="OFFLINE">Ngoại tuyến</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "name" | "cpu" | "ram")}
            className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="name">Sắp xếp: Tên A-Z</option>
            <option value="cpu">Sắp xếp: CPU cao nhất</option>
            <option value="ram">Sắp xếp: RAM cao nhất</option>
          </select>

          <div className="flex rounded-md border border-slate-200 dark:border-slate-700">
            <button
              onClick={() => setView("grid")}
              className={`p-2 ${
                view === "grid"
                  ? "bg-slate-100 text-blue-600 dark:bg-slate-800"
                  : "text-slate-500"
              }`}
              title="Dạng lưới"
            >
              <Grid className="h-4 w-4" />
            </button>
            <button
              onClick={() => setView("table")}
              className={`p-2 ${
                view === "table"
                  ? "bg-slate-100 text-blue-600 dark:bg-slate-800"
                  : "text-slate-500"
              }`}
              title="Dạng bảng"
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Devices List */}
      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            Không tìm thấy thiết bị nào phù hợp.
          </CardContent>
        </Card>
      ) : view === "grid" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((d) => (
            <Link key={d.id} href={`/devices/${d.id}/overview`}>
              <Card className="h-full transition-colors hover:border-blue-400 dark:hover:border-blue-600">
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <StatusDot online={d.online} />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {d.displayName}
                        </div>
                        <div className="truncate text-xs text-slate-500">
                          {d.hostname} · {d.group_name}
                        </div>
                      </div>
                    </div>
                    <Badge tone={d.online ? "success" : "neutral"}>
                      {d.online ? "Trực tuyến" : "Ngoại tuyến"}
                    </Badge>
                  </div>

                  <div className="tabular-nums grid grid-cols-3 gap-2 rounded-md bg-slate-50 p-2.5 text-center text-xs dark:bg-slate-800/60">
                    <div>
                      <div className="text-[11px] text-slate-500">CPU</div>
                      <div className="font-semibold">
                        {formatNumber(d.status?.cpu_percent, 0, "%")}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">RAM</div>
                      <div className="font-semibold">
                        {formatNumber(d.status?.ram_percent, 0, "%")}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">GPU</div>
                      <div className="font-semibold">
                        {formatNumber(d.status?.gpu_percent, 0, "%")}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="truncate">{d.local_ip || "IP: N/A"}</span>
                    <span>{formatRelativeVi(d.status?.last_seen_at)}</span>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Thiết bị</th>
                  <th className="px-4 py-2.5 font-semibold">Nhóm</th>
                  <th className="px-4 py-2.5 font-semibold">Trạng thái</th>
                  <th className="px-4 py-2.5 font-semibold">CPU</th>
                  <th className="px-4 py-2.5 font-semibold">RAM</th>
                  <th className="px-4 py-2.5 font-semibold">GPU</th>
                  <th className="px-4 py-2.5 font-semibold">IP nội bộ</th>
                  <th className="px-4 py-2.5 font-semibold">Đồng bộ cuối</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((d) => (
                  <tr
                    key={d.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-2.5">
                      <Link
                        href={`/devices/${d.id}/overview`}
                        className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {d.displayName}
                      </Link>
                      <div className="text-[11px] text-slate-500">
                        {d.os_name || "Windows"}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">{d.group_name}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={d.online ? "success" : "neutral"}>
                        {d.online ? "Trực tuyến" : "Ngoại tuyến"}
                      </Badge>
                    </td>
                    <td className="tabular-nums px-4 py-2.5">
                      {formatNumber(d.status?.cpu_percent, 1, "%")}
                    </td>
                    <td className="tabular-nums px-4 py-2.5">
                      {formatNumber(d.status?.ram_percent, 1, "%")}
                    </td>
                    <td className="tabular-nums px-4 py-2.5">
                      {formatNumber(d.status?.gpu_percent, 1, "%")}
                    </td>
                    <td className="tabular-nums px-4 py-2.5">
                      {d.local_ip || "N/A"}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {formatRelativeVi(d.status?.last_seen_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Pairing Modal */}
      {pairOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-lg dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Liên kết máy tính Windows mới
              </h3>
              <button
                onClick={() => {
                  setPairOpen(false);
                  setPairResult(null);
                }}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Mã liên kết có hiệu lực trong 5 phút, chỉ dùng một lần và giới hạn
              5 lần thử. Mở <strong>QuanLyPC Agent.exe</strong> trên máy Windows
              để nhập mã.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nhóm thiết bị
                </label>
                <Input
                  value={pairGroup}
                  onChange={(e) => setPairGroup(e.target.value)}
                  placeholder="Ví dụ: Văn phòng, Cá nhân, Server..."
                />
              </div>

              {pairResult ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-center dark:border-blue-900 dark:bg-blue-950/40">
                  <div className="text-xs text-blue-700 dark:text-blue-300">
                    Mã liên kết một lần của bạn
                  </div>
                  <div className="mt-2 flex items-center justify-center gap-2">
                    <span className="font-mono text-2xl font-bold tracking-widest text-slate-900 dark:text-white">
                      {pairResult.code}
                    </span>
                    <button
                      onClick={copyCode}
                      className="rounded-md p-1.5 text-blue-600 hover:bg-blue-100 dark:hover:bg-blue-900"
                      title="Sao chép mã"
                    >
                      {copied ? (
                        <Check className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  <div className="mt-2 text-[11px] text-slate-500">
                    Hết hạn lúc:{" "}
                    {new Date(pairResult.expiresAt).toLocaleTimeString("vi-VN")}
                  </div>
                </div>
              ) : (
                <Button
                  onClick={generateCode}
                  disabled={pairLoading}
                  className="w-full"
                >
                  {pairLoading ? "Đang tạo mã..." : "Tạo mã liên kết"}
                </Button>
              )}

              {pairError && (
                <div className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                  {pairError}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
