import { createServerSupabase } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { LogsClient } from "@/components/devices/logs-client";

export const dynamic = "force-dynamic";

export default async function DeviceLogsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await requireAuthenticatedUser();
  const supabase = await createServerSupabase();

  const { data: logs } = await supabase
    .from("system_logs")
    .select("*")
    .eq("device_id", id)
    .order("occurred_at", { ascending: false })
    .limit(200);

  return (
    <LogsClient
      deviceId={id}
      initialLogs={logs ?? []}
      canOperate={ctx.profile.role !== "viewer"}
    />
  );
}
