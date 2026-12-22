import { notFound } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { PerformanceClient } from "@/components/devices/performance-client";

export const dynamic = "force-dynamic";

export default async function DevicePerformancePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createServerSupabase();

  const [{ data: device }, { data: rawMetrics }, { data: aggregates }] =
    await Promise.all([
      supabase
        .from("devices")
        .select(
          "id, hostname, custom_name, cpu_cores, cpu_threads, ram_total_mb, gpu_vram_total_mb, has_battery, device_status(*)"
        )
        .eq("id", id)
        .maybeSingle(),
      supabase
        .from("device_metrics")
        .select("*")
        .eq("device_id", id)
        .gte("recorded_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
        .order("recorded_at", { ascending: true })
        .limit(600),
      supabase
        .from("metric_aggregates")
        .select("*")
        .eq("device_id", id)
        .gte("bucket_start", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString())
        .order("bucket_start", { ascending: true })
        .limit(800),
    ]);

  if (!device) notFound();

  const status = Array.isArray(device.device_status)
    ? device.device_status[0]
    : device.device_status;

  return (
    <PerformanceClient
      device={device}
      initialStatus={status ?? null}
      rawMetrics={rawMetrics ?? []}
      aggregates={aggregates ?? []}
    />
  );
}
