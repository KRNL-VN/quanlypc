import { requireAuthenticatedUser } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { AppShell } from "@/components/layout/app-shell";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await requireAuthenticatedUser();
  const supabase = await createServerSupabase();

  const { count: unreadAlerts } = await supabase
    .from("alerts")
    .select("*", { count: "exact", head: true })
    .eq("is_acknowledged", false);

  return (
    <AppShell
      username={ctx.profile.username}
      displayName={ctx.profile.display_name}
      role={ctx.profile.role}
      unreadAlerts={unreadAlerts ?? 0}
      passwordWarningDays={
        ctx.passwordStatus.warning ? ctx.passwordStatus.daysRemaining : null
      }
    >
      {children}
    </AppShell>
  );
}
