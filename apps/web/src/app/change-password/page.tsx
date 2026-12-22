"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, KeyRound, XCircle } from "lucide-react";
import { Button, Card, CardContent, Input } from "@/components/ui/primitives";
import { validatePasswordStrength } from "@quanlypc/shared";

export default function ChangePasswordPage() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const checks = [
    { label: "Ít nhất 10 ký tự", ok: newPassword.length >= 10 },
    { label: "Ít nhất 1 chữ in hoa (A-Z)", ok: /[A-Z]/.test(newPassword) },
    { label: "Ít nhất 1 chữ thường (a-z)", ok: /[a-z]/.test(newPassword) },
    { label: "Ít nhất 1 chữ số (0-9)", ok: /[0-9]/.test(newPassword) },
    { label: "Ít nhất 1 ký tự đặc biệt", ok: /[^A-Za-z0-9]/.test(newPassword) },
    {
      label: "Mật khẩu xác nhận khớp",
      ok: newPassword.length > 0 && newPassword === confirmPassword,
    },
  ];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (newPassword !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp.");
      return;
    }

    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
      setError(strength.errors.join(" "));
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Không thể đổi mật khẩu.");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Không thể kết nối máy chủ.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
      <div className="w-full max-w-md">
        <Card>
          <CardContent className="p-6">
            <div className="mb-4 flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-base font-bold text-slate-900 dark:text-white">
                  Đổi mật khẩu bắt buộc
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Chính sách bảo mật: đổi lần đầu và định kỳ mỗi 180 ngày.
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Mật khẩu hiện tại
                </label>
                <Input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Mật khẩu mới
                </label>
                <Input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Xác nhận mật khẩu mới
                </label>
                <Input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1 rounded-md bg-slate-50 p-3 dark:bg-slate-800/60">
                {checks.map((c) => (
                  <div
                    key={c.label}
                    className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300"
                  >
                    {c.ok ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span>{c.label}</span>
                  </div>
                ))}
              </div>

              {error && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
                  {error}
                </div>
              )}

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? "Đang cập nhật..." : "Cập nhật mật khẩu & Tiếp tục"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
