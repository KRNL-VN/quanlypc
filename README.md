# QuanLyPC – PC Management & Remote Control

Hệ thống quản lý, giám sát hiệu năng và điều khiển máy tính Windows từ xa qua website, tối ưu cho **Vercel Hobby** và **Supabase Free**, không cần mở port router.

## Cấu trúc Repository

```text
quanlypc/
  apps/
    web/                 # Next.js 15 + TypeScript + Tailwind CSS + Recharts + Supabase
    windows-agent/       # C# .NET 10 WPF + System Tray + WMI/PerfCounters/LHM + Inno Setup
  packages/
    shared/              # Chính sách bảo mật, tiện ích dùng chung
    protocol/            # Giao thức Agent <-> Server & Command Whitelist
  supabase/
    migrations/          # 16 bảng PostgreSQL + RLS + Rollup/Retention RPC
  scripts/
    bootstrap-admin.mjs  # Script server-side tạo tài khoản quản trị ban đầu
  docs/
    ARCHITECTURE.md      # Kiến trúc hệ thống & bảo mật
    UI_UX_RESEARCH.md    # Nghiên cứu giao diện
    FREE_TIER_ANALYSIS.md# Phân tích & tối ưu gói Free
    DEPLOYMENT_GUIDE.md  # Hướng dẫn triển khai Vercel + Supabase + GitHub Releases
  .github/workflows/     # CI Web & Build/Release QuanLyPC-Agent-Setup.exe
```

## Tài liệu chi tiết

- [Kiến trúc hệ thống](docs/ARCHITECTURE.md)
- [Nghiên cứu giao diện UI/UX](docs/UI_UX_RESEARCH.md)
- [Phân tích tối ưu gói Free](docs/FREE_TIER_ANALYSIS.md)
- [Hướng dẫn cài đặt & triển khai](docs/DEPLOYMENT_GUIDE.md)
