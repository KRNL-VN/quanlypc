import { notFound } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { ProcessesClient } from "@/components/devices/processes-client";

export const dynamic = "force-dynamic";

export default async function DeviceProcessesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await requireAuthenticatedUser();
  const supabase = await createServerSupabase();

  const { data: status } = await supabase
    .from("device_status")
    .select("latest_processes, latest_processes_at")
    .eq("device_id", id)
    .maybeSingle();

  if (!status) notFound();

  return (
    <ProcessesClient
      deviceId={id}
      initialProcesses={Array.isArray(status.latest_processes) ? status.latest_processes : []}
      initialUpdatedAt={status.latest_processes_at}
      canOperate={ctx.profile.role !== "viewer"}
    />
  );
}
