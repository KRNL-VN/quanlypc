"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound, LogOut, ShieldCheck } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui/primitives";
import { createClient } from "@/lib/supabase/client";

export default function SecuritySettingsPage() {
  const router = useRouter();
  const [mfaFactors, setMfaFactors] = React.useState<
    Array<{ id: string; friendly_name?: string; status: string }>
  >([]);
  const [enrollData, setEnrollData] = React.useState<{
    factorId: string;
    qrCode: string;
    secret: string;
  } | null>(null);
  const [totpCode, setTotpCode] = React.useState("");
  const [msg, setMsg] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  const loadFactors = React.useCallback(async () => {
    try {
      const supabase = createClient();
      const { data } = await supabase.auth.mfa.listFactors();
      setMfaFactors(data?.totp ?? []);
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    loadFactors();
  }, [loadFactors]);

  async function startMfaEnroll() {
    setLoading(true);
    setMsg(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "QuanLyPC Authenticator",
      });
      if (error || !data) {
        setMsg(error?.message || "Không thể khởi tạo MFA.");
        return;
      }
      setEnrollData({
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
      });
    } finally {
      setLoading(false);
    }
  }

  async function verifyEnroll(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollData) return;
    setLoading(true);
    setMsg(null);
    try {
      const supabase = createClient();
      const { data: challenge, error: chErr } =
        await supabase.auth.mfa.challenge({ factorId: enrollData.factorId });
      if (chErr || !challenge) {
        setMsg("Không thể tạo challenge MFA.");
        return;
      }
      const { error: verErr } = await supabase.auth.mfa.verify({
        factorId: enrollData.factorId,
        challengeId: challenge.id,
        code: totpCode.trim(),
      });
      if (verErr) {
        setMsg("Mã 6 chữ số không chính xác.");
        return;
      }
      setEnrollData(null);
      setTotpCode("");
      setMsg("Đã kích hoạt bảo mật hai lớp (MFA/TOTP) thành công.");
      await loadFactors();
    } finally {
      setLoading(false);
    }
  }

  async function logoutAllDevices() {
    setLoading(true);
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "global" }),
    });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          Bảo mật tài khoản & MFA/TOTP
        </h1>
        <p className="text-xs text-slate-500">
          Quản lý mật khẩu định kỳ 180 ngày, xác thực hai lớp (TOTP) và phiên
          đăng nhập.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-blue-600" />
              Mật khẩu & Phiên đăng nhập
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <p className="text-slate-600 dark:text-slate-400">
              Hệ thống áp dụng chính sách bắt buộc đổi mật khẩu định kỳ mỗi{" "}
              <strong>180 ngày</strong> và cảnh báo trước <strong>15 ngày</strong>.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/change-password"
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-3.5 text-sm font-medium text-white hover:bg-blue-700"
              >
                Đổi mật khẩu
              </Link>
              <Button
                variant="danger"
                onClick={logoutAllDevices}
                disabled={loading}
              >
                <LogOut className="h-4 w-4" />
                Đăng xuất khỏi tất cả thiết bị
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Xác thực hai lớp (MFA / TOTP)
            </CardTitle>
            <Badge tone={mfaFactors.length > 0 ? "success" : "warning"}>
              {mfaFactors.length > 0 ? "Đã bật" : "Chưa bật"}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            {mfaFactors.length > 0 ? (
              <p className="text-slate-600 dark:text-slate-300">
                Tài khoản đã được bảo vệ bằng ứng dụng Authenticator (TOTP).
              </p>
            ) : enrollData ? (
              <form onSubmit={verifyEnroll} className="space-y-3">
                <p className="text-slate-600 dark:text-slate-300">
                  Quét mã QR bằng Google Authenticator / Microsoft Authenticator
                  hoặc nhập khóa thủ công:
                </p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={enrollData.qrCode}
                  alt="TOTP QR Code"
                  className="mx-auto h-40 w-40 rounded border bg-white p-2"
                />
                <div className="rounded bg-slate-100 p-2 text-center font-mono text-[11px] dark:bg-slate-800">
                  {enrollData.secret}
                </div>
                <Input
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="Nhập mã 6 chữ số để xác nhận"
                  maxLength={6}
                  required
                />
                <Button type="submit" disabled={loading} className="w-full">
                  Xác nhận kích hoạt MFA
                </Button>
              </form>
            ) : (
              <Button onClick={startMfaEnroll} disabled={loading}>
                Thiết lập MFA / TOTP
              </Button>
            )}

            {msg && (
              <div className="rounded-md bg-blue-50 px-3 py-2 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                {msg}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
