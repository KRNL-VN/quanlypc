import { requireAuthenticatedUser } from "@/lib/auth";
import { RemoteClient } from "@/components/devices/remote-client";

export const dynamic = "force-dynamic";

export default async function DeviceRemotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await requireAuthenticatedUser();
  return (
    <RemoteClient
      deviceId={id}
      canOperate={ctx.profile.role !== "viewer"}
    />
  );
}
