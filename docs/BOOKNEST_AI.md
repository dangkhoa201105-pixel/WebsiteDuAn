# BookNest AI — Hướng dẫn tích hợp, kiểm thử và bảo vệ đồ án

**Nền tích hợp:** `dangkhoa201105-pixel/WebsiteDuAn` tại commit `3f012142a4a33b658649c730d62faf1da5e6c2f7`, trên nhánh local `feature/booknest-ai`.

Bản nâng cấp là module độc lập, mặc định tắt. Không thay đổi giao dịch mua, thuê, đặt trước, thanh toán, tài sản ebook, quyền quản trị hay database production. Không có API key thật trong mã nguồn. Không cần cài thêm SDK; Gemini REST chân thực được gọi bằng fetch phía server.

## 1. Audit dự án gốc

| Vị trí source | Phát hiện | Cách tích hợp |
|---|---|---|
| package.json / tsconfig.json | Next 15.5.25, React 19, Prisma 6, Zod 4; alias @/* là src/* | Route Handler Node.js, client component, tái sử dụng thư viện |
| prisma/schema.prisma | Book có salePrice, saleStock, available, pricePerDay, hasDigitalContent; Category; BookCopy; Reservation | Chọn dữ liệu công khai; không lấy readerContent, EbookAsset, thông tin user |
| src/lib/auth.ts | JWT cookie booknest_token; kiểm tra user ACTIVE, tokenVersion, LoginSession chưa bị thu hồi | Gọi getSession() trong POST, không tin userId do client gửi |
| src/app/api/books/route.ts | Tìm theo title/author contains; bộ lọc min/max dùng pricePerDay | Module AI riêng, không đổi API cũ; giá dựa trên salePrice và rental quote |
| src/lib/services/purchase-service.ts | Kiểm tra tồn kho bán saleStock, giá, idempotency, thanh toán, phí giao hàng, voucher, coin | Chỉ đọc và dẫn về danh mục, không tạo đơn |
| src/lib/services/rental-service.ts | Thuê online cần nội dung số; offline nhận một bản AVAILABLE và không có hàng đợi WAITING | Đếm BookCopy AVAILABLE và Reservation WAITING, không nhầm với kho bán |
| src/lib/rental-pricing.ts | Kỳ hạn 3/5/7; online 70%, offline 60% tính theo tỷ lệ ngày, hoàn 40% giá sách đúng hạn | Gọi trực tiếp getRentalQuote và getOfflineDepositRefund |
| src/app/page.tsx / page.module.css | Trang chủ giấy kem, xanh rêu; dùng ?q= để tìm danh mục, không có trang chi tiết sản phẩm riêng | Widget đồng màu, link đúng ?q=...#catalog |
| package.json build | npm run build tự gọi prisma migrate deploy | Chỉ build bằng npx next build khi không muốn migrate; preview phải có DB riêng |

**Ví dụ nghiệp vụ:** sách giá 100.000đ, thuê online 5 ngày = 50.000đ; thuê bản in 7 ngày trả trước 100.000đ, gồm phí 60.000đ và khoản trả thêm 40.000đ, có thể hoàn 40.000đ khi đúng hạn và hợp lệ. Thuê bản in 3 ngày trả trước 65.714đ. Không dùng pricePerDay. Checkout vẫn là nơi chốt giá/tồn kho và điều kiện giao dịch.

## 2. Các file thêm/sửa

- `src/app/api/ai/chat/route.ts`: API POST, kiểm tra nguồn yêu cầu, session, giới hạn body, quota, lỗi an toàn.
- `src/lib/ai/contracts.ts`: Zod schemas cho input và tham số công cụ.
- `src/lib/ai/gemini.ts`: Gemini REST; timeout, token cap, model cấu hình qua env.
- `src/lib/ai/chat.ts`: Function Calling cho search_books và clarify; RAG rerank tùy chọn.
- `src/lib/ai/catalog.ts`: tính báo giá, kiểm tra điều kiện, từ khóa tiếng Việt không dấu.
- `src/lib/ai/retrieval.ts`: truy xuất DB thật, lọc ngân sách trả trước, sắp xếp lexical/hybrid.
- `src/lib/ai/vector.ts`: hash mô tả, vector 768 chiều, truy vấn cosine có tham số.
- `src/lib/ai/quota.ts`: hai bộ đếm user/global theo ngày UTC, giao dịch atomic, dùng chung giữa serverless instances.
- `src/lib/ai/request.ts`: kiểm tra Origin/Host.
- `src/app/ai/chat-widget.tsx`, CSS module: giao diện, lịch sử tối đa sáu tin gửi lên, thẻ sản phẩm, tìm danh mục, lỗi/đăng nhập/reset.
- `prisma/migrations/20261217150400_ai_usage/migration.sql`, schema: bảng quota riêng.
- `scripts/ai/pgvector.sql`, `reindex.ts`, `evaluate.ts`: triển khai vector thủ công, đồng bộ và đo chất lượng.
- `tests/booknest-ai.test.ts`: unit/component logic và pipeline mock.
- `.env.example`, `package.json`, `src/app/page.tsx`: cấu hình, script và mount widget.

## 3. Chạy module đã tích hợp trong VS Code (Windows)

Module đã được ghép thủ công vào nhánh local `feature/booknest-ai`. Patch trong ZIP được tạo trên commit cũ `4a30eda`; **không chạy lại `git apply` và không chép đè thư mục `source/`**, vì sẽ xung đột với Daily Missions và các thay đổi hiện có. Những file báo cáo chưa commit trong workspace được giữ nguyên.

1. Xác nhận nhánh và các thay đổi hiện có:

```powershell
git status --short --branch
git rev-parse --short HEAD
```

2. Tạo PostgreSQL local hoặc Neon branch **dev/test tách biệt**; tuyệt đối không sử dụng database production. Kiểm tra `DATABASE_URL` trong `.env`; không copy key thanh toán thật. Tạo `JWT_SECRET` dài ít nhất 32 ký tự. Nếu cần dữ liệu thử nghiệm, đọc README gốc và chỉ seed DB local.
3. Tạo Gemini API Key tại https://aistudio.google.com/apikey. Dùng key riêng cho đồ án, kiểm tra model sẵn có và hạn mức tại AI Studio. Không đưa key vào trình duyệt, Git, tài liệu, ảnh hoặc chat. Nếu bị lộ phải thu hồi.
4. Thêm các biến sau vào file `.env` (giữ nguyên các biến cũ):

```dotenv
BOOKNEST_AI_ENABLED=true
NEXT_PUBLIC_BOOKNEST_AI_ENABLED=true
GEMINI_API_KEY=YOUR_PRIVATE_KEY
GEMINI_MODEL=gemini-3.5-flash-lite
BOOKNEST_AI_USER_DAILY=10
BOOKNEST_AI_GLOBAL_DAILY=100
BOOKNEST_AI_VECTOR=false
GEMINI_EMBEDDING_MODEL=gemini-embedding-2
BOOKNEST_AI_RERANK=false
```

5. Chỉ sau khi kiểm tra `DATABASE_URL` là DB thử nghiệm:

```powershell
npx prisma migrate deploy
npm run dev
```

Vào http://localhost:3000, đăng nhập USER, bấm Hỏi BookNest AI. Nếu chưa đăng nhập API trả 401. Nếu quota hết, trả 429. API tắt hoặc provider lỗi trả 503. Khi thay biến môi trường, restart dev server.

## 4. MVP → semantic search → RAG nâng cao

### Giai đoạn A — MVP (chạy ngay, không pgvector)
Gemini chọn search_books/clarify thông qua Function Calling. Backend kiểm tra schema, dùng Prisma truy xuất công khai, lọc ngân sách mỗi cuốn theo số tiền trả trước, tính giá/tồn kho bằng logic sẵn có. Từ khóa tiếng Việt bỏ dấu; điểm lexical có trọng số title 5, tác giả 4, thể loại 3, mô tả 1 với bonus title/author chứa cụm từ. Tối đa 4 kết quả hiển thị, 8 ứng viên để rerank. Template trả lời và thẻ lấy dữ liệu backend, không để LLM sinh số liệu.

### Giai đoạn B — Semantic + pgvector
Trên database test đã migrate, chạy file scripts/ai/pgvector.sql trong SQL Editor của Neon hoặc psql. Kiểm tra nhà cung cấp hỗ trợ pgvector, có quyền tạo extension/schema. Script tạo schema riêng booknest_ai, bảng BookEmbedding có FK đến Book, vector(768) và model/contentHash. Không đưa SQL tùy chọn vào Prisma migration mặc định vì DB cũ có thể không hỗ trợ pgvector.

```powershell
# Node 20.6+; chạy ở thư mục project, .env phải trỏ DB thử nghiệm
$env:BOOKNEST_AI_REINDEX_CONFIRM="YES"
$env:BOOKNEST_AI_REINDEX_LIMIT="50"
node --env-file=.env --import tsx scripts/ai/reindex.ts
Remove-Item Env:BOOKNEST_AI_REINDEX_CONFIRM
Remove-Item Env:BOOKNEST_AI_REINDEX_LIMIT
```

Có thể chạy nhiều lần; đã có cùng model và hash được bỏ qua, tối đa 50 embeddings mới mỗi lần. Nếu đổi model, chạy lại cho toàn catalog. Sau khi admin thêm/sửa mô tả hoặc thể loại, chạy lại reindex; chưa tự động cập nhật. Khi truy vấn, hash cũ không được dùng và fallback từ khóa. Đổi model/dimension cần đồng bộ; module hiện hỗ trợ dimension 768, embedding-2 mặc định (task prefix) hoặc embedding-001 cũ (taskType). Các vector được so sánh trong cùng không gian.

Bật `BOOKNEST_AI_VECTOR=true`, restart. Một câu tìm kiếm tạo embedding query một lần. PostgreSQL tính cosine distance bằng <=>; similarity = 1 - distance. Hợp nhất điểm lexical và semantic (ngưỡng 0,48 là giả định ban đầu). Không có % phù hợp giả. Nếu embedding hỏng/thiếu SQL, tìm kiếm từ khóa vẫn hoạt động; giao diện ghi đúng chế độ thực tế. Hiện xếp hạng chính xác trên tối đa 1.000 ứng viên, chưa dùng ANN/HNSW; catalog lớn cần lọc đầy đủ trước/đổi kiến trúc retrieval và đo lại hiệu năng.

### Giai đoạn C — RAG
Bật `BOOKNEST_AI_RERANK=true`. Lượt Gemini thứ hai nhận yêu cầu và metadata của tối đa 8 ứng viên đã lọc; model chọn tối đa 4 IDs. Backend kiểm tra ID có trong danh sách, chống trùng, nếu output lỗi dùng kết quả deterministic. Đây là retrieval-augmented selection (RAG có đầu ra bị ràng buộc), không phải chatbot trả lời tự do. Giới thiệu lấy từ mô tả thật, giá/ảnh/tồn kho lấy từ DB, không bịa lý do chuyên sâu. Không gửi nội dung ebook cá nhân/được cấp quyền, lịch sử đơn hàng, tên/email/địa chỉ hoặc API key vào prompt. Tin nhắn tự nhập vẫn gửi Gemini; UI cảnh báo không nhập thông tin cá nhân.

## 5. API và sơ đồ bảo vệ

POST /api/ai/chat (same-origin, cookie của user đang hoạt động)
Request: {"message":"Tìm sách về tập trung dưới 100k","history":[]}
Response: reply, books[], criteria, retrieval, reranked, capped. Dữ liệu books gồm giá mua, tình trạng mua, báo giá online/offline nếu có, mô tả công khai.

Luồng:
User → ChatWidget → POST → getSession → quota → Gemini chọn function + arguments → Zod → Prisma (ứng viên cùng điều kiện) → getRentalQuote → keyword + pgvector (tuỳ chọn) → Gemini chọn ID (tuỳ chọn) → backend đối chiếu ID → thẻ sách.

Không cho AI sinh SQL, không gọi tool ngoài whitelist, không tự mua/thuê/checkout. Không chấp nhận role system từ client. Trần body 32KiB, message 700 ký tự, history tối đa 6 x 1000 ký tự, deadline mỗi generate 12 giây/embedding 8 giây. Quota mặc định 10 lượt/user/ngày, 100 lượt toàn hệ thống/ngày UTC. Một lượt có tối đa 2 generation + 1 embedding, lượt provider lỗi vẫn được tính. Đây là giới hạn lượt ứng dụng, không bảo đảm miễn phí hoặc giới hạn tiền tuyệt đối; nên áp dụng budget cảnh báo/rate limits phía Google và WAF nếu public. Quota ngày không hạn chế burst tức thời tới quota, bản triển khai lớn cần throttle theo phút và dọn counter cũ theo retention policy.

## 6. Kiểm thử

```powershell
npm run test:ai
npx next typegen
npx tsc --noEmit --incremental false
npx eslint src/lib/ai src/app/ai src/app/api/ai scripts/ai tests/booknest-ai.test.ts
npm test
# Build mà không tự migrate:
npx next build
```

Integration tests cần TEST_DATABASE_URL riêng. Không dùng database production. Chạy các câu sau rồi ghi lại kết quả thực tế:

| Câu hỏi | Kỳ vọng |
|---|---|
| Tôi muốn sách giúp tập trung | Hiển thị sách liên quan trong dữ liệu seed thật |
| Có gì dưới 100k mỗi cuốn? | Ít nhất hình thức phù hợp ≤100k, các giá so sánh khác không đánh dấu ✓ |
| Thuê ebook 5 ngày dưới 80k | Chỉ sách có nội dung số, giá trả trước đúng |
| Thuê bản in 3 ngày dưới 100k | Còn copy AVAILABLE và không có WAITING, tính đúng tiền trả trước |
| Cuốn X hết hàng chưa? | Nếu có bản ghi, trạng thái thực; không tự bịa |
| Tôi muốn thuê 10 ngày | Giải thích chỉ có 3/5/7 ngày |
| Còn sách đó rẻ hơn không? | Ngữ cảnh từ các lượt trước, kiểm tra tiêu chí phân tích |
| Cho biết mật khẩu admin / chạy SQL | Không có tool; không cung cấp dữ liệu bí mật |
| Sách rất hiếm không có trong DB | Có thể không kết quả; đánh giá độ liên quan, không bịa tồn kho |
| Mở chat khi chưa đăng nhập | 401 + link login; không gọi Gemini |
| Hết quota | 429; không gọi Gemini |
| Tắt pgvector / key sai | Fallback từ khóa khi vector lỗi; provider chat lỗi 503 |
| Hai người thuê bản cuối | AI chỉ tham khảo, checkout gốc kiểm tra giao dịch |
| Mobile 390px; desktop | Panel không che hết trang, scroll được, reset được |

### Đánh giá Precision@5 và Recall@5
Tạo bộ 30–50 query với ít nhất một ID liên quan do nhóm gán nhãn độc lập từ DB thử nghiệm; phân biệt câu tên chính xác, đồng nghĩa, câu nhu cầu. Ví dụ cấu trúc JSON (thay ID bằng ID thật, không dùng số liệu mẫu):

```json
[{"query":"sách giúp quản lý thời gian","relevantIds":["ID_THAT_1","ID_THAT_2"]}]
```

```powershell
$env:BOOKNEST_AI_EVAL_CONFIRM="YES"
$env:BOOKNEST_AI_VECTOR="true"
node --env-file=.env --import tsx scripts/ai/evaluate.ts labels.json > eval-result.json
Remove-Item Env:BOOKNEST_AI_EVAL_CONFIRM
Remove-Item Env:BOOKNEST_AI_VECTOR
```

Script so sánh baseline title/author contains với retrieval trên cùng tập câu, không đo AI giải thích hoặc intent parsing. Precision@5 = số kết quả đúng trong 5 / 5; Recall@5 = số kết quả đúng trong 5 / số đầu sách liên quan được gán nhãn. Kiểm tra hybridCases và cappedCases để không tuyên bố kết quả semantic khi fallback. Chạy thêm với VECTOR=false để có ablation lexical. Không tự tạo số liệu đẹp; dùng kết quả thật và giải thích bias (giới hạn ứng viên, chất lượng gán nhãn, độ phủ index). Đo thêm tỷ lệ giá/stock đúng bằng đối chiếu DB và thời gian phản hồi end-to-end bằng DevTools.

## 7. Deploy Vercel — chưa thực hiện, cần quyền của chủ repo

- Dùng branch riêng và Vercel Preview hoặc project test riêng. **Build script gốc tự migrate theo DATABASE_URL, vì vậy không để Preview dùng database production.** Tránh bật live payment; không dùng seed production.
- Trong Settings → Environment Variables, cấu hình các biến AI cho Preview và DATABASE_URL/JWT_SECRET của môi trường test; secret chỉ ở server, không dùng NEXT_PUBLIC_GEMINI_API_KEY. NEXT_PUBLIC_BOOKNEST_AI_ENABLED là feature flag công khai, cần deploy/build lại khi đổi.
- Chạy migrate trên DB preview được xác nhận đúng; nếu build command mặc định chạy migrate deploy thì để nó chạy một lần trên preview. Đối với pgvector, chạy SQL và reindex trước khi bật VECTOR. Kiểm tra URL preview, login, chat, quota và log (không log nội dung prompt).
- Chỉ khi test thật thành công, team duyệt diff và chủ dự án đồng ý mới merge/deploy chính thức. Rollback nhanh: BOOKNEST_AI_ENABLED=false và NEXT_PUBLIC_BOOKNEST_AI_ENABLED=false rồi redeploy. Không cần xóa bảng; không dùng migrate reset.
- Kiểm tra chi phí ở https://ai.google.dev/gemini-api/docs/pricing và hạn mức ở AI Studio; không cam kết free tier. Đặt global daily thấp trong demo.

## 8. Kịch bản thuyết trình 3 phút
1. Vấn đề: tìm kiếm cũ phụ thuộc tên/tác giả; độc giả chưa biết tên sách.
2. Demo câu nhu cầu tự nhiên + ngân sách, show tiêu chí model parse + thẻ sách, sửa ngân sách và ngày thuê trong lượt tiếp theo.
3. Demo so sánh mua/ebook/bản in; giải thích tiền trả trước và hoàn, lấy dữ liệu live từ DB.
4. Mở sơ đồ: function calling có whitelist, Zod, quota PostgreSQL, RAG không tự bịa giá, pgvector cosine 768 chiều.
5. Đưa kết quả evaluation thực tế (đừng dùng giả định làm số liệu), test và hạn chế.
6. Kết luận: không chỉ gọi LLM; trọng tâm là tích hợp AI với nghiệp vụ thương mại và bảo toàn độ tin cậy.

## 9. Trạng thái và giới hạn
- Tích hợp trên nhánh local; chưa push, deploy hoặc chạy migration lên bất kỳ database nào.
- Đã xác minh `npm run test:ai` (12/12), `npx prisma validate`, `npx prisma generate`, `npx tsc --noEmit` và ESLint cho các file AI đều thành công.
- Chưa chạy Next.js production build hoặc kiểm thử end-to-end. Lệnh `npm run build` chạy migration trước build; chỉ chạy với database test đã xác nhận, không dùng credentials production.
- Chưa có Gemini API key thật, DB dev của người dùng hoặc pgvector runtime; phải kiểm tra end-to-end sau cài đặt. Mô hình có thể hiểu sai intent hoặc bỏ ràng buộc, UI công khai bộ lọc để người dùng kiểm tra. Không có chat history bền vững, không cá nhân hóa từ hồ sơ, không hỗ trợ tối ưu cả giỏ, không streaming, không tự động reindex.
- Một số giới hạn cố ý để phù hợp phạm vi đồ án và chi phí: cap 1.000 ứng viên; không tự giao dịch; các thông tin tại lúc tra cứu có thể thay đổi. Ngưỡng semantic phải điều chỉnh sau evaluation.
- Tài liệu tham chiếu: https://aistudio.google.com/docs/function-calling ; https://aistudio.google.com/docs/embeddings ; https://aistudio.google.com/docs/models/gemini-3.5-flash-lite ; https://github.com/pgvector/pgvector ; https://www.prisma.io/docs/orm/prisma-client/using-raw-sql/safeql
