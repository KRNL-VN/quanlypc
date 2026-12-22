# Kiến trúc Hệ thống – QuanLyPC

## 1. Tổng quan luồng dữ liệu

```text
┌─────────────────────────────────────┐
│       Windows PC (Client)           │
│  ┌───────────────────────────────┐  │
│  │ QuanLyPC Agent (.NET 10)      │  │
│  │ - WPF Tray UI + Background    │  │
│  │ - WMI / PerfCounters / LHM    │  │
│  │ - DPAPI Encrypted Token       │  │
│  │ - Command Executor (Whitelist)│  │
│  │ - WoL LAN Relay / WebRTC Peer │  │
│  └──────────────┬────────────────┘  │
└─────────────────┼───────────────────┘
                  │ Outbound HTTPS (TLS)
                  │ Bearer <DeviceToken> + X-Device-Id
                  ▼
┌─────────────────────────────────────┐
│   Next.js App Router (Vercel Hobby) │
│  - Auth Middleware (Username, MFA,  │
│    180-day Password Policy)         │
│  - Agent API (/api/agent/*)         │
│  - Admin & Command APIs             │
│  - WebRTC Signaling API             │
└─────────────────┬───────────────────┘
                  │ PostgREST / Auth / Service Role (Server-only)
                  ▼
┌─────────────────────────────────────┐
│     Supabase (PostgreSQL + Auth     │
│          + Realtime)                │
│  - Strict RLS on all tables         │
│  - Metric rollups & TTL cleanup     │
│  - Realtime broadcasts to browsers  │
└─────────────────┬───────────────────┘
                  │ WebSocket (Supabase Realtime)
                  ▼
┌─────────────────────────────────────┐
│     Trình duyệt Quản trị viên       │
│  - Dashboard / Performance / Logs   │
│  - Process Manager / Power Control  │
│  - WebRTC P2P Remote Viewer         │
└─────────────────────────────────────┘
```

## 2. Nguyên tắc bảo mật cốt lõi

1. **Không mở port router, không lưu Service Role Key ở Client/Agent**:
   - Windows Agent chỉ giao tiếp qua HTTPS chủ động ra ngoài tới `/api/agent/*` trên Next.js.
   - Service Role Key chỉ tồn tại trong biến môi trường server-side của Vercel (`SUPABASE_SERVICE_ROLE_KEY`) và script bootstrap.
2. **Xác thực thiết bị độc lập (Zero-trust per device)**:
   - Mã ghép nối (`pairing_codes`) có hiệu lực 5 phút, dùng 1 lần, giới hạn 5 lần thử sai, lưu dưới dạng SHA-256 hash.
   - Sau khi ghép nối, thiết bị nhận `device_token` 256-bit ngẫu nhiên. Database chỉ lưu `SHA-256(device_token)` trong `device_credentials`.
   - Agent mã hóa token bằng Windows DPAPI (`ProtectedData`).
   - Có thể thu hồi token ngay lập tức từ website (`revoked_at`).
   - Token của PC A chỉ đọc/ghi dữ liệu của chính PC A.
3. **Kiểm soát tài khoản & Chính sách mật khẩu**:
   - Tài khoản khởi tạo `admin_quanlypc` được tạo bằng script `scripts/bootstrap-admin.mjs`, không hardcode trong ứng dụng.
   - Bắt buộc đổi mật khẩu ở lần đăng nhập đầu tiên (`must_change_password = true`) và định kỳ mỗi 180 ngày (`password_changed_at`).
   - Cảnh báo trước 15 ngày khi sắp hết hạn mật khẩu.
   - Bảo vệ môi trường production: nếu biến `ENFORCE_CHANGED_DEFAULT_PASSWORD=true` và tài khoản admin vẫn giữ mật khẩu mặc định, hệ thống khóa truy cập dashboard và chỉ cho phép `/change-password`.
   - Giới hạn đăng nhập sai (`login_attempts`), hỗ trợ MFA/TOTP, tắt đăng ký công khai, phân quyền RBAC (`admin`, `operator`, `viewer`) kết hợp `device_permissions` và PostgreSQL RLS.
4. **Danh sách lệnh an toàn (Command Whitelist)**:
   - Tuyệt đối KHÔNG hỗ trợ thực thi PowerShell/CMD/script tùy ý.
   - Chỉ chấp nhận các loại lệnh cố định: `shutdown`, `restart`, `sleep`, `hibernate`, `lock_screen`, `cancel_shutdown`, `ping`, `sync_now`, `restart_agent`, `list_processes`, `kill_process`, `fetch_event_logs`, `wol_relay`.
   - Mỗi lệnh có `idempotency_key` (chống thực thi lặp), `expires_at` (chống lệnh cũ chạy muộn khi máy bật lại) và ghi đầy đủ vào `audit_logs`.
   - `kill_process` có danh sách chặn cứng (hard-blocklist) cho các tiến trình hệ thống trọng yếu (`System`, `csrss`, `lsass`, `wininit`, `winlogon`, `services`, `smss`, `svchost`, `QuanLyPC.Agent`).

## 3. Kiến trúc Wake-on-LAN (WoL)

- Vercel chạy trên đám mây công cộng nên **không thể gửi UDP broadcast Magic Packet trực tiếp vào mạng LAN** của người dùng.
- QuanLyPC lưu `mac_address`, `network_adapter`, `wol_supported`, `lan_subnet` và `wol_relay_device_id` (một PC khác đang online trong cùng mạng LAN và có quyền relay).
- Khi người dùng bấm **Đánh thức (Wake-on-LAN)** cho PC đang tắt, server đẩy lệnh `wol_relay` chứa MAC đích vào hàng đợi của PC Relay. Agent trên PC Relay gửi gói UDP Magic Packet (`6x 0xFF` + `16x MAC`) tới địa chỉ broadcast LAN (`255.255.255.255:9` và subnet broadcast).
- Nếu không có PC Relay online cùng mạng, giao diện hiển thị rõ trạng thái **Wake-on-LAN chưa khả dụng** kèm hướng dẫn cấu hình BIOS/UEFI và NIC.

## 4. Kiến trúc Remote Desktop (WebRTC)

- **Signaling**: Đi qua bảng `remote_sessions` + Supabase Realtime (chỉ trao đổi SDP Offer/Answer, ICE candidates và trạng thái phiên).
- **Media & Input**: Truyền trực tiếp P2P qua WebRTC DataChannel / MediaTrack (KHÔNG lưu hoặc truyền khung hình qua Supabase Database).
- **Bảo mật phiên**:
  - Token phiên ngắn hạn, tự động hết hạn.
  - Bắt buộc hiển thị thanh trạng thái nổi trên màn hình PC đang bị điều khiển với nút **Ngắt kết nối ngay**.
  - Không ghi log phím bấm (no keylogger), không có chế độ ẩn.
  - Hỗ trợ chế độ Chỉ xem (View-only), chọn màn hình (multi-monitor), chỉnh chất lượng và hiển thị độ trễ.
- **Giới hạn mạng**: WebRTC P2P hoạt động tốt với STUN miễn phí trong đa số mạng NAT thông thường; với mạng Symmetric NAT / tường lửa doanh nghiệp chặn UDP, cần máy chủ TURN riêng (có phát sinh chi phí băng thông) — hệ thống sẽ thông báo rõ trạng thái này cho người dùng.
