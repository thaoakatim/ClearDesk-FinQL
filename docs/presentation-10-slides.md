# ClearDesk FinQL — Bộ Nội Dung Thuyết Trình (10 Slides)

> **Mục đích:** Tài liệu nội dung thuyết trình giới thiệu sản phẩm **ClearDesk FinQL** (MoMo Tech Contest 2026) — tổng hợp dựa trên kiến trúc, đặc tả và các tính năng đã hoàn thiện trong hệ thống, **đồng bộ chặt chẽ với bảng màu MoMo 2.0 Light-Mode và giao diện thực tế của ứng dụng**.

---

## 0. Bộ Nhận Diện Màu Sắc & Quy Chuẩn Hình Ảnh Slide (Đồng Bộ Với App)

Toàn bộ bộ slide sử dụng đúng hệ thống thiết kế của ứng dụng (`docs/ui-design-system.md`) để khi chuyển từ slide sang demo trực tiếp trên `localhost:5173` tạo cảm giác liền mạch 100%:

- **Bảng màu thương hiệu MoMo 2.0 (Light-Mode chủ đạo, tuyệt đối không dùng nền tối):**
  - **Nền slide (Canvas):** `#F4F5F7` | **Khối thẻ nội dung (Surface):** `#FFFFFF` viền `#EBECEF`, bo góc `16px` (`rounded-card`).
  - **Hồng MoMo chính (Primary CTA / Tiêu đề nhấn):** `#A50064` (`hover #870052`) · **Gradient nhấn:** `#A50064 → #F95396`.
  - **Hồng nhạt (Blush Surface / Pill / Icon Tile):** Nền `#FFEFF4`, viền `#FEC8DC`, chữ `#A50064`.
- **Bảng màu trạng thái nghiệp vụ (Semantic Palette — khớp từng badge trên app):**
  - **An toàn / Đạt / Hoàn tất (Success):** Nền `#E6F7ED`, viền `#ABEFC6`, chữ `#067647`, chấm `#12B76A`.
  - **Cảnh báo / Bản nháp / Chờ duyệt (Warning):** Nền `#FFFAEB`, viền `#FEDF89`, chữ `#B54708`, chấm `#F79009`.
  - **Nguy hiểm / Chặn / Lừa đảo / NĐ 13 (Danger):** Nền `#FEF3F2`, viền `#FECDCA`, chữ `#B42318`, chấm `#D92D20`.
  - **Thông tin / Đối chiếu (Info):** Nền `#E6F2FF`, viền `#B2DDFF`, chữ `#175CD3`, chấm `#2E90FA`.
- **Kiểu chữ & Số liệu:**
  - **Font chính:** `Be Vietnam Pro` (Tiêu đề `#000000` Bold, Thân bài `#101828`, Chú thích `#475467` / `#667085`).
  - **Font mã & số:** `JetBrains Mono` (`tabular-nums` cho mọi số tiền VNĐ như `36.250.000đ`, mã `TSK-…`, `ACC-VIP-999`).
- **Chi tiết nhận diện đặc trưng lặp lại trên các slide:**
  - Thanh tiến độ 5px sát mép trên cùng (`#A50064` → `#F95396` → `#E4E7EC`).
  - Thanh nút đáy tỷ lệ **2:8** (`20%` xám `#EBECEF` Quay lại · `80%` hồng `#A50064` Hành động chính).

---

## Slide 1: Trang Bìa — ClearDesk FinQL

### Tiêu đề
**ClearDesk FinQL — Không Gian Vận Hành Fintech An Toàn & Minh Bạch**

