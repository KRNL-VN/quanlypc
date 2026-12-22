import Link from "next/link";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Laptop,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/primitives";

const AGENT_VERSION = "1.0.2";

export default function DownloadCenterPage() {
  const repo =
    process.env.NEXT_PUBLIC_GITHUB_REPO || "your-username/quanlypc";
  const releaseBase = `https://github.com/${repo}/releases/latest/download`;
  const releasesPage = `https://github.com/${repo}/releases`;

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4 dark:bg-slate-950">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-600 text-white">
              <Laptop className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                Trung tâm tải xuống – QuanLyPC Agent
              </h1>
              <p className="text-xs text-slate-500">
                Ứng dụng Windows (.NET 10) kết nối PC với hệ thống QuanLyPC qua
                HTTPS, không cần mở port router.
              </p>
            </div>
          </div>
          <Link
            href="/dashboard"
            className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            Quay lại Bảng điều khiển →
          </Link>
        </div>

        {/* Download Cards */}
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Bộ cài đặt chuẩn (Khuyên dùng)</CardTitle>
              <Badge tone="success">v{AGENT_VERSION}</Badge>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <p className="text-slate-600 dark:text-slate-400">
                Bao gồm ứng dụng System Tray, tùy chọn tự khởi động cùng Windows
                (Windows Service / Startup) và trình gỡ cài đặt chuẩn Windows.
              </p>
              <a
                href={`${releaseBase}/QuanLyPC-Agent-Setup.exe`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
              >
                <Download className="h-4 w-4" />
                Tải QuanLyPC-Agent-Setup.exe
              </a>
              <div className="rounded bg-slate-100 p-2 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                SHA-256: Xem tệp <code>SHA256SUMS.txt</code> trong GitHub
                Release
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Phiên bản Portable (.zip)</CardTitle>
              <Badge tone="neutral">win-x64</Badge>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <p className="text-slate-600 dark:text-slate-400">
                Giải nén và chạy trực tiếp <code>QuanLyPC.Agent.exe</code> không
                cần cài đặt. Phù hợp để thử nghiệm nhanh.
              </p>
              <a
                href={`${releaseBase}/QuanLyPC-Agent-Portable-win-x64.zip`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <Download className="h-4 w-4" />
                Tải bản Portable (.zip)
              </a>
              <a
                href={releasesPage}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
              >
                Xem tất cả phiên bản & Release Notes trên GitHub
                <ExternalLink className="h-3 w-3" />
              </a>
            </CardContent>
          </Card>
        </div>

        {/* Guides */}
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                1. Cài đặt
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <p>Yêu cầu Windows 10/11 (64-bit) và .NET 10 Desktop Runtime.</p>
              <p>
                Chạy <code>QuanLyPC-Agent-Setup.exe</code> và làm theo trình
                hướng dẫn. Có thể kiểm tra SHA-256 bằng PowerShell:
              </p>
              <code className="block rounded bg-slate-100 p-2 text-[11px] dark:bg-slate-800">
                Get-FileHash QuanLyPC-Agent-Setup.exe -Algorithm SHA256
              </code>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-blue-600" />
                2. Liên kết PC
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <ol className="list-decimal space-y-1 pl-4">
                <li>Đăng nhập website QuanLyPC → Thiết bị PC → Thêm PC.</li>
                <li>Nhận mã liên kết dùng một lần (hiệu lực 5 phút).</li>
                <li>Mở QuanLyPC Agent trên Windows, dán URL máy chủ & mã liên kết.</li>
                <li>Token thiết bị được mã hóa an toàn bằng Windows DPAPI.</li>
              </ol>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Terminal className="h-4 w-4 text-amber-600" />
                3. Gỡ cài đặt
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <p>
                Bấm <strong>Ngắt liên kết</strong> trong QuanLyPC Agent (hoặc
                Thu hồi Token trên website).
              </p>
              <p>
                Mở <strong>Windows Settings → Apps → Installed apps</strong>,
                tìm <strong>QuanLyPC Agent</strong> và chọn <strong>Uninstall</strong>.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
