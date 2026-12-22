import { NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { getClientIp, writeAuditLog } from "@/lib/auth";

export async function POST(request: Request) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let scope: "local" | "global" = "local";
  try {
    const body = await request.json();
    if (body?.scope === "global") scope = "global";
  } catch {
    // default local
  }

  if (user) {
    await writeAuditLog({
      actorId: user.id,
      actorUsername: (user.user_metadata?.username as string) || null,
      action: scope === "global" ? "logout_all_devices" : "logout",
      category: "auth",
      status: "success",
      ipAddress: getClientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
  }

  await supabase.auth.signOut({ scope });
  return NextResponse.json({ ok: true });
}