### Nội dung trên slide
- **Định vị:** Nền tảng xử lý nghiệp vụ tài chính đa tác vụ dành cho đội ngũ Vận hành & Hỗ trợ Khách hàng (**HTKH tuyến dưới** và **Risk Ops Hội sở**).
- **3 trụ cột công nghệ:**
  1. **Read-Only `FinQL` Engine:** Ngôn ngữ truy vấn nghiệp vụ chỉ đọc, tiền kiểm bảo mật theo Nghị định 13/2023.
  2. **2-Phase Safe Orchestrator:** Điều phối tuần tự từng bước, tự động hoàn lại (rollback) khi gặp sự cố hoặc quá hạn.
  3. **AI Thực Dụng + Dự Phòng 100%:** Amazon Bedrock Nova Lite kết hợp quy tắc xác định (Deterministic Fallback).

### Gợi ý trình bày & Liên hệ giao diện
- **Bố cục & Màu sắc:** Nền gradient hồng phấn `#FFEFF4 → #FFFFFF` (giống dải Header Trang chủ trên app), tiêu đề `#000000` Bold kèm pill `#A50064` (`MoMo 2.0 Fintech Ops`), 3 thẻ trắng `#FFFFFF` bo góc `16px` viền `#FEC8DC`.
- **Hình ảnh trực tiếp:** Ảnh chụp màn hình **Trang chủ `3:7`** trên app (cột trái `Ticket gần đây`, cột phải lưới `4×2` chức năng với các ô icon bo góc `12px` nền pastel).

---

## Slide 2: Bài Toán Thực Tế Trong Vận Hành Ví Điện Tử

### Tiêu đề
**4 Điểm Nghẽn Khi Xử Lý Sự Vụ Tài Chính Nhạy Cảm**

### Nội dung trên slide
1. **Hợp nhất ví & Đổi SĐT:** Dễ gặp rủi ro chiếm đoạt tài khoản (ATO), còn dư nợ Ví Trả Sau / Túi Thần Tài hoặc khách bỏ dở giữa chừng làm lệch dữ liệu hai ví.
2. **Tra soát giao dịch & Hóa đơn giả:** Đối chiếu thủ công giữa ảnh hóa đơn khách gửi, sổ cái nội bộ và cổng thanh toán (NAPAS) tốn thời gian và dễ sai sót.
3. **Lừa đảo tẩu tán dòng tiền:** Tiền chuyển qua nhiều ví trung gian (F1 → F2 → F3) cần truy vết và khóa chiều tiền ra khẩn cấp trước khi bị rút mất.
4. **Thừa kế tài sản ví điện tử:** Cần vừa bảo vệ di sản ngay khi nhận giấy chứng tử, vừa thẩm định chặt chẽ theo **BLDS 2015**, **Luật Công chứng 2024** và **TT 40/2024/TT-NHNN**.

### Gợi ý trình bày & Liên hệ giao diện
- **Bố cục & Màu sắc:** Nền `#F4F5F7` chia 4 thẻ trắng `#FFFFFF` gắn 4 màu trạng thái trên app:
  - Thẻ 1 (Hợp nhất ví): Icon squircle hồng `#FFEFF4 / #A50064`.
  - Thẻ 2 (Đối soát / Bill giả): Icon xanh dương `#E6F2FF / #175CD3`.
  - Thẻ 3 (Lừa đảo): Icon đỏ `#FEF3F2 / #B42318` (khớp chip `Khẩn cấp` trên `TicketRow`).
  - Thẻ 4 (Thừa kế): Icon hổ phách `#FFFAEB / #B54708` + pill `Pháp lý VN`.

### Lời thoại gợi ý
> "Trong vận hành ví điện tử, nhân viên không chỉ cần xử lý nhanh mà còn phải **không được phép sai** — đặc biệt với dữ liệu cá nhân (CCCD, SĐT) và các thao tác khóa/chuyển tiền."

---

## Slide 3: Kiến Trúc Tổng Thể & Cô Lập Đa Phiên

### Tiêu đề
**Modular Monolith Gọn Nhẹ — Sẵn Sàng Cho Nhiều Giám Khảo Trải Nghiệm Đồng Thời**

