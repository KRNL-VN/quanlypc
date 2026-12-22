import { createServerSupabase } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { DevicesClient } from "@/components/devices/devices-client";

export const dynamic = "force-dynamic";

export default async function DevicesPage() {
  const ctx = await requireAuthenticatedUser();
  const supabase = await createServerSupabase();

  const { data: devices } = await supabase
    .from("devices")
    .select(
      "id, hostname, custom_name, group_name, os_name, os_version, cpu_name, gpu_name, ram_total_mb, local_ip, agent_version, device_status(*)"
    )
    .eq("is_archived", false)
    .order("created_at", { ascending: false });

  return (
    <DevicesClient
      initialDevices={devices ?? []}
      canOperate={ctx.profile.role !== "viewer"}
    />
  );
}
