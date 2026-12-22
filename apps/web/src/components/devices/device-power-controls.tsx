"use client";

import * as React from "react";
import {
  Ban,
  Lock,
  Moon,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Wifi,
} from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
} from "@/components/ui/primitives";
import type { CommandType } from "@quanlypc/protocol";

interface ActionItem {
  type: CommandType;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  confirm: boolean;
  danger?: boolean;
}

const ACTIONS: ActionItem[] = [
  {
    type: "lock_screen",
    label: "Khóa màn hình",
    description: "Khóa phiên làm việc Windows hiện tại ngay lập tức.",
    icon: Lock,
    confirm: true,
    danger: false,
  },
  {
    type: "sleep",
    label: "Chế độ ngủ (Sleep)",
    description: "Đưa máy tính vào trạng thái Sleep.",
    icon: Moon,
    confirm: true,
    danger: false,
  },
  {
    type: "hibernate",
    label: "Ngủ đông (Hibernate)",
    description: "Đưa máy tính vào trạng thái Hibernate (nếu phần cứng hỗ trợ).",
    icon: Save,
    confirm: true,
    danger: false,
  },
  {
    type: "restart",
    label: "Khởi động lại",
    description: "Khởi động lại máy tính Windows (trễ an toàn 15 giây).",
    icon: RotateCcw,
    confirm: true,
    danger: true,
  },
  {
    type: "shutdown",
    label: "Tắt máy (Shutdown)",
    description: "Tắt nguồn máy tính Windows (trễ an toàn 15 giây).",
    icon: Power,
    confirm: true,
    danger: true,
  },
  {
    type: "cancel_shutdown",
    label: "Hủy lệnh tắt máy",
    description: "Hủy bỏ lệnh tắt máy / khởi động lại đang chờ.",
    icon: Ban,
    confirm: false,
  },
  {
    type: "ping",
    label: "Kiểm tra kết nối",
    description: "Gửi gói ping xác nhận Agent phản hồi.",
    icon: Wifi,
    confirm: false,
  },
  {
    type: "sync_now",
    label: "Đồng bộ dữ liệu ngay",
    description: "Yêu cầu Agent gửi lại toàn bộ thông số phần cứng & hiệu năng.",
    icon: RefreshCw,
    confirm: false,
  },
  {
    type: "restart_agent",
    label: "Khởi động lại Agent",
    description: "Khởi động lại tiến trình QuanLyPC Agent an toàn.",
    icon: RefreshCw,
    confirm: true,
    danger: false,
  },
];

export function DevicePowerControls({
  deviceId,
  deviceName,
  online,
  canOperate,
  wolConfigured,
}: {
  deviceId: string;
  deviceName: string;
  online: boolean;
  canOperate: boolean;
  wolConfigured: boolean;
}) {
  const [pendingAction, setPendingAction] = React.useState<ActionItem | null>(
    null
  );
  const [loading, setLoading] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  async function executeCommand(action: ActionItem) {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/devices/${deviceId}/commands`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commandType: action.type,
          payload:
            action.type === "shutdown" || action.type === "restart"
              ? { delaySeconds: 15 }
              : {},
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ tone: "err", text: data.error || "Không thể gửi lệnh." });
      } else {
        setFeedback({
          tone: "ok",
          text: `Đã đưa lệnh "${action.label}" vào hàng đợi (ID: ${String(data.commandId).slice(0, 8)}).`,
        });
      }
    } catch {
      setFeedback({ tone: "err", text: "Lỗi kết nối máy chủ." });
    } finally {
      setLoading(false);
      setPendingAction(null);
    }
  }

  async function triggerWol() {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/devices/${deviceId}/wol`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({
          tone: "err",
          text: data.error || "Wake-on-LAN chưa khả dụng.",
        });
      } else {
        setFeedback({ tone: "ok", text: data.message });
      }
    } catch {
      setFeedback({ tone: "err", text: "Lỗi kết nối máy chủ." });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Điều khiển nguồn & Agent</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {!canOperate && (
          <p className="rounded-md bg-slate-50 p-2.5 text-xs text-slate-500 dark:bg-slate-800/60">
            Tài khoản Viewer chỉ có quyền xem, không thể gửi lệnh điều khiển.
          </p>
        )}

        {!online && (
          <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              PC đang ngoại tuyến
            </div>
            <Button
              size="sm"
              className="w-full"
              disabled={!canOperate || !wolConfigured || loading}
              onClick={triggerWol}
            >
              <Radio className="h-3.5 w-3.5" />
              Đánh thức qua LAN (Wake-on-LAN)
            </Button>
            {!wolConfigured && (
              <p className="text-[11px] text-slate-500">
                Wake-on-LAN chưa khả dụng (cần MAC và PC Relay cùng mạng LAN tại
                tab Cài đặt & WoL).
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2">
          {ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <Button
                key={action.type}
                size="sm"
                variant={action.danger ? "danger" : "outline"}
                className="justify-start"
                disabled={!canOperate || !online || loading}
                onClick={() =>
                  action.confirm
                    ? setPendingAction(action)
                    : executeCommand(action)
                }
              >
                <Icon className="h-3.5 w-3.5" />
                {action.label}
              </Button>
            );
          })}
        </div>

        {feedback && (
          <div
            className={`rounded-md px-3 py-2 text-xs ${
              feedback.tone === "ok"
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
            }`}
          >
            {feedback.text}
          </div>
        )}

        <ConfirmDialog
          open={Boolean(pendingAction)}
          title={`Xác nhận: ${pendingAction?.label ?? ""}`}
          description={`Bạn có chắc chắn muốn thực hiện "${pendingAction?.label}" trên máy tính "${deviceName}"? ${pendingAction?.description ?? ""}`}
          confirmLabel={pendingAction?.label}
          danger={pendingAction?.danger ?? false}
          loading={loading}
          onConfirm={() => pendingAction && executeCommand(pendingAction)}
          onCancel={() => setPendingAction(null)}
        />
      </CardContent>
    </Card>
  );
}