### Nội dung trên slide
- **Cấu trúc 3 lớp rõ ràng:** `src/shared` (hợp đồng kiểu dữ liệu & FinQL compiler) · `src/server` (Express + Worker + SQLite WAL) · `src/client` (React 19 + Tailwind CSS v4).
- **Zero-Invasion Adapter:** Mọi luồng nghiệp vụ giao tiếp với dữ liệu ví qua `IFintechCoreAdapter`, tách biệt hoàn toàn lớp lõi tài chính.
- **Cô lập đa phiên (`session_id`):** Mỗi tab trình duyệt là một phiên độc lập (khóa chính & khóa ngoại kép trong SQLite WAL), cho phép nhiều người chấm thi/trải nghiệm đồng thời trên cùng 1 Live URL mà không đụng dữ liệu nhau.
- **Sẵn sàng vận hành:** Đóng gói 1 Docker container (`node:22-slim`) chạy cổng `3000` sau Caddy Auto-TLS, cơ chế graceful shutdown bảo toàn WAL.

### Gợi ý trình bày & Liên hệ giao diện
- **Sơ đồ khối:** 3 lớp (`Client SPA` viền `#FEC8DC` → `Express API + Async Worker` viền `#B2DDFF` → `SQLite WAL + IFintechCoreAdapter` viền `#ABEFC6`) trên nền `#F4F5F7`.
- **Liên hệ trên app:** Trỏ tới thẻ **`Tình trạng hệ thống`** trong tab **`Tôi`** (hiển thị trạng thái `Xanh` `#E6F7ED / #067647` của DB SQLite WAL, Worker Heartbeat và AI Provider).

---

## Slide 4: Bảo Mật Theo Nghị Định 13/2023 & Kiểm Toán Toàn Vẹn

### Tiêu đề
**Bảo Vệ Dữ Liệu Cá Nhân Từ Thiết Kế (Privacy & Security by Design)**

### Nội dung trên slide
- **Read-Only `FinQL`:** Chỉ hỗ trợ 4 động từ khai báo (`FIND IDENTITY_CLUSTER`, `RECONCILE TXN`, `TRACE MONEY_TRAIL`, `AUDIT ESTATE_CLAIM`). Chặn ngay từ lớp kiểm tra các lệnh sửa/xóa (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `;`) và giới hạn độ sâu truy vết `<= 4` chặng.
- **Chống truy cập ngoài phạm vi ticket:** Mọi truy vấn bị khóa chặt theo `ticket_id` đang mở. Thử truy vấn tài khoản VIP/ngoài phạm vi (`ACC-VIP-999`) bị chặn trước khi đọc DB và ghi ngay **`SOC_INSIDER_THREAT_ALERT`**.
- **Mask-on-Read & Zero-PII-to-LLM:**
  - `HTKH tuyến dưới`: luôn thấy CCCD/SĐT/tên ví ở dạng đã che.
  - `Risk Ops Hội sở`: xem đầy đủ khi cần thẩm định và tự động ghi nhật ký **`PII_UNMASKED_VIEW`**.
  - Tuyệt đối **che toàn bộ PII trước khi gửi sang LLM**.
- **Audit Log Hash-Chain:** Mỗi dòng nhật ký gắn chặt với dòng trước (`prev_hash` → `entry_hash`) trong transaction nguyên tử, phát hiện mọi sửa đổi trái phép.

### Gợi ý trình bày & Liên hệ giao diện
- **Màu sắc cảnh báo:** Dùng cụm đỏ `#FEF3F2 / #FECDCA / #B42318` để minh họa cảnh báo **`SOC_INSIDER_THREAT_ALERT`** và cụm xanh lá `#E6F7ED / #067647` cho pill **`Audit log toàn vẹn`**.
- **Hình ảnh trực tiếp:** Chụp khung **`FinQL Console`** (textarea mã nền `#1D2939` chữ `#FFEFF4` nổi bật giữa giao diện sáng) khi bấm 2 nút thử nhanh `"Thử chặn lệnh xóa dữ liệu"` và `"Thử xem dữ liệu ngoài ticket (ACC-VIP-999)"`.

