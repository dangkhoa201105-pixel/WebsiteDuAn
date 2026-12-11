# BookNest

BookNest là website thuê sách hiện đại xây dựng với Next.js App Router, React 19, Ant Design 5, Zustand persist, React Hook Form/Zod, Prisma/PostgreSQL, JWT HttpOnly Cookie và bcrypt.

## Chạy local

```bash
npm install
copy .env.example .env
npx prisma generate
npx prisma migrate dev
npm run db:seed
npm run dev
```

Mở `http://localhost:3000`. Cấu hình `DATABASE_URL` và `JWT_SECRET` trong `.env` trước khi chạy migration. Khi seed database local, `npm run db:seed` thêm tài khoản demo, danh mục và sách mẫu (gồm 30 đầu sách demo mới); không đặt lại tồn kho trên các sách đã tồn tại.

### Khởi tạo database production

Sau khi migration production thành công, có thể chạy `npm run db:seed` một lần từ máy tin cậy với `DATABASE_URL` trỏ tới đúng Neon database/branch. Với database không phải local, đặt `SEED_ADMIN_EMAIL` và `SEED_ADMIN_PASSWORD` trong môi trường của tiến trình trước khi chạy; mật khẩu phải dài ít nhất 16 ký tự. Seed sẽ tạo tài khoản ADMIN mới nếu email chưa tồn tại, và thêm danh mục/sách mẫu (bao gồm 30 đầu sách demo mới) cùng tồn kho ban đầu. Nếu email đã thuộc tài khoản không phải ADMIN, seed dừng mà không nâng quyền tài khoản đó. Seed production không tạo tài khoản khách demo và không ghi đè mật khẩu tài khoản ADMIN đã có.

Để chỉ tạo một tài khoản ADMIN mới mà không seed sách/danh mục, đặt `DATABASE_URL`, `NEW_ADMIN_EMAIL` và `NEW_ADMIN_PASSWORD` rồi chạy `npm run db:create-admin`. Lệnh này mặc định chặn database local; chỉ bật `ALLOW_LOCAL_ADMIN_CREATION=true` cho thao tác local đã được xác nhận rõ. Có thể đặt `GENERATE_ADMIN_PASSWORD=true` thay cho `NEW_ADMIN_PASSWORD` để tạo mật khẩu ngẫu nhiên đủ mạnh, chỉ in ra một lần sau khi tạo. Lệnh chỉ tạo email chưa tồn tại, ghi audit/cảnh báo bảo mật và không đổi vai trò hoặc mật khẩu của tài khoản hiện có.

Không lưu connection string hoặc mật khẩu production vào Git, không dùng mật khẩu demo local trên production, và kiểm tra `DATABASE_URL` để tránh chạy seed nhầm database. Sách mẫu không có ebook; chúng hiển thị ở chế độ mua hoặc thuê offline, không hiển thị trong bộ lọc thuê ebook online cho đến khi có nội dung số hợp lệ.

### Lưu trữ ebook trên Cloudinary

1. Tạo một Cloudinary account và lấy **Cloud name**, **API Key**, **API Secret** trong Dashboard.
2. Trong Vercel, mở **Project → Settings → Environment Variables**, thêm `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` với đúng giá trị. Chọn các môi trường cần dùng (Production, Preview và/hoặc Development), sau đó redeploy.
3. Đảm bảo deployment chạy migration mới (`prisma migrate deploy`) trước khi dùng tính năng ebook. Lệnh build của dự án đã chạy bước này. Nếu PDF bị Cloudinary từ chối, kiểm tra thiết lập bảo mật/delivery của tài khoản Cloudinary cho phép phân phối PDF đã xác thực.
4. Admin mở trang thêm/sửa sách, chọn một PDF hoặc tối đa 30 ảnh trang JPG/PNG/WebP, rồi lưu sách. Mỗi file tối đa 20 MB, tổng tối đa 50 MB. File mới chỉ thay file cũ sau khi tải và xác minh hoàn tất.

Các file được tải trực tiếp lên Cloudinary dưới dạng `authenticated`; không cần lưu PDF/ảnh trong Postgres và không gửi API Secret cho trình duyệt. Khi đọc, ứng dụng kiểm tra quyền mua đã thanh toán hoặc phiếu thuê online còn hạn trước khi stream từng file. Không chia sẻ Cloudinary API Secret; nếu đã lộ, hãy rotate secret trong Cloudinary rồi cập nhật lại Vercel.

## Scripts

