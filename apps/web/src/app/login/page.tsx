"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Laptop, Lock, ShieldCheck, User } from "lucide-react";
import { Button, Card, CardContent, Input } from "@/components/ui/primitives";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [mfaRequired, setMfaRequired] = React.useState(false);
  const [totpCode, setTotpCode] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pendingRedirect, setPendingRedirect] = React.useState("/dashboard");

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Đăng nhập thất bại.");
        return;
      }
      setPendingRedirect(data.redirectTo || "/dashboard");
      if (data.requiresMfa) {
        setMfaRequired(true);
        return;
      }
      router.push(data.redirectTo || "/dashboard");
      router.refresh();
    } catch {
      setError("Không thể kết nối máy chủ xác thực.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyMfa(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const supabase = createClient();
      const { data: factors, error: factorErr } =
        await supabase.auth.mfa.listFactors();
      if (factorErr || !factors?.totp?.length) {
        setError("Không tìm thấy yếu tố xác thực TOTP.");
        return;
      }
      const factorId = factors.totp[0].id;
      const { data: challenge, error: chErr } =
        await supabase.auth.mfa.challenge({ factorId });
      if (chErr || !challenge) {
        setError("Không thể khởi tạo phiên xác thực MFA.");
        return;
      }
      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code: totpCode.trim(),
      });
      if (verErr) {
        setError("Mã xác thực 6 chữ số không chính xác.");
        return;
      }
      router.push(pendingRedirect);
      router.refresh();
    } catch {
      setError("Lỗi xác thực MFA.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <Laptop className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            QuanLyPC
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Hệ thống quản lý & điều khiển máy tính Windows từ xa
          </p>
        </div>

        <Card>
          <CardContent className="p-6">
            {!mfaRequired ? (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Tên đăng nhập
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <Input
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Nhập username"
                      autoComplete="username"
                      required
                      className="pl-9"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Mật khẩu
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <Input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Nhập mật khẩu"
                      autoComplete="current-password"
                      required
                      className="pl-9"
                    />
                  </div>
                </div>

                {error && (
                  <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
                    {error}
                  </div>
                )}

                <Button
                  type="submit"
                  className="w-full"
                  disabled={loading}
                >
                  {loading ? "Đang xác thực..." : "Đăng nhập"}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleVerifyMfa} className="space-y-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <ShieldCheck className="h-5 w-5 text-blue-600" />
                  Xác thực hai lớp (MFA / TOTP)
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Nhập mã 6 chữ số từ ứng dụng Authenticator của bạn.
                </p>
                <Input
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="000000"
                  maxLength={6}
                  inputMode="numeric"
                  required
                  className="text-center font-mono text-lg tracking-widest"
                />
                {error && (
                  <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
                    {error}
                  </div>
                )}
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Đang kiểm tra..." : "Xác nhận mã MFA"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        <div className="mt-4 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Đăng ký công khai đã tắt</span>
          <Link
            href="/download"
            className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            <Download className="h-3.5 w-3.5" />
            Tải Windows Agent
          </Link>
        </div>
      </div>
    </div>
  );
}