---

## Slide 5: AI Thực Dụng & Cơ Chế Dự Phòng 100%

### Tiêu đề
**AI Hỗ Trợ Quyết Định — Không Bao Giờ Treo Hệ Thống**

### Nội dung trên slide
- **Kiến trúc `IAiProvider` đa nhà cung cấp:**
  - Chính: **Amazon Bedrock Nova Lite** qua AWS Lambda Proxy (không cần lưu AWS static keys trên máy chủ).
  - Phụ: Google Gemini (`@google/genai`).
  - Bắt buộc: **Deterministic Fallback** (`Soạn theo mẫu`).
- **3 điểm chạm AI thực tế:**
  1. **OCR thông minh có con người kiểm chứng:** Đọc hóa đơn chuyển khoản, giấy chứng tử, văn bản công chứng; mọi thông tin chỉ có hiệu lực sau khi nhân viên đối chiếu và xác nhận.
  2. **Tóm tắt & Gợi ý xử lý:** Sinh bản tóm tắt, giải thích nguyên nhân và tin nhắn gợi ý gửi khách hàng.
  3. **`FinQL Console` giải thích kết quả:** Chạy lệnh tra cứu và nhận bản tóm tắt tiếng Việt dễ hiểu từ Nova Lite (hoặc bản tóm tắt tự động khi không có mạng AI).
- **Giới hạn an toàn:** Timeout cứng `15 giây`, rate limit 2 tầng (`40 req/10 phút/session` và `250 req/10 phút/IP`), tự chuyển về chế độ dự phòng khi quá tải hoặc lỗi `429/5xx`.

### Gợi ý trình bày & Liên hệ giao diện
- **Liên hệ badge trên app:** Hiển thị đúng 2 kiểu pill trạng thái AI trên thanh Header & thẻ Tóm tắt:
  - Pill **`Nova Lite`**: Nền `#FFFFFF` viền `#FEC8DC`, chấm nhịp `#F95396`, chữ `#A50064`.
  - Pill **`Soạn theo mẫu` (Fallback)**: Nền `#FFFAEB` viền `#FEDF89`, chữ `#B54708`.
- **Hình ảnh trực tiếp:** Khối giải thích kết quả tiếng Việt dưới `FinQL Console` kèm nút `Xem trong Tasks & Audit log`.

---

## Slide 6: Trải Nghiệm Nhân Viên "Một Màn Hình" (MoMo 2.0 UX)

### Tiêu đề
**Giao Diện Thuần Việt, Một Khung Nhìn — Không Thuật Ngữ Kỹ Thuật**

### Nội dung trên slide
- **Trang chủ `3:7` vừa một màn hình (`>=1024×560`):** Cột trái `Ticket gần đây` (hiển thị trạng thái & thẻ `Bản nháp`), cột phải 8 ô nghiệp vụ chính + bộ 8 kịch bản mẫu 1 chạm.
- **Khung quy trình `6:4` + Tóm tắt ticket thu gọn:** Chia đôi khu vực đọc dữ liệu và khu vực ra quyết định, cuộn độc lập trong từng ô, không cuộn trang ngoài trên desktop và không tràn ngang trên mobile (`390×844`).
- **Ngôn ngữ vận hành 100% tiếng Việt thường:** Loại bỏ hoàn toàn thuật ngữ kỹ thuật (`Playbook`, `Saga`, `Hash-chain`, `Rollback`, `Tier 1/2`) khỏi màn hình nhân viên — được bảo vệ tự động bằng bộ test **`client-copy-guard` (221/221)**.
- **Quản lý phiên làm việc linh hoạt:**
  - Bấm chức năng trên Trang chủ → chọn **Tiếp tục phiên cũ** (lưu tối đa 1 bản nháp/chức năng) hoặc **Tạo phiên mới**.
  - Thoát giữa chừng → cảnh báo **Ở lại / Lưu bản nháp & Thoát / Hủy phiên làm việc**.
  - Nút **`Đóng phiên`** (tự động in đậm & nổi bật khi hồ sơ bị chặn điều kiện) giúp đánh dấu hoàn thành khi không có vấn đề hoặc không thể tiếp tục.

