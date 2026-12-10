# BookNest - Ảnh giao diện phục vụ báo cáo

## Phạm vi kiểm tra

Website production được mở trực tiếp tại https://booknest-prod.vercel.app/. Không chỉnh sửa source, không đăng nhập bằng tài khoản không được cung cấp, không tạo dữ liệu, không gửi biểu mẫu đăng ký, không xác nhận thuê/thanh toán và không ghi dữ liệu lên server.

Các trang yêu cầu đăng nhập được chuyển về `/login?next=...`. Ảnh trong nhóm bổ sung mang tên trang đích nhưng thể hiện đúng màn hình yêu cầu đăng nhập, không phải ảnh giao diện bên trong tài khoản/quản trị. Không có tài khoản thử nghiệm nên không thể chụp nội dung sau đăng nhập.

### Kiểm tra quyền quản trị

Khi chưa đăng nhập, GET `/api/admin/reports`, `/api/admin/books`, `/api/admin/users` và `/api/admin/categories` đều trả `403 Forbidden`. Đây là bằng chứng thực tế rằng các API quản trị từ chối yêu cầu chưa xác thực. Các trang `/admin`, `/admin/books`, `/admin/books/new`, `/admin/users` và `/admin/categories` chuyển về màn hình đăng nhập. Không thử bỏ qua xác thực. Không có phiên người dùng thường để kiểm tra riêng hành vi phân quyền với tài khoản đã đăng nhập nhưng không phải admin.

### Chức năng chưa có hoặc không truy cập được

- Không tìm thấy page UI quản lý danh mục trong `src/app/admin`; có API danh mục được bảo vệ, nhưng không đồng nghĩa có trang quản trị danh mục.
- `/books/atomic-habits` trả 404; source hiện có trang đọc `/books/[id]/read`, không có trang chi tiết sách độc lập.
- Tài khoản, lịch sử thuê và các trang quản trị cần đăng nhập; chưa được cung cấp thông tin xác thực.

## Danh sách ảnh

| Tên ảnh | Trang/chức năng | Trạng thái | Ghi chú |
|---|---|---|---|
| `Hinh_3_1_Trang_chu.png` | Trang chủ BookNest | ĐÃ CHỤP | Trang production thực tế, gồm banner và điều hướng. |
| `Hinh_3_2_Danh_sach_sach.png` | Danh sách sách | ĐÃ CHỤP | Danh sách, bìa và giá hiển thị trên trang chủ. |
| `Hinh_3_3_Tim_kiem_loc_sach.png` | Tìm kiếm và lọc | ĐÃ CHỤP | Tìm “Atomic Habits”, lọc thuê bản in; một kết quả phù hợp. |
| `Hinh_3_4_Gio_thue_sach.png` | Giỏ thuê sách | ĐÃ CHỤP | Phí 84.000đ, cọc 56.000đ, tổng mô phỏng 140.000đ. |
| `Hinh_3_5_Dang_nhap.png` | Biểu mẫu đăng nhập | ĐÃ CHỤP | Không nhập hoặc gửi thông tin xác thực. |
| `Hinh_3_6_Dang_ky.png` | Biểu mẫu đăng ký | ĐÃ CHỤP | Không gửi đăng ký. |
| `Hinh_3_13_Kiem_tra_du_lieu.png` | Kiểm tra dữ liệu sai | ĐÃ CHỤP | Bốn lỗi validation với dữ liệu giả; không gửi POST đăng ký. |
| `Hinh_3_14_Ket_noi_database.png` | API `/api/health/db` | ĐÃ CHỤP | JSON thực tế báo `ok: true`, `database: connected`. |
| `Hinh_3_16_Xac_nhan_thue.png` | Xác nhận thuê | ĐÃ CHỤP | Chụp trước khi xác nhận; không tạo giao dịch. |
| `Hinh_3_9_Thong_tin_tai_khoan.png` | Thông tin tài khoản | KHÔNG TRUY CẬP ĐƯỢC | Ảnh là màn hình đăng nhập sau khi `/account` chuyển hướng; không có tài khoản thử nghiệm. |
| `Hinh_3_10_Admin_dashboard.png` | Admin Dashboard | KHÔNG TRUY CẬP ĐƯỢC | Ảnh là màn hình đăng nhập sau khi `/admin` chuyển hướng; không khẳng định dashboard đã hiển thị. |
| `Hinh_3_11_Quan_ly_sach.png` | Quản lý sách | KHÔNG TRUY CẬP ĐƯỢC | Ảnh là màn hình đăng nhập sau khi `/admin/books` chuyển hướng. |
| `Hinh_3_12_Them_sua_sach.png` | Biểu mẫu thêm sách | KHÔNG TRUY CẬP ĐƯỢC | `/admin/books/new` yêu cầu đăng nhập; không mở được biểu mẫu. |
| `Hinh_3_13_Quan_ly_danh_muc.png` | Quản lý danh mục | CHƯA CÓ | Ảnh ghi nhận màn hình đăng nhập tại đường dẫn admin; không thấy UI danh mục. Không tìm thấy page quản lý danh mục trong source; API trả 403 khi chưa xác thực. |
| `Hinh_3_14_Quan_ly_nguoi_dung.png` | Quản lý người dùng | KHÔNG TRUY CẬP ĐƯỢC | Ảnh là màn hình đăng nhập sau khi `/admin/users` chuyển hướng. |
| `Hinh_3_15_Chi_tiet_sach.png` | Chi tiết sách độc lập | CHƯA CÓ | Đường dẫn `/books/atomic-habits` trả 404; ảnh chụp trang 404 production. |
| `Hinh_3_16_Lich_su_thue.png` | Lịch sử thuê/giao dịch | KHÔNG TRUY CẬP ĐƯỢC | Ảnh là màn hình đăng nhập sau khi `/account/history` chuyển hướng. |

Ảnh các màn hình đăng nhập và trang 404 là ảnh trình duyệt thực tế. Ảnh không được dựng lại hoặc bổ sung dữ liệu. Kích thước ảnh bổ sung theo vùng chụp trình duyệt (920 × 843 px); không thay đổi nội dung ảnh.

## Thống kê

- Tổng ảnh PNG thực tế: **17**
- Trang/tính năng đã chụp và xem được: **9**
- Ảnh ghi nhận màn hình đăng nhập thay cho trang đích chưa truy cập được: **7**
- Chức năng UI chưa có hoặc đường dẫn trả 404: **2**
- Giao dịch/thanh toán thật được thực hiện: **0**
