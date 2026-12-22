"use client";

import * as React from "react";
import { Download, RefreshCw } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
} from "@/components/ui/primitives";
import { formatDateTimeVi } from "@/lib/utils";

interface LogRow {
  id: number;
  log_name: string;
  level: string;
  event_id: number;
  source: string;
  message: string;
  occurred_at: string;
}

export function LogsClient({
  deviceId,
  initialLogs,
  canOperate,
}: {
  deviceId: string;
  initialLogs: LogRow[];
  canOperate: boolean;
}) {
  const [logName, setLogName] = React.useState("ALL");
  const [level, setLevel] = React.useState("ALL");
  const [eventIdFilter, setEventIdFilter] = React.useState("");
  const [sourceFilter, setSourceFilter] = React.useState("");
  const [fetchGroup, setFetchGroup] = React.useState("System");
  const [loading, setLoading] = React.useState(false);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const filtered = React.useMemo(() => {
    return initialLogs.filter((l) => {
      if (logName !== "ALL" && l.log_name !== logName) return false;
      if (level !== "ALL" && l.level !== level) return false;
      if (eventIdFilter.trim() && !String(l.event_id).includes(eventIdFilter.trim()))
        return false;
      if (
        sourceFilter.trim() &&
        !l.source.toLowerCase().includes(sourceFilter.trim().toLowerCase())
      )
        return false;
      return true;
    });
  }, [initialLogs, logName, level, eventIdFilter, sourceFilter]);

  async function requestLogs() {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/devices/${deviceId}/commands`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commandType: "fetch_event_logs",
          payload: { logName: fetchGroup, maxEvents: 50 },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error || "Không thể yêu cầu đọc Event Log.");
      } else {
        setFeedback(
          `Đã gửi yêu cầu đọc tối đa 50 sự kiện gần nhất từ nhóm "${fetchGroup}". Tải lại trang sau vài giây.`
        );
      }
    } finally {
      setLoading(false);
    }
  }

  function exportFile(format: "json" | "csv") {
    let content = "";
    let mime = "application/json";
    if (format === "json") {
      content = JSON.stringify(filtered, null, 2);
    } else {
      mime = "text/csv;charset=utf-8;";
      const header = "occurred_at,log_name,level,event_id,source,message";
      const rows = filtered.map((l) =>
        [
          l.occurred_at,
          l.log_name,
          l.level,
          l.event_id,
          `"${l.source.replace(/"/g, '""')}"`,
          `"${l.message.replace(/"/g, '""').replace(/\r?\n/g, " ")}"`,
        ].join(",")
      );
      content = [header, ...rows].join("\n");
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `quanlypc-event-logs-${deviceId.slice(0, 8)}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={logName}
              onChange={(e) => setLogName(e.target.value)}
              className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="ALL">Tất cả nhóm log</option>
              <option value="System">System</option>
              <option value="Application">Application</option>
              <option value="Windows Update">Windows Update</option>
              <option value="QuanLyPC Agent">QuanLyPC Agent</option>
            </select>

            <select
              value={level}
              onChange={(e) => setLevel(e.target.value)}
              className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="ALL">Mọi mức độ</option>
              <option value="Critical">Critical</option>
              <option value="Error">Error</option>
              <option value="Warning">Warning</option>
              <option value="Information">Information</option>
            </select>

            <Input
              value={eventIdFilter}
              onChange={(e) => setEventIdFilter(e.target.value)}
              placeholder="Event ID"
              className="w-28"
            />
            <Input
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              placeholder="Nguồn sự kiện"
              className="w-40"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canOperate && (
              <>
                <select
                  value={fetchGroup}
                  onChange={(e) => setFetchGroup(e.target.value)}
                  className="h-9 rounded-md border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="System">Lấy: System</option>
                  <option value="Application">Lấy: Application</option>
                  <option value="Windows Update">Lấy: Windows Update</option>
                  <option value="QuanLyPC Agent">Lấy: QuanLyPC Agent</option>
                </select>
                <Button size="sm" onClick={requestLogs} disabled={loading}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Đọc log từ PC
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => exportFile("csv")}
              disabled={filtered.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => exportFile("json")}
              disabled={filtered.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              JSON
            </Button>
          </div>
        </CardContent>
      </Card>

      {feedback && (
        <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300">
          {feedback}
        </div>
      )}

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Thời gian</th>
                <th className="px-4 py-2.5 font-semibold">Nhóm</th>
                <th className="px-4 py-2.5 font-semibold">Mức độ</th>
                <th className="px-4 py-2.5 font-semibold">Event ID</th>
                <th className="px-4 py-2.5 font-semibold">Nguồn</th>
                <th className="px-4 py-2.5 font-semibold">Nội dung</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Chưa có Event Log nào được tải theo yêu cầu. Hệ thống không
                    tự động đẩy toàn bộ Windows Event Log lên Supabase để tối ưu
                    gói Free và bảo mật.
                  </td>
                </tr>
              ) : (
                filtered.map((l) => (
                  <tr key={l.id}>
                    <td className="tabular-nums whitespace-nowrap px-4 py-2 text-slate-500">
                      {formatDateTimeVi(l.occurred_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2">{l.log_name}</td>
                    <td className="px-4 py-2">
                      <Badge
                        tone={
                          l.level === "Critical" || l.level === "Error"
                            ? "danger"
                            : l.level === "Warning"
                            ? "warning"
                            : "neutral"
                        }
                      >
                        {l.level}
                      </Badge>
                    </td>
                    <td className="tabular-nums px-4 py-2 font-mono">
                      {l.event_id}
                    </td>
                    <td className="px-4 py-2 font-medium">{l.source}</td>
                    <td className="max-w-md truncate px-4 py-2 text-slate-600 dark:text-slate-300">
                      {l.message}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