- `npm run dev`: development server
- `npm run build`: production build
- `npm run lint`: ESLint
- `npm test`: catalog unit tests and optional isolated PostgreSQL integration tests
- `npm run test:integration:local`: create/migrate/test/drop an isolated local PostgreSQL database
- `npm run worker:library`: scheduled reservation and due-notification worker
- Postman: import `postman/BookNest.postman_collection.json` to run the documented API demo flow
- `npx prisma studio`: quản trị dữ liệu
- `npm run db:seed`: seed tài khoản, danh mục và sách mẫu; production yêu cầu `SEED_ADMIN_EMAIL` và `SEED_ADMIN_PASSWORD`

## Kiến trúc

Catalog và giao dịch được lưu bằng Prisma/PostgreSQL. `Order`/`OrderItem` và `Rental`/`LoanRequest` là hai nghiệp vụ độc lập; các route `/api/orders` và `/api/loans` giữ trách nhiệm HTTP/xác thực, còn transaction mua, thuê và giao hàng nằm trong các service tương ứng ở `src/lib/services/`. Giá, quyền truy cập và tồn kho luôn được kiểm tra lại ở server trong transaction. Đăng nhập dùng bcrypt và JWT trong HttpOnly cookie; API xác thực lại trạng thái tài khoản/vai trò từ cơ sở dữ liệu.

Tài khoản có vai trò `USER`, `LIBRARIAN`, `ADMIN`; đăng nhập sai 5 lần khóa tài khoản, đồng thời giới hạn theo IP 20 lần trong 15 phút. Mỗi lần đăng nhập tạo một phiên có thể xem và thu hồi; đăng xuất thu hồi phiên hiện tại, còn đổi quyền/khóa tài khoản thu hồi toàn bộ phiên và tăng `tokenVersion`. Audit log ghi hoạt động nghiệp vụ nhưng không lưu mật khẩu/token. API trả sách mặc định tính phí 5.000đ/ngày trễ, phí tình trạng hỏng/mất được mô tả bên dưới.

## API nghiệp vụ chính