### Gợi ý trình bày & Liên hệ giao diện
- **Minh họa cấu trúc 1 khung nhìn (`desk-fit`):** Đặt mô hình khung quy trình `1440px` lên slide:
  - Trên cùng: Thanh tiến độ `5px` (`#A50064 → #F95396`) + Sub-header `56px` (nút `Thoát` bên trái, tên quy trình giữa, pill vai trò `#FFEFF4` + nút **`Đóng phiên`** nổi bật + `Trợ lý` bên phải).
  - Giữa: Chia đôi **`6:4`** (`StepGrid`) cuộn độc lập, hộp **`Tóm tắt ticket`** thu gọn ở góc dưới phải.
  - Đáy: Thanh hành động **`2:8`** (`Quay lại` `#EBECEF` / CTA chính `#A50064`) + Modal 3 lựa chọn (`Ở lại` `#A50064`, `Lưu bản nháp` `#FFEFF4`, `Hủy phiên` `#FEF3F2`).

---

## Slide 7: Quy Trình 1 & 2 — Hợp Nhất Ví & Đối Soát Hóa Đơn

### Tiêu đề
**Xử Lý Nhanh Nhưng An Toàn Tuyệt Đối Với Tiền & Danh Tính Khách Hàng**

### Nội dung trên slide
- **Quy trình 1 — Hợp nhất ví & Đổi SĐT (4 bước):**
  1. So sánh 2 ví song song (số dư, Ví Trả Sau, Túi Thần Tài, thiết bị, SIM thu hồi) và chấm **Độ khớp danh tính (`>75%`)**.
  2. Kiểm tra điều kiện & **Ký duyệt của nhân viên** (chặn nếu còn dư nợ Ví Trả Sau hoặc chuyển cấp `Risk Ops` nếu điểm nguy cơ chiếm đoạt `>80`).
  3. **Cổng xác thực khách hàng (`CustomerHandoffModal`):** Khách tự nhập SĐT mới, OTP, xác thực khuôn mặt trong hạn **30 phút**. Nếu hết hạn (có nút mô phỏng 1 chạm), hệ thống **tự động hoàn lại toàn bộ trạng thái ví cũ**.
  4. Kết quả hợp nhất & Nhật ký toàn vẹn.
- **Quy trình 2 — Đối soát giao dịch & Soi hóa đơn giả (3 bước):**
  - Quét OCR hóa đơn (`fake-bill-edited` hoặc `napas-timeout-bill`) → Đối chiếu 3 bên (Ví — Sổ cái — Cổng thanh toán/Cửa hàng) → Nếu không có trên sổ cái (`NOT_FOUND_IN_LEDGER`), hệ thống kết luận minh bạch dựa trên sổ cái, không bao giờ chỉ tin vào ảnh chụp.

### Gợi ý trình bày & Liên hệ giao diện
- **Liên hệ màu sắc trên app:**
  - Hợp nhất ví: Thanh đo **Độ khớp `>75%`** màu `#A50064` / `#12B76A`; thẻ cảnh báo dư nợ Ví Trả Sau màu đỏ `#FEF3F2 / #B42318`; modal **`CustomerHandoffModal`** với dải đầu gradient MoMo `#A50064 → #F95396` và nút `Mô phỏng hết hạn` màu hổ phách `#FFFAEB / #B54708`.
  - Đối soát 3 bên: Ma trận 3 cột với badge `Khớp` (`#E6F7ED / #067647`) vs `Không có trong sổ cái` (`#FEF3F2 / #B42318`).

