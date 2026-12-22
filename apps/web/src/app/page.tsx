import { redirect } from "next/navigation";
import { getCurrentUserContext } from "@/lib/auth";

export default async function HomePage() {
  const ctx = await getCurrentUserContext();
  if (!ctx) {
    redirect("/login");
  }
  if (ctx.passwordStatus.mustChange || ctx.profile.is_default_password) {
    redirect("/change-password");
  }
  redirect("/dashboard");
}
