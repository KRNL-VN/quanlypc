# Hướng dẫn Cài đặt & Triển khai Production – QuanLyPC

## 1. Thiết lập Supabase (Gói Free)

1. Tạo một project mới trên [Supabase](https://supabase.com/dashboard) (độc lập hoàn toàn với các dự án khác).
2. Vào **Authentication → Providers → Email**:
   - **Tắt** `Allow new users to sign up` (tắt đăng ký công khai).
3. Chạy lần lượt 3 file migration trong `supabase/migrations/` bằng Supabase SQL Editor hoặc Supabase CLI:
   - `202612220001_initial_schema.sql`
   - `202612220002_rls_policies.sql`
   - `202612220003_functions_and_retention.sql`
4. Lấy `Project URL`, `anon public key` và `service_role key` (chỉ lưu trên server!).

## 2. Khởi tạo tài khoản quản trị ban đầu (Bootstrap)

Không hardcode mật khẩu trong source code. Chạy script phía server từ máy quản trị:

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL="https://YOUR_PROJECT.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY="YOUR_SERVICE_ROLE_KEY"
$env:BOOTSTRAP_ADMIN_USERNAME="admin_quanlypc"
$env:BOOTSTRAP_ADMIN_PASSWORD="admin_quanlypc"
npm run bootstrap:admin
```

> **BẮT BUỘC BẢO MẬT:** Ngay sau khi đăng nhập lần đầu, hệ thống sẽ chuyển hướng tới `/change-password` để buộc đổi sang mật khẩu mạnh (≥ 10 ký tự gồm chữ hoa, chữ thường, số, ký tự đặc biệt). Không mở công khai website khi mật khẩu mặc định chưa được đổi.

## 3. Triển khai Website lên Vercel (Gói Hobby)

1. Tạo repository GitHub mới độc lập (ví dụ `quanlypc`) và push toàn bộ mã nguồn:
   ```powershell
   git add .
   git commit -m "feat: initial QuanLyPC platform and Windows Agent"
   git branch -M main
   git remote add origin https://github.com/<your-username>/quanlypc.git
   git push -u origin main
   ```
2. Vào [Vercel](https://vercel.com/new), import repository `quanlypc`.
3. Thiết lập **Root Directory**: `apps/web` (hoặc giữ root monorepo với Build Command `npm run build` và Output Directory `apps/web/.next`).
4. Khai báo các biến môi trường trong Vercel Project Settings:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (Server-only)
   - `NEXT_PUBLIC_APP_URL=https://quanlypc.vercel.app`
   - `NEXT_PUBLIC_GITHUB_REPO=<your-username>/quanlypc`
   - `ENFORCE_CHANGED_DEFAULT_PASSWORD=true`
5. Gán domain `quanlypc.vercel.app`.

## 4. Build & Phát hành `QuanLyPC-Agent-Setup.exe`

- **Tự động qua GitHub Actions (Khuyên dùng):** Tạo tag `v1.0.0` và push:
  ```powershell
  git tag v1.0.0
  git push origin v1.0.0
  ```
  Workflow `.github/workflows/release-agent.yml` sẽ tự động build trên `windows-latest` bằng `.NET 10 SDK`, đóng gói `QuanLyPC-Agent-Setup.exe` bằng Inno Setup, tạo bản Portable `.zip`, xuất `SHA256SUMS.txt` và phát hành lên GitHub Releases.
- **Thủ công trên máy Windows (cần .NET 10 SDK & Inno Setup 6):**
  ```powershell
  dotnet publish apps/windows-agent/src/QuanLyPC.Agent/QuanLyPC.Agent.csproj -c Release -r win-x64 --self-contained false -o apps/windows-agent/publish/win-x64
  iscc apps/windows-agent/installer/QuanLyPC-Agent.iss
  ```