---

## Slide 8: Quy Trình 3 — Truy Vết Dòng Tiền & Phong Tỏa Khẩn Cấp

### Tiêu đề
**Truy Vết Đa Chặng & Khóa Chiều Tiền Ra Trong Tích Tắc**

### Nội dung trên slide
- **Quy trình 4 bước rõ ràng:**
  1. **Tiếp nhận báo lừa đảo:** Hỗ trợ tạo nhanh hồ sơ từ giao dịch nghi vấn ngay trong quy trình.
  2. **Sơ đồ dòng tiền trực quan (`MoneyTrailGraphView`):** Đồ thị tương tác (hỗ trợ kéo-thả, thu phóng) thể hiện luồng tiền qua các ví F1 → F2 → F3; tên chủ ví được che tự động nếu người xem là `HTKH tuyến dưới`.
  3. **Xác định phạm vi phong tỏa:** Đánh dấu các tài khoản đích cần khóa chiều tiền ra, tự động loại trừ ví nạn nhân và tài khoản nhạy cảm; chỉ **`Risk Ops Hội sở`** mới có quyền ký duyệt phong tỏa.
  4. **Thực thi & Theo dõi kết quả:** Ghi nhận trạng thái khóa và giải thích + lời trấn an khách hàng.

### Gợi ý trình bày & Liên hệ giao diện
- **Màu sắc & Điểm nhấn thị giác:** Nút CTA chính ở thanh đáy `2:8` chuyển sang **đỏ khẩn cấp `#D92D20`** (thay vì hồng `#A50064`) riêng cho bước ký duyệt phong tỏa. Các nút ví nguy cơ cao trên đồ thị SVG tô viền đỏ `#FECDCA` / nền `#FEF3F2`, ví nạn nhân giữ trung tính an toàn.
- **Demo trực tiếp:** Kịch bản `scam-3hop` — mở đồ thị dòng tiền, thử chuyển vai trò `HTKH tuyến dưới` ↔ `Risk Ops Hội sở` để thấy cơ chế che/mở tên ví theo vai trò.

---

## Slide 9: Quy Trình 4 — Thừa Kế Tài Sản Ví 2 Giai Đoạn Theo Luật VN

### Tiêu đề
**Số Hóa Quy Trình Thừa Kế Tuân Thủ BLDS 2015 & Luật Công Chứng 2024**

### Nội dung trên slide
- **Giai đoạn 1 — Tạm khóa ví để bảo vệ di sản (Bước 1–2):**
  - **Bước 1:** Quét OCR & đối chiếu **7 trường Giấy chứng tử** với hồ sơ khách (họ tên, ngày sinh, CCCD, quê quán, ngày mất, nơi mất, mã hồ sơ); phát hiện ngay giao dịch rút tiền sau ngày mất.
  - **Bước 2:** Bảng kê tài sản & **4 nhóm nghĩa vụ MoMo** (Khoản vay đối tác, Trích nợ tự động, Thu hộ định kỳ, Giao dịch treo/tranh chấp) hiển thị ngay đầu cột quyết định. Duyệt tạm khóa (có thể mở lại), tạm dừng trích nợ và phát hành thư thông báo gia đình.
- **Giai đoạn 2 — Thẩm định công chứng & Chi trả thừa kế (Bước 3–4):**
  - Mở hồ sơ chi trả liên kết (có cơ chế tự chuyển tiếp 1 chạm từ Bước 3/4 nếu người dùng đang ở hồ sơ tạm khóa đã xong).
  - **Kiểm chứng pháp lý tự động:** **Điều 59 Luật Công chứng 2024** (niêm yết `>= 15 ngày`), **Điều 650–651** (tổng tỷ lệ hưởng `100%`), **Điều 615 BLDS 2015** (khấu trừ nợ không vượt quá tổng di sản), giữ lại phần tranh chấp.
  - **Phê duyệt dọc 2 cấp bắt buộc:** `HTKH tuyến dưới` xác nhận & trình hồ sơ → `Risk Ops Hội sở` ký duyệt giải ngân tất toán & đóng ví vĩnh viễn.

