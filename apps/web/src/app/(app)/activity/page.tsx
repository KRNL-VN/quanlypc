import { createServerSupabase } from "@/lib/supabase/server";
import { Badge, Card } from "@/components/ui/primitives";
import { formatDateTimeVi } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  const supabase = await createServerSupabase();
  const { data: logs } = await supabase
    .from("audit_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(150);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          Nhật ký hoạt động & Kiểm toán (Audit Log)
        </h1>
        <p className="text-xs text-slate-500">
          Ghi nhận toàn bộ đăng nhập, thay đổi bảo mật, ghép nối thiết bị và
          lệnh điều khiển từ xa.
        </p>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Thời gian</th>
                <th className="px-4 py-2.5 font-semibold">Người thực hiện</th>
                <th className="px-4 py-2.5 font-semibold">Nhóm</th>
                <th className="px-4 py-2.5 font-semibold">Hành động</th>
                <th className="px-4 py-2.5 font-semibold">Trạng thái</th>
                <th className="px-4 py-2.5 font-semibold">Địa chỉ IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {!logs || logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Chưa có bản ghi kiểm toán nào.
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.id}>
                    <td className="tabular-nums whitespace-nowrap px-4 py-2 text-slate-500">
                      {formatDateTimeVi(l.created_at)}
                    </td>
                    <td className="px-4 py-2 font-medium">
                      {l.actor_username || "Hệ thống"}
                    </td>
                    <td className="px-4 py-2 uppercase text-[11px] text-slate-500">
                      {l.category}
                    </td>
                    <td className="px-4 py-2 font-mono">{l.action}</td>
                    <td className="px-4 py-2">
                      <Badge
                        tone={
                          l.status === "success"
                            ? "success"
                            : l.status === "blocked"
                            ? "warning"
                            : "danger"
                        }
                      >
                        {l.status}
                      </Badge>
                    </td>
                    <td className="tabular-nums px-4 py-2 text-slate-500">
                      {l.ip_address || "N/A"}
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
