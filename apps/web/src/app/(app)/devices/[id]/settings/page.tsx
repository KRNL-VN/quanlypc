import { notFound } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { DeviceSettingsClient } from "@/components/devices/device-settings-client";

export const dynamic = "force-dynamic";

export default async function DeviceSettingsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await requireAuthenticatedUser();
  const supabase = await createServerSupabase();

  const [{ data: device }, { data: alertRule }, { data: allDevices }] =
    await Promise.all([
      supabase.from("devices").select("*").eq("id", id).maybeSingle(),
      supabase.from("alert_rules").select("*").eq("device_id", id).maybeSingle(),
      supabase
        .from("devices")
        .select("id, hostname, custom_name, local_ip")
        .neq("id", id)
        .eq("is_archived", false),
    ]);

  if (!device) notFound();

  return (
    <DeviceSettingsClient
      device={device}
      alertRule={alertRule}
      relayCandidates={allDevices ?? []}
      canOperate={ctx.profile.role !== "viewer"}
    />
  );
}
