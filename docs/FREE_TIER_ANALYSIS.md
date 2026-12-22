# Phân tích & Tối ưu Gói Miễn phí (Vercel Hobby & Supabase Free)

## 1. Hạn mức chính thức hiện hành (đã kiểm tra tài liệu chính thức)

### Vercel Hobby
- **Function Invocations**: 1.000.000 lượt / tháng
- **Active CPU**: 4 CPU-hours / tháng
- **Provisioned Memory**: 360 GB-hours / tháng
- **Fast Data Transfer (CDN)**: 100 GB / tháng
- **Fast Origin Transfer**: 10 GB / tháng
- **Lưu ý**: Chỉ dùng cho mục đích cá nhân / phi thương mại; không có overage tự động (vượt hạn mức sẽ tạm dừng đến chu kỳ sau).

### Supabase Free
- **Database Storage**: 500 MB
- **Database Egress**: 5 GB / tháng (+ 5 GB Cached Egress)
- **Realtime**: 200 kết nối đồng thời, 100 messages/giây
- **Edge Functions**: 500.000 lượt / tháng
- **Auth MAUs**: 50.000 người dùng hoạt động / tháng
- **File Storage**: 1 GB
- **Lưu ý**: Dự án tự tạm dừng (pause) sau 7 ngày không có truy vấn database.

## 2. Chiến lược tối ưu trong QuanLyPC

| Cơ chế | Thiết kế trong QuanLyPC | Tác động tiết kiệm |
| :--- | :--- | :--- |
| **Adaptive Telemetry** | Mặc định Agent gửi heartbeat + batch metrics mỗi **60 giây**. Chỉ khi người dùng mở trang chi tiết PC, server kích hoạt chế độ tần suất cao (**5 giây**) trong cửa sổ trượt 2 phút (`high_freq_until`). | Giảm >90% số lượt gọi Vercel Function và lượng ghi DB khi không ai xem trực tiếp |
| **Gộp Heartbeat & Metrics** | 1 request duy nhất `/api/agent/heartbeat` vừa cập nhật `device_status`, vừa chèn batch `device_metrics`, vừa trả về các lệnh `pending` đang chờ. | Giảm 3x số lượng invocation trên Vercel Hobby |
| **Supabase Realtime cho Web** | Trình duyệt đăng ký Supabase Realtime (`postgres_changes`) thay vì polling API Next.js. | Gần như 0 Vercel Function invocation cho việc xem dashboard |
| **Rollup & Retention tự động** | Dữ liệu thô (`device_metrics`) chỉ giữ 24 giờ; tự động tổng hợp sang `metric_aggregates` (mức 5 phút cho 7 ngày, mức 1 giờ cho 30 ngày). | Giữ dung lượng DB cho 10 PC luôn dưới **~30–50 MB** (dưới 10% hạn mức 500 MB) |
| **On-demand Event Log & Process** | Không đồng bộ tự động Windows Event Log hay danh sách Process lên DB. Chỉ lấy theo yêu cầu người dùng với giới hạn bản ghi (tối đa 100–200 event/lần) và lọc bỏ trường nhạy cảm. | Tránh phình DB và tiết kiệm băng thông egress |
| **Phân phối EXE qua GitHub Releases** | `QuanLyPC-Agent-Setup.exe` được build bởi GitHub Actions và phát hành qua GitHub Releases; trang `/download` chỉ liên kết tới Release + SHA-256 checksum. | 0 byte băng thông Vercel/Supabase cho file cài đặt |

## 3. Ước tính tiêu thụ cho 5 PC hoạt động 24/7

- **Heartbeat/Metrics nền (60s/lần)**: `5 PC × 60 × 24 × 30 = 216.000` invocations/tháng (~21.6% hạn mức 1M của Vercel Hobby).
- **Xem trực tiếp (giả sử 2 giờ/ngày ở mức 5s/lần)**: `1 PC × 12 × 60 × 2 × 30 = 43.200` invocations/tháng (~4.3%).
- **Tổng Function Invocations**: ~260.000 / 1.000.000 (**~26%** hạn mức).
- **Dung lượng Database (sau rollup + retention)**: ~15–25 MB / 500 MB (**~5%** hạn mức).
- **Trang giám sát tài nguyên tích hợp**: `/admin` hiển thị dung lượng bảng ước tính, tổng số bản ghi `device_metrics`, `device_commands`, `system_logs`, số thiết bị và cảnh báo sớm khi vượt 75% hạn mức Free.
