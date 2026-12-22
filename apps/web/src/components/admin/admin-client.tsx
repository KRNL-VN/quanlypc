"use client";

import * as React from "react";
import { Database, RefreshCw, ShieldAlert, UserPlus } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui/primitives";
import { formatDateTimeVi } from "@/lib/utils";

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  role: "admin" | "operator" | "viewer";
  is_active: boolean;
  is_default_password: boolean;
  last_login_at: string | null;
}

interface UsageStats {
  database_size_mb: number;
  database_limit_mb: number;
  device_count: number;
  online_device_count: number;
  raw_metrics_rows: number;
  aggregate_metrics_rows: number;
  commands_rows: number;
  system_logs_rows: number;
  audit_logs_rows: number;
}

export function AdminClient({
  initialUsers,
  initialUsage,
}: {
  initialUsers: UserRow[];
  initialUsage: UsageStats | null;
}) {
  const [users, setUsers] = React.useState(initialUsers);
  const [usage, setUsage] = React.useState(initialUsage);
  const [username, setUsername] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [role, setRole] = React.useState<"admin" | "operator" | "viewer">("operator");
  const [loading, setLoading] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);

  const dbPercent = usage
    ? Math.min(100, (usage.database_size_mb / usage.database_limit_mb) * 100)
    : 0;

  async function createUser(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, displayName, password, role }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMsg(data.error || "Không thể tạo người dùng.");
        return;
      }
      setUsers((prev) => [
        ...prev,
        {
          id: data.userId,
          username: data.username,
          display_name: displayName,
          role,
          is_active: true,
          is_default_password: false,
          last_login_at: null,
        },
      ]);
      setUsername("");
      setDisplayName("");
      setPassword("");
      setMsg(`Đã tạo tài khoản '${data.username}' thành công.`);
    } finally {
      setLoading(false);
    }
  }

  async function runMaintenance() {
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/usage", { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setMsg(
          `Đã tổng hợp & dọn dẹp dữ liệu hết hạn: xóa ${data.cleanup?.deleted_raw_metrics ?? 0} raw metrics, hết hạn ${data.cleanup?.expired_commands ?? 0} lệnh.`
        );
        const uRes = await fetch("/api/admin/usage");
        const uData = await uRes.json();
        if (uRes.ok) setUsage(uData.usage);
      } else {
        setMsg(data.error || "Không thể chạy dọn dẹp.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          Quản trị hệ thống & Giám sát Gói Free
        </h1>
        <p className="text-xs text-slate-500">
          Quản lý tài khoản RBAC (Admin / Operator / Viewer) và theo dõi mức sử
          dụng Supabase Free / Vercel Hobby.
        </p>
      </div>

      {/* Free-Tier Resource Monitor */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Database className="h-4 w-4 text-blue-600" />
            Giám sát tài nguyên Gói Free (Supabase 500 MB / Vercel Hobby)
          </CardTitle>
          <Button
            size="sm"
            variant="outline"
            onClick={runMaintenance}
            disabled={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Tổng hợp & Dọn dẹp ngay
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {usage ? (
            <>
              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span>Dung lượng Database PostgreSQL</span>
                  <span className="tabular-nums font-semibold">
                    {usage.database_size_mb} MB / {usage.database_limit_mb} MB (
                    {dbPercent.toFixed(1)}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      dbPercent >= 80
                        ? "bg-rose-600"
                        : dbPercent >= 60
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                    }`}
                    style={{ width: `${dbPercent}%` }}
                  />
                </div>
                {dbPercent >= 75 && (
                  <div className="mt-2 flex items-center gap-1.5 text-xs text-rose-600">
                    <ShieldAlert className="h-4 w-4" />
                    Cảnh báo: Dung lượng DB sắp chạm giới hạn 500 MB của Supabase
                    Free! Hãy chạy dọn dẹp dữ liệu cũ.
                  </div>
                )}
              </div>

              <div className="tabular-nums grid grid-cols-2 gap-3 text-xs sm:grid-cols-5">
                <div className="rounded-md bg-slate-50 p-3 dark:bg-slate-800/60">
                  <div className="text-slate-500">Số thiết bị</div>
                  <div className="mt-1 text-base font-bold">
                    {usage.device_count} ({usage.online_device_count} online)
                  </div>
                </div>
                <div className="rounded-md bg-slate-50 p-3 dark:bg-slate-800/60">
                  <div className="text-slate-500">Raw Metrics (24h)</div>
                  <div className="mt-1 text-base font-bold">
                    {usage.raw_metrics_rows.toLocaleString("vi-VN")}
                  </div>
                </div>
                <div className="rounded-md bg-slate-50 p-3 dark:bg-slate-800/60">
                  <div className="text-slate-500">Tổng hợp lịch sử</div>
                  <div className="mt-1 text-base font-bold">
                    {usage.aggregate_metrics_rows.toLocaleString("vi-VN")}
                  </div>
                </div>
                <div className="rounded-md bg-slate-50 p-3 dark:bg-slate-800/60">
                  <div className="text-slate-500">Lệnh điều khiển</div>
                  <div className="mt-1 text-base font-bold">
                    {usage.commands_rows.toLocaleString("vi-VN")}
                  </div>
                </div>
                <div className="rounded-md bg-slate-50 p-3 dark:bg-slate-800/60">
                  <div className="text-slate-500">Event & Audit Logs</div>
                  <div className="mt-1 text-base font-bold">
                    {(
                      usage.system_logs_rows + usage.audit_logs_rows
                    ).toLocaleString("vi-VN")}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">
              Chưa đọc được số liệu sử dụng database.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Create User + User Table */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-blue-600" />
              Thêm người dùng mới
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={createUser} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium">Username</label>
                <Input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="vd: operator_it"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Tên hiển thị</label>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Nguyễn Văn A"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">
                  Mật khẩu tạm (tối thiểu 10 ký tự mạnh)
                </label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Vai trò</label>
                <select
                  value={role}
                  onChange={(e) =>
                    setRole(e.target.value as "admin" | "operator" | "viewer")
                  }
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="operator">Operator (Quản lý PC được cấp)</option>
                  <option value="viewer">Viewer (Chỉ xem)</option>
                  <option value="admin">Admin (Toàn quyền)</option>
                </select>
              </div>
              <Button type="submit" disabled={loading} className="w-full">
                Tạo tài khoản
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Danh sách tài khoản ({users.length})</CardTitle>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Username</th>
                  <th className="px-4 py-2.5 font-semibold">Vai trò</th>
                  <th className="px-4 py-2.5 font-semibold">Trạng thái</th>
                  <th className="px-4 py-2.5 font-semibold">Đăng nhập cuối</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold">{u.username}</div>
                      <div className="text-[11px] text-slate-500">
                        {u.display_name}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 uppercase">
                      <Badge tone={u.role === "admin" ? "info" : "neutral"}>
                        {u.role}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      {u.is_default_password ? (
                        <Badge tone="danger">Chưa đổi MK mặc định</Badge>
                      ) : u.is_active ? (
                        <Badge tone="success">Hoạt động</Badge>
                      ) : (
                        <Badge tone="neutral">Vô hiệu hóa</Badge>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {formatDateTimeVi(u.last_login_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {msg && (
        <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300">
          {msg}
        </div>
      )}
    </div>
  );
}
