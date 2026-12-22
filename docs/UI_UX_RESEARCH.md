# Nghiên cứu Giao diện & Trải nghiệm Người dùng (UI/UX) – QuanLyPC

## 1. Phân tích tham khảo sản phẩm

| Sản phẩm | Điểm mạnh học hỏi | Cách áp dụng vào QuanLyPC |
| :--- | :--- | :--- |
| **Windows Task Manager** | Bố cục Performance chia tab rõ ràng (CPU, GPU, RAM, Disk, Network), sparkline thời gian thực, bảng Processes sắp xếp nhanh theo tài nguyên | Trang `/devices/[id]/performance` hiển thị thẻ KPI + biểu đồ thời gian thực; `/devices/[id]/processes` có tìm kiếm, sắp xếp và khóa tiến trình hệ thống |
| **Google Chrome Remote Desktop** | Luồng kết nối đơn giản, thanh công cụ điều khiển nổi gọn gàng, chỉ báo rõ trạng thái phiên điều khiển ở phía máy bị điều khiển | Trang `/devices/[id]/remote` tối giản thanh điều khiển (chế độ chỉ xem, chọn màn hình, chất lượng, ngắt phiên) và hiển thị banner nổi trên Windows Agent |
| **RustDesk** | Quản lý thiết bị theo thẻ/danh sách với trạng thái online tức thì, thông số độ trễ và lựa chọn chất lượng linh hoạt | Hiển thị độ trễ (RTT), trạng thái WebRTC P2P/Relay và cấu hình chất lượng trên giao diện Remote |
| **MeshCentral** | Tổ chức nhóm thiết bị (Device Groups), hàng đợi lệnh từ xa, audit log chi tiết theo từng tác vụ quản trị | Phân nhóm PC trên `/devices`, Command Queue có trạng thái rõ ràng (`pending`, `acknowledged`, `completed`, `failed`, `expired`) và trang `/activity` |
| **Grafana** | Khung chọn khoảng thời gian (`5m`, `1h`, `24h`, `7d`, `30d`), biểu đồ mật độ cao nhưng thoáng, màu sắc ngữ nghĩa cho ngưỡng cảnh báo | Bộ chọn timeframe chuẩn trên biểu đồ hiệu năng; màu xanh/vàng/đỏ nhất quán cho mức tải và nhiệt độ |
| **Microsoft Intune** | Phân quyền RBAC rõ ràng (Admin/Operator/Viewer), tuân thủ bảo mật, trang quản trị tập trung và trạng thái đồng bộ cuối | Khu vực `/admin` quản lý tài khoản, vai trò, phân quyền theo từng PC và giám sát hạn mức hệ thống |
| **Tailscale** | Danh sách máy gọn, badge trạng thái Online/Offline dễ quét bằng mắt, thiết kế tối giản không rườm rà | Danh sách thiết bị dạng bảng/lưới có dot trạng thái rõ nét, không dùng hiệu ứng trang trí thừa |
| **Windows 11 Settings** | Điều hướng sidebar cố định, nhóm cài đặt phân cấp hợp lý, hỗ trợ Light / Dark / System Theme đồng bộ | Sidebar nhất quán trên desktop, drawer trên mobile/iPad, bộ chuyển đổi giao diện Sáng / Tối / Hệ thống |

## 2. Nguyên tắc thiết kế QuanLyPC

1. **Tối giản kiểu bảng điều khiển quản trị (Sysadmin-first)**: Ưu tiên mật độ thông tin hợp lý, chữ số dạng `tabular-nums` cho phần trăm, nhiệt độ, tốc độ mạng để số không bị nhảy khi cập nhật thời gian thực.
2. **Ngôn ngữ & Trạng thái rõ ràng (100% Tiếng Việt)**:
   - Xanh lá (`emerald`): Trực tuyến / Bình thường.
   - Vàng cam (`amber`): Cảnh báo / Tải cao / Nhiệt độ cao / Mật khẩu sắp hết hạn.
   - Đỏ (`rose`): Ngoại tuyến bất thường / Lỗi nghiêm trọng / Quá nhiệt.
   - Xám (`slate`): Ngoại tuyến bình thường / Không khả dụng (`N/A`).
3. **Không dữ liệu giả**: Nếu cảm biến phần cứng không trả về dữ liệu (ví dụ máy bàn không có pin, hoặc máy không hỗ trợ đọc nhiệt độ CPU khi không có quyền Admin), hiển thị `N/A` kèm ghi chú ngắn gọn.
4. **Responsive**:
   - Desktop (`>= 1024px`): Sidebar trái cố định 240px + thanh topbar tìm kiếm/thông báo/theme.
   - Tablet/iPad (`768px - 1023px`): Sidebar thu gọn dạng drawer, lưới thẻ KPI 2 cột.
   - Mobile (`< 768px`): Header gọn + menu trượt, bảng chuyển sang dạng thẻ dễ thao tác chạm.