| Nhóm | Endpoint | Quyền |
| --- | --- | --- |
| Catalog | `GET /api/books?q=&category=&page=&limit=`, `GET /api/books/:id-or-slug` | Công khai |
| Tài khoản | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET/PATCH /api/account` | Công khai / tài khoản |
| Địa chỉ | `GET/POST /api/account/addresses`, `PATCH/DELETE /api/account/addresses/:id` | Chủ tài khoản |
| Giỏ hàng | `GET/POST/PUT /api/cart/purchase`, `GET/POST/PUT /api/cart/rental` | Chủ tài khoản |
| Mượn trả | `GET/POST /api/loans`, `POST /api/loans/:id/handover`, `/cancel`, `/return`, `/extend` | Độc giả; nhân viên bàn giao, ghi nhận trả |
| Đặt trước | `GET/POST /api/reservations`, `DELETE /api/reservations/:id`, `POST /api/reservations/:id/claim` | Độc giả; nhân viên xem/hủy hàng đợi |
| Từng bản sách | `/api/admin/books/:id/copies`, `/api/admin/copies/:id`, `/api/admin/inventory/movements` | Nhân viên và Admin |
| Hồ sơ đọc | `GET/PATCH /api/reading/profile`, `GET /api/reading/insights`, `/api/notifications` | Chủ tài khoản |
| Tiền phạt | `GET /api/fines/my`, `PATCH /api/admin/fines/:id` | Chủ phiếu / nhân viên |
| Mua sách | `GET/POST /api/orders`, `GET /api/orders/my`, `PATCH /api/orders/:id`, `POST /api/orders/:id/checkout`, `POST /api/orders/:id/pay-simulated`, `/api/admin/orders` | Độc giả; nhân viên báo phí và cập nhật giao hàng |
| Voucher | `POST /api/vouchers/validate`, `GET/POST /api/admin/vouchers`, `PATCH /api/admin/vouchers/:id` | Độc giả kiểm tra; nhân viên cấu hình |
| Bảo mật | `GET/PATCH /api/admin/security/alerts` | Admin |
| Quản trị | `/api/admin/books`, `/api/admin/categories`, `GET/POST/PATCH /api/admin/users`, `/api/admin/reports`, `/api/admin/audit-logs` | Admin |

Thuê sách có hai loại gói cố định 7 ngày. Thuê online tính 70% giá sách, chỉ dành cho đầu sách có ebook; quyền đọc bị API từ chối ngay khi đến hạn và worker chuyển phiếu sang `EXPIRED`. Thuê offline tính phí thuê 60% và khoản cọc 40% giá sách; phiếu ở trạng thái chờ đến khi nhân viên bàn giao, lúc đó mới bắt đầu 7 ngày và ghi nhận tổng thu mô phỏng. Chỉ phiếu còn chờ bàn giao mới được hủy. Trả đúng hạn ghi nhận khoản hoàn cọc mô phỏng; trạng thái này không xác nhận giao dịch hoàn tiền thật. Nếu quá hạn, khoản cọc không được hoàn; bản giấy chỉ được trả bởi nhân viên. Sách hư hỏng có thể phát sinh thêm 100.000đ; thất lạc làm mất cọc thay cho khoản phạt mất sách riêng. Các khoản tiền chỉ là mô phỏng, không thu hoặc chuyển tiền thật.

Trang chủ tách riêng giỏ mua và giỏ thuê. Giỏ mua có thể dùng địa chỉ trong sổ địa chỉ hoặc nhập mới; đơn lưu bản chụp người nhận/địa chỉ để các sửa đổi về sau không làm đổi đơn cũ. Khách chọn giao tiêu chuẩn/nhanh, nhân viên báo phí thực tế trước khi thanh toán. Voucher chỉ dùng khi nhân viên tạo và bật mã; tồn lượt và mỗi tài khoản được kiểm tra lại trong transaction khi tạo đơn, còn đơn bị hủy/hết hạn sẽ nhả lượt giữ. COD được thu khi nhân viên xác nhận giao thành công; thanh toán mô phỏng và PayOS chỉ mở sau khi có báo phí. Khi gửi hàng, nhân viên ghi đơn vị vận chuyển và mã vận đơn; lịch sử trạng thái được lưu để khách theo dõi. Đơn cũ được gắn `NOT_TRACKED`, không tự coi là đã giao. Đơn chưa thanh toán có thể hủy trước khi bắt đầu thanh toán PayOS. Giỏ mua/thuê vẫn giữ bản cục bộ để hỗ trợ khách chưa đăng nhập; khi mở giỏ sau đăng nhập, nội dung được đồng bộ lên server. Việc gộp giỏ mua dùng số lượng lớn hơn giữa thiết bị và tài khoản để thao tác đồng bộ lặp không nhân đôi số lượng; giỏ thuê gộp sách không trùng và giữ hình thức thuê hiện chọn.

Migration giao hàng giữ nguyên đơn cũ, đặt `subtotal` bằng `total` trước đây và không tự gán địa chỉ hay trạng thái đã giao. Migration thương mại thêm sổ địa chỉ/giỏ/voucher/vận đơn/lịch sử; đơn hiện hữu được ghi một mốc lịch sử từ trạng thái hiện tại, không đổi trạng thái hay địa chỉ. Migration hoàn cọc chuyển các khoản hoàn lịch sử sang trạng thái `SIMULATED`, giữ ngày ghi nhận và xóa dấu thời gian vốn có thể bị hiểu nhầm là xác nhận hoàn tiền thật. Chạy migration trên môi trường dữ liệu thật chỉ sau khi sao lưu và xác nhận đúng database.

Thuê và mua hàng nhận `Idempotency-Key` tùy chọn để tránh giao dịch trùng khi retry; cùng một khóa không thể được tái sử dụng cho payload khác. Phương thức thu tiền trong demo được đánh dấu mô phỏng, không có giao dịch thật. Tồn kho thư viện được quản lý theo barcode từng bản; thuê online không giữ bản vật lý, thuê offline gắn barcode cụ thể. `Book.stock` và `Book.available` là số tổng hợp, tồn kho bán riêng tại `saleStock`.

## Tính năng nâng cao

- **Đặt trước:** khi sách được trả, bản được giữ cho người chờ đầu tiên trong 48 giờ. Worker định kỳ hết hạn lượt giữ quá thời gian và chuyển bản cho lượt tiếp theo; API đặt trước cũng kiểm tra các lượt đã hết hạn. Hàng đợi theo thời gian tạo; một độc giả không thể tạo nhiều yêu cầu đang mở cho cùng đầu sách.
- **Vòng đời bản sách:** mỗi bản có barcode và trạng thái sẵn sàng/đang mượn/đặt giữ/hỏng/thất lạc/bảo trì/đã thanh lý. Nhập, mượn, trả, bán và điều chỉnh được ghi vào lịch sử kho. Migration chuyển tồn kho cũ thành bản barcode `LEG-*` và liên kết phiếu mượn đang mở.
- **Hồ sơ đọc và thông báo:** độc giả đặt mục tiêu theo tháng và chọn tối đa 5 thể loại yêu thích; `/account/reading` hiển thị tiến độ, gợi ý sách, thông báo sẵn sàng nhận sách, nhắc hạn và thông báo khi đơn mua đổi trạng thái. Thông báo đơn hàng được ghi cùng transaction trạng thái và có thể mở lịch sử giao dịch; nhắc hạn được cập nhật khi mở trang thông báo hoặc chạy worker. Hiện không gửi email/push.
- **Địa chỉ giao hàng:** biểu mẫu dùng danh mục tỉnh/thành và phường/xã/đặc khu sau sắp xếp hành chính năm 2025 từ API v2 của provinces.open-api.vn. Quận/huyện không còn là cấp bắt buộc; địa chỉ cũ vẫn giữ phần quận/huyện đã lưu, còn snapshot của đơn hàng không bị thay đổi.
- **Trung tâm bảo mật:** `/admin/security` hiển thị cảnh báo đăng nhập lặp lại/giới hạn tần suất và thao tác nhạy cảm để Admin tiếp nhận hoặc đánh dấu đã xử lý.
- **Khu vực nhân viên:** tài khoản `LIBRARIAN` dùng `/staff`, `/staff/inventory` và `/staff/reservations`; không được truy cập các trang Admin.
- **Quản lý người dùng:** `/admin/users` lọc theo từ khóa, vai trò, trạng thái và thời gian tham gia; API danh sách hỗ trợ `page`/`limit`, thống kê luôn lấy trực tiếp từ PostgreSQL. Admin có thể tạo tài khoản, chỉnh hồ sơ/vai trò, xem chi tiết và khóa/mở khóa; thay đổi vai trò hoặc trạng thái được ghi audit, thu hồi phiên đăng nhập và tạo cảnh báo bảo mật phù hợp.
- **Tác vụ nền:** chạy `npm run worker:library` như một process riêng để tự hết hạn lượt giữ và tạo nhắc hạn/quá hạn; cấu hình chu kỳ bằng `LIBRARY_WORKER_INTERVAL_SECONDS`.
- **Quản lý phiên:** `/account/sessions` liệt kê các phiên đăng nhập đang hoạt động và cho phép thu hồi từng phiên; đổi quyền hoặc khóa tài khoản thu hồi các phiên hiện có.
- **Catalog API:** `GET /api/books` hỗ trợ phân trang, tìm kiếm, thể loại, khoảng giá, lọc còn sách và sắp xếp. OpenAPI JSON tại `GET /api/openapi`.
- **Chi tiết sách:** `/books/[id]` hiển thị thông tin và số tồn từ PostgreSQL; route chấp nhận cả `Book.id` và `Book.slug`. Thẻ sách và kết quả tìm kiếm trên trang chủ liên kết bằng slug. Dữ liệu đánh giá chưa có model/database nên không dùng điểm xếp hạng giả từ bộ dữ liệu tĩnh.
- **Chẩn đoán:** API trả header `x-request-id`; lỗi máy chủ trong các giao dịch quan trọng được log có cấu trúc và không đưa dữ liệu bí mật vào log.
- **Service layer:** nghiệp vụ tạo đặt trước được tách khỏi HTTP route tại `src/lib/services/reservation-service.ts`; integration test xác minh notification, audit log, bản sách và reservation cùng được ghi nhận.
- **Postman:** collection có sẵn các luồng health check, catalog, đăng nhập, mượn-trả, đặt trước, hồ sơ đọc và API quản trị. Cấu hình mật khẩu qua collection variables, không ghi mật khẩu vào collection.
- **Kiểm thử giao dịch:** `npm test` chạy unit tests; để chạy integration test, cấu hình `TEST_DATABASE_URL` trỏ tới database PostgreSQL thử nghiệm riêng đã migrate.
- **Integration test local an toàn:** `npm run test:integration:local` chỉ chấp nhận `DATABASE_URL` trỏ tới `localhost` và database `booknest`, sau đó tạo và xóa database thử nghiệm tạm thời riêng.

Chi tiết đối chiếu rubric nằm trong [docs/RUBRIC_MAPPING.md](docs/RUBRIC_MAPPING.md).
Chi tiết vận hành worker, kiểm thử, OpenAPI và backup/restore PostgreSQL: [docs/BACKEND_OPERATIONS.md](docs/BACKEND_OPERATIONS.md).
