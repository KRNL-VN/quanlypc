"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCheck } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
} from "@/components/ui/primitives";
import { createClient } from "@/lib/supabase/client";
import { formatDateTimeVi } from "@/lib/utils";

interface AlertItem {
  id: string;
  device_id: string;
  rule_type: string;
  severity: "info" | "warning" | "critical";
  title: string;
  message: string;
  is_acknowledged: boolean;
  created_at: string;
  devices?:
    | { hostname: string; custom_name: string | null }
    | Array<{ hostname: string; custom_name: string | null }>
    | null;
}

export function AlertsClient({
  initialAlerts,
  canOperate,
}: {
  initialAlerts: AlertItem[];
  canOperate: boolean;
}) {
  const [alerts, setAlerts] = React.useState(initialAlerts);
  const [filter, setFilter] = React.useState<"UNREAD" | "ALL">("UNREAD");

  const visible = alerts.filter((a) =>
    filter === "UNREAD" ? !a.is_acknowledged : true
  );

  async function acknowledge(id: string) {
    const supabase = createClient();
    const { error } = await supabase
      .from("alerts")
      .update({
        is_acknowledged: true,
        acknowledged_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (!error) {
      setAlerts((prev) =>
        prev.map((a) => (a.id === id ? { ...a, is_acknowledged: true } : a))
      );
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Trung tâm cảnh báo (Notification Center)
          </h1>
          <p className="text-xs text-slate-500">
            Cảnh báo CPU, nhiệt độ GPU/CPU, RAM, ổ cứng, mất kết nối và sự kiện
            nghiêm trọng.
          </p>
        </div>

        <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900">
          <button
            onClick={() => setFilter("UNREAD")}
            className={`rounded px-3 py-1 text-xs font-medium ${
              filter === "UNREAD"
                ? "bg-blue-600 text-white"
                : "text-slate-600 dark:text-slate-400"
            }`}
          >
            Chưa xử lý ({alerts.filter((a) => !a.is_acknowledged).length})
          </button>
          <button
            onClick={() => setFilter("ALL")}
            className={`rounded px-3 py-1 text-xs font-medium ${
              filter === "ALL"
                ? "bg-blue-600 text-white"
                : "text-slate-600 dark:text-slate-400"
            }`}
          >
            Tất cả ({alerts.length})
          </button>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {visible.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Không có cảnh báo nào trong danh mục này.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {visible.map((a) => {
                const dev = Array.isArray(a.devices) ? a.devices[0] : a.devices;
                return (
                  <div
                    key={a.id}
                    className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge
                          tone={
                            a.severity === "critical"
                              ? "danger"
                              : a.severity === "warning"
                              ? "warning"
                              : "info"
                          }
                        >
                          {a.severity.toUpperCase()}
                        </Badge>
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {a.title}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {a.message}
                      </p>
                      <div className="text-[11px] text-slate-500">
                        Thiết bị:{" "}
                        <Link
                          href={`/devices/${a.device_id}/overview`}
                          className="font-medium text-blue-600 hover:underline dark:text-blue-400"
                        >
                          {dev?.custom_name || dev?.hostname || a.device_id}
                        </Link>{" "}
                        · {formatDateTimeVi(a.created_at)}
                      </div>
                    </div>

                    {canOperate && !a.is_acknowledged && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => acknowledge(a.id)}
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Đã xem
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
