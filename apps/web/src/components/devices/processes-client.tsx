"use client";

import * as React from "react";
import { RefreshCw, Search, Shield, XCircle } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  ConfirmDialog,
  Input,
} from "@/components/ui/primitives";
import { formatDateTimeVi, formatNumber } from "@/lib/utils";
import type { ProcessEntry } from "@quanlypc/protocol";

export function ProcessesClient({
  deviceId,
  initialProcesses,
  initialUpdatedAt,
  canOperate,
}: {
  deviceId: string;
  initialProcesses: ProcessEntry[];
  initialUpdatedAt: string | null;
  canOperate: boolean;
}) {
  const [processes] = React.useState<ProcessEntry[]>(initialProcesses);
  const [search, setSearch] = React.useState("");
  const [sortBy, setSortBy] = React.useState<"ramMb" | "cpuPercent" | "name">(
    "ramMb"
  );
  const [loading, setLoading] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [killTarget, setKillTarget] = React.useState<ProcessEntry | null>(null);

  const filtered = React.useMemo(() => {
    return processes
      .filter((p) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) || String(p.pid).includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === "cpuPercent")
          return (b.cpuPercent ?? -1) - (a.cpuPercent ?? -1);
        if (sortBy === "name") return a.name.localeCompare(b.name);
        return b.ramMb - a.ramMb;
      });
  }, [processes, search, sortBy]);

  async function requestProcessRefresh() {
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/devices/${deviceId}/commands`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commandType: "list_processes", payload: {} }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error || "Không thể yêu cầu danh sách tiến trình.");
      } else {
        setMessage(
          "Đã gửi yêu cầu lấy danh sách tiến trình mới nhất tới Windows Agent. Tải lại trang sau vài giây."
        );
      }
    } finally {
      setLoading(false);
    }
  }

  async function confirmKill() {
    if (!killTarget) return;
    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/devices/${deviceId}/commands`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commandType: "kill_process",
          payload: { pid: killTarget.pid, processName: killTarget.name },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error || "Không thể kết thúc tiến trình.");
      } else {
        setMessage(
          `Đã gửi lệnh kết thúc tiến trình ${killTarget.name} (PID ${killTarget.pid}).`
        );
      }
    } finally {
      setLoading(false);
      setKillTarget(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên tiến trình hoặc PID..."
              className="pl-9"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as "ramMb" | "cpuPercent" | "name")
              }
              className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="ramMb">Sắp xếp: RAM giảm dần</option>
              <option value="cpuPercent">Sắp xếp: CPU giảm dần</option>
              <option value="name">Sắp xếp: Tên A-Z</option>
            </select>

            {canOperate && (
              <Button
                size="sm"
                onClick={requestProcessRefresh}
                disabled={loading}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Làm mới từ PC
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {initialUpdatedAt && (
        <div className="text-xs text-slate-500">
          Cập nhật lần cuối: {formatDateTimeVi(initialUpdatedAt)}
        </div>
      )}

      {message && (
        <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300">
          {message}
        </div>
      )}

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Tiến trình</th>
                <th className="px-4 py-2.5 font-semibold">PID</th>
                <th className="px-4 py-2.5 font-semibold">CPU</th>
                <th className="px-4 py-2.5 font-semibold">RAM</th>
                <th className="px-4 py-2.5 font-semibold">Ổ đĩa</th>
                <th className="px-4 py-2.5 font-semibold">Trạng thái</th>
                <th className="px-4 py-2.5 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Chưa có dữ liệu tiến trình. Bấm &quot;Làm mới từ PC&quot; để
                    yêu cầu Agent đọc danh sách tiến trình theo nhu cầu.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr
                    key={`${p.pid}-${p.name}`}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">
                      <span className="inline-flex items-center gap-1.5">
                        {p.name}
                        {p.isProtected && (
                          <Badge tone="info">
                            <Shield className="h-3 w-3" />
                            Bảo vệ
                          </Badge>
                        )}
                      </span>
                    </td>
                    <td className="tabular-nums px-4 py-2">{p.pid}</td>
                    <td className="tabular-nums px-4 py-2">
                      {formatNumber(p.cpuPercent, 1, "%")}
                    </td>
                    <td className="tabular-nums px-4 py-2">
                      {p.ramMb.toFixed(1)} MB
                    </td>
                    <td className="tabular-nums px-4 py-2">
                      {formatNumber(p.diskMbps, 1, " MB/s")}
                    </td>
                    <td className="px-4 py-2">{p.status}</td>
                    <td className="px-4 py-2 text-right">
                      {canOperate && !p.isProtected ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40"
                          onClick={() => setKillTarget(p)}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Kết thúc
                        </Button>
                      ) : (
                        <span className="text-[11px] text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(killTarget)}
        title="Xác nhận kết thúc tiến trình"
        description={`Bạn có chắc muốn kết thúc tiến trình "${killTarget?.name}" (PID: ${killTarget?.pid})? Dữ liệu chưa lưu trong ứng dụng đó có thể bị mất.`}
        confirmLabel="Kết thúc tiến trình"
        danger
        loading={loading}
        onConfirm={confirmKill}
        onCancel={() => setKillTarget(null)}
      />
    </div>
  );
}
