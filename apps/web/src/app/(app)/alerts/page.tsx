import { createServerSupabase } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/lib/auth";
import { AlertsClient } from "@/components/alerts/alerts-client";

export const dynamic = "force-dynamic";

export default async function AlertsPage() {
  const ctx = await requireAuthenticatedUser();
  const supabase = await createServerSupabase();

  const { data: alerts } = await supabase
    .from("alerts")
    .select("*, devices(hostname, custom_name)")
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <AlertsClient
      initialAlerts={alerts ?? []}
      canOperate={ctx.profile.role !== "viewer"}
    />
  );
}
