import { NextResponse } from "next/server";
import { checkDeviceAccess, getCurrentUserContext } from "@/lib/auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";
import { HIGH_FREQ_WINDOW_SECONDS } from "@quanlypc/shared";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getCurrentUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Chưa đăng nhập." }, { status: 401 });
  }

  const { id: deviceId } = await context.params;
  const canView = await checkDeviceAccess(
    ctx.profile.id,
    ctx.profile.role,
    deviceId,
    false
  );
  if (!canView) {
    return NextResponse.json({ error: "Không có quyền truy cập." }, { status: 403 });
  }

  const until = new Date(
    Date.now() + HIGH_FREQ_WINDOW_SECONDS * 1000
  ).toISOString();

  const admin = createServiceRoleSupabase();
  await admin
    .from("device_status")
    .update({ high_freq_until: until })
    .eq("device_id", deviceId);

  return NextResponse.json({ ok: true, highFreqUntil: until });
}