### Gợi ý trình bày & Liên hệ giao diện
- **Liên hệ trực quan trên app:**
  - Bước 1: Banner cảnh báo rút tiền sau ngày mất (`#FEF3F2 / #B42318`) đặt gọn đầu trang + Bảng **7 trường kiểm tra** với chip `Khớp hồ sơ khách` (`#E6F7ED / #067647`) và huy hiệu tiến độ `7/7 đã kiểm tra`.
  - Bước 2: Thẻ **`B · Bảng kê tài sản & 4 nhóm nghĩa vụ`** đặt ngay đầu cột phải với dòng tổng **`Di sản ròng dự kiến`** (`36.250.000đ`) tô nền hồng nhạt `#FFEFF4` chữ đậm `#A50064` (`tabular-nums`).
  - Bước 3–4: Thẻ kiểm chứng 4 điều luật hiển thị chip `Đạt` (`#E6F7ED`) hoặc `Chặn` (`#FEF3F2`), cùng sơ đồ duyệt dọc 2 cấp rõ người đang giữ lượt.

---

## Slide 10: Minh Bạch Kiểm Toán, Kiểm Chứng Chất Lượng & Kết Luận

### Tiêu đề
**Mọi Bước Đều Truy Vết Được — Đã Kiểm Chứng Toàn Diện**

### Nội dung trên slide
- **Màn hình `Tasks & Audit log` toàn màn hình:**
  - 3 chế độ xem tập trung ở giữa: **Sơ đồ** (làn hệ thống / AI / nhân viên / khách, thời lượng & thời gian chờ), **Tra cứu** (tìm nhanh bước & lỗi), **Cách đọc và diễn biến** (diễn giải bằng câu tiếng Việt).
  - Luôn chỉ rõ bước đang đứng, nguyên nhân lỗi và việc nên làm tiếp theo.
- **Chỉ số kiểm chứng kỹ thuật thực tế:**
  - TypeScript strict & ESLint sạch (`0` lỗi).
  - **72 file kiểm thử tự động / 1.609+ test cases** bao phủ bảo mật `FinQL`, cô lập phiên SQLite, Hash-chain, Rollback TTL, Zero-PII-to-LLM, pháp lý thừa kế, và ngôn ngữ giao diện (`221/221` copy-guard).
  - Kiểm thử giao diện trực quan qua Edge headless trên `1920×950`, `1366×650`, `1024×640` (không cuộn trang ngoài) và `390×844` (không tràn ngang).
- **Kết luận:** **ClearDesk FinQL** biến các nghiệp vụ Fintech phức tạp và rủi ro cao thành quy trình **chuẩn hóa — an toàn pháp lý — dễ thao tác chỉ trên một màn hình**.

### Gợi ý trình bày & Liên hệ giao diện
- **Hình ảnh trực tiếp:** Chụp màn hình **`Tasks & Audit log`** toàn màn hình với cột tab dọc `240px` bên trái, **công tắc 3 chế độ** bo tròn ở giữa (nút đang chọn nền `#A50064` chữ trắng `#FFFFFF`), và sơ đồ SVG các làn *Hệ thống / AI / Nhân viên / Khách* kèm nút đang chạy có quầng hồng `#FEC8DC` (`Đang ở đây`).
- **Thống kê cuối slide:** 4 thẻ số liệu `num-tabular` đậm `#000000` (`0` lỗi TypeScript/Lint · `72` file / `1.609+` test · `221/221` copy-guard · `4` kích thước màn hình `fits`).
