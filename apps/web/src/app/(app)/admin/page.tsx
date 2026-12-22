import { requireAuthenticatedUser } from "@/lib/auth";
import { createServiceRoleSupabase } from "@/lib/supabase/server";
import { AdminClient } from "@/components/admin/admin-client";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  await requireAuthenticatedUser({ requiredRoles: ["admin"] });
  const admin = createServiceRoleSupabase();

  const [{ data: users }, { data: usage }] = await Promise.all([
    admin
      .from("profiles")
      .select("id, username, display_name, role, is_active, is_default_password, last_login_at, created_at")
      .order("created_at", { ascending: true }),
    admin.rpc("get_system_resource_usage"),
  ]);

  return <AdminClient initialUsers={users ?? []} initialUsage={usage ?? null} />;
}
