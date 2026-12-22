import { NextResponse } from "next/server";
import { getCurrentUserContext, writeAuditLog } from "@/lib/auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";

export async function GET() {
  const ctx = await getCurrentUserContext();
  if (!ctx || ctx.profile.role !== "admin") {
    return NextResponse.json({ error: "Không có quyền truy cập." }, { status: 403 });
  }

  const admin = createServiceRoleSupabase();
  const { data, error } = await admin.rpc("get_system_resource_usage");

  if (error) {
    return NextResponse.json(
      { error: `Không thể đọc thống kê tài nguyên: ${error.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, usage: data });
}

export async function POST() {
  const ctx = await getCurrentUserContext();
  if (!ctx || ctx.profile.role !== "admin") {
    return NextResponse.json({ error: "Không có quyền thực hiện." }, { status: 403 });
  }

  const admin = createServiceRoleSupabase();
  await admin.rpc("rollup_device_metrics");
  const { data: cleanupResult, error } = await admin.rpc("cleanup_expired_data");

  if (error) {
    return NextResponse.json(
      { error: `Lỗi khi dọn dẹp dữ liệu: ${error.message}` },
      { status: 500 }
    );
  }

  await writeAuditLog({
    actorId: ctx.profile.id,
    actorUsername: ctx.profile.username,
    action: "manual_retention_cleanup",
    category: "admin",
    status: "success",
    details: cleanupResult ?? {},
  });

  return NextResponse.json({ ok: true, cleanup: cleanupResult });
}
