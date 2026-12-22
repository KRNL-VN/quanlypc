# Báo cáo Kiểm thử & Bàn giao – QuanLyPC

## 1. Kết quả kiểm thử tự động đã thực hiện cục bộ

| Hạng mục | Lệnh chạy | Kết quả |
| :--- | :--- | :--- |
| TypeScript Typecheck (`apps/web`, `packages/*`) | `npm run typecheck` | **ĐẠT (0 lỗi)** |
| Unit Tests (Bảo mật mật khẩu 180 ngày, Pairing Code, Device Token SHA-256, Command Whitelist, Protected Processes, Online/Offline) | `npm run test` (`vitest run`) | **ĐẠT (8/8 tests)** |
| Production Build Next.js (16 trang + 14 API routes + Middleware) | `npm run build` | **ĐẠT (18/18 static/dynamic routes compiled)** |
| Build cục bộ C# Windows Agent (`dotnet publish`) | Chưa chạy cục bộ | **Chưa chạy do máy cục bộ chỉ có .NET 10 Runtime, chưa cài .NET 10 SDK & Inno Setup** — Đã cấu hình sẵn GitHub Actions `.github/workflows/release-agent.yml` để build tự động trên `windows-latest` |

## 2. Danh sách tính năng đã hoàn thành trong mã nguồn

### Bảo mật & Xác thực
- [x] Đăng nhập bằng `username`, tắt đăng ký công khai.
- [x] Script bootstrap tài khoản quản trị `scripts/bootstrap-admin.mjs` (không hardcode mật khẩu trong source code).
- [x] Bắt buộc đổi mật khẩu lần đầu và định kỳ mỗi 180 ngày; cảnh báo trước 15 ngày.
- [x] Hỗ trợ MFA/TOTP (Supabase Auth MFA enroll/challenge/verify).
- [x] Giới hạn đăng nhập sai (`login_attempts`: khóa 15 phút sau 5 lần sai).
- [x] Đăng xuất cục bộ và đăng xuất khỏi tất cả thiết bị (`scope: 'global'`).
- [x] Phân quyền RBAC (`admin`, `operator`, `viewer`) + `device_permissions` + PostgreSQL RLS trên toàn bộ 16 bảng.
- [x] Mã liên kết 1 lần (hết hạn 5 phút, tối đa 5 lần thử, lưu hash SHA-256) và Device Token riêng từng PC (lưu hash SHA-256, mã hóa DPAPI trên Windows, hỗ trợ thu hồi tức thì).

### Dashboard & Giám sát phần cứng
- [x] Toàn bộ 16 trang theo cấu trúc yêu cầu (`/login`, `/change-password`, `/dashboard`, `/devices`, `/devices/[id]/{overview,performance,processes,logs,remote,settings}`, `/alerts`, `/activity`, `/settings`, `/settings/security`, `/admin`, `/download`).
- [x] Giao diện 100% tiếng Việt, Light Mode / Dark Mode / System Theme, responsive desktop/tablet/mobile, không dùng dữ liệu giả (hiển thị `N/A` khi thiếu cảm biến).
- [x] Biểu đồ lịch sử hiệu năng Recharts (`5m`, `1h`, `24h`, `7d`, `30d`), cập nhật thời gian thực qua Supabase Realtime và chế độ tần suất cao động (`high_freq_until`).

### Điều khiển từ xa, Process, Event Log, WoL & Free-Tier Monitor
- [x] Danh sách lệnh whitelist an toàn (Shutdown, Restart, Sleep, Hibernate, Lock Screen, Cancel Shutdown, Ping, Sync Now, Restart Agent), hộp thoại xác nhận, idempotency key chống chạy lặp, TTL chống lệnh cũ, audit log đầy đủ. Tuyệt đối không cho thực thi PowerShell/CMD tùy ý.
- [x] Process Manager theo nhu cầu (tìm kiếm, sắp xếp, chặn kết thúc tiến trình hệ thống & Agent).
- [x] Windows Event Log theo nhu cầu (`System`, `Application`, `Windows Update`, `QuanLyPC Agent`), lọc mức độ/Event ID/Nguồn, xuất CSV & JSON.
- [x] Wake-on-LAN qua PC Relay cùng mạng LAN (UDP Magic Packet) kèm hướng dẫn BIOS/NIC.
- [x] Trang `/admin` theo dõi dung lượng DB (MB / 500 MB Supabase Free), số bản ghi và nút chạy rollup/dọn dẹp dữ liệu hết hạn.
- [x] Trang `/download` liên kết tới GitHub Releases + hướng dẫn cài đặt, liên kết, gỡ cài đặt và kiểm tra SHA-256.

## 3. Hạng mục cần môi trường thực tế / giai đoạn tiếp theo

- [ ] **Kết nối dự án Supabase & Triển khai Vercel production**: Cần thông tin tài khoản/khóa Supabase, GitHub repo và Vercel của bạn để đẩy migration, chạy `npm run bootstrap:admin` và deploy lên `https://quanlypc.vercel.app`.
- [ ] **Build & kiểm thử thực tế file `QuanLyPC-Agent-Setup.exe`**: Cần cài `.NET 10 SDK` + `Inno Setup 6` trên máy cục bộ hoặc đẩy tag `v1.0.0` lên GitHub để workflow `.github/workflows/release-agent.yml` biên dịch và phát hành bộ cài.
- [ ] **Hoàn thiện luồng truyền hình ảnh WebRTC Media Stream phía Windows Agent**: Phần signaling Supabase Realtime, giao diện WebRTC Viewer trên web và thanh thông báo/nút ngắt phiên trên Windows Agent (`RemoteBannerWindow`) đã sẵn sàng; phần mã hóa video DXGI Desktop Duplication + SIPSorcery/libwebrtc peer phía C# cần được tích hợp và kiểm thử thực tế trên hai máy (bao gồm kiểm thử STUN/TURN) trước khi tuyên bố hoàn thiện 100%.
- [ ] **Kiểm thử End-to-End thực tế**: Sau khi có Supabase + Vercel + EXE, cần chạy đủ kịch bản kiểm thử thực tế (mất mạng & kết nối lại, thu hồi token, Wake-on-LAN trong LAN, phân quyền Operator/Viewer).
