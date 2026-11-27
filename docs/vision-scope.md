# VISION AND SCOPE DOCUMENT
**Dự án:** ClearDesk FinQL — Nền tảng Trợ lý AI Đa tác nhân & Ngôn ngữ Truy vấn Vận hành (`FinQL`) cho Đội ngũ Fintech  
**Bối cảnh:** MoMo Tech Contest 2026 — *"Imagine the Future Workspace (Human Centered. AI Powered)"*

---

## Thông tin Kiểm soát Tài liệu (Document Control)

| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã tài liệu** | `BA-VS-2026-001` |
| **Phiên bản** | `1.2 (Hardened Scope — Multi-Judge Isolation, Mask-on-Read & MoSCoW Guardrail)` |
| **Ngày lập** | `26/11/2026` *(Cập nhật: `27/11/2026`)* |
| **Chuẩn áp dụng** | BABOK v3 / Karl Wiegers Vision & Scope Standard |
| **Phạm vi Cuộc thi** | Bảng Sinh viên — MoMo Tech Contest 2026 (Bao phủ cả 3 chủ đề: *Trợ lý AI, Chống lừa đảo, An ninh mạng*) |
| **Hạn chót bàn giao** | `23:59:59, 03/12/2026` (Đóng băng sản phẩm đến hết Chung kết `11/12/2026`) |
| **Trạng thái** | Đã chốt phạm vi (Ready for SRS / System Design & Sprint Execution) |

---

## 1. Yêu cầu Nghiệp vụ (Business Requirements)

### 1.1. Bối cảnh Dự án (Background)
Các siêu ứng dụng Fintech và Ví điện tử tại Việt Nam (điển hình như MoMo) đang phục vụ hàng chục triệu người dùng cá nhân và hàng trăm nghìn đối tác hộ kinh doanh (Merchant SME) trên một hạ tầng Microservices phân tán phức tạp (Core Wallet, Cổng ngân hàng NAPAS, Ví Trả Sau/Tín dụng đối tác, Túi Thần Tài, eKYC/KYB, hệ thống POS/Soundbox).

Bên cạnh đó, các quy định mới của Ngân hàng Nhà nước về xác thực sinh trắc học/CCCD gắn chip, sự gia tăng của tội phạm lừa đảo công nghệ cao (Fake Bill, chiếm đoạt tài khoản ATO, tẩu tán tiền qua nhiều ví trung gian) và tình trạng nhà mạng thu hồi/tái sử dụng SIM đang đẩy áp lực khổng lồ lên hai lực lượng tuyến đầu:
1. **Nhân viên Chăm sóc Khách hàng & Vận hành sự cố (CSKH / Risk Ops).**
2. **Chuyên viên tại Quầy giao dịch & Phát triển Điểm bán (Counter / Merchant KYB Onboarding).**

Trong bối cảnh đó, **MoMo Tech Contest 2026** đặt ra bài toán: *"Hãy tưởng tượng AI sẽ thay đổi cách đội ngũ fintech làm việc, và qua đó thay đổi cách con người mua sắm, thanh toán, quản lý tài chính và tự bảo vệ mình trên không gian số, rồi biến ý tưởng đó thành sản phẩm dùng được ngay hôm nay."*

---

### 1.2. Phân tích Hiện trạng & Nỗi đau Nghiệp vụ (As-Is Pain Points)

| Mã PP | Nhóm vai trò chịu ảnh hưởng | Mô tả Nỗi đau Hiện trạng (As-Is) | Tác động Nghiệp vụ & Rủi ro |
| :--- | :--- | :--- | :--- |
| **PP-01** | Khách hàng & CSKH | **Xung đột định danh & Gộp tài khoản thủ công tốn thời gian, tiềm ẩn rủi ro cao:** Người dùng đổi số điện thoại, mất SIM, nhận SIM tái sử dụng, hoặc vô tình tạo 2 tài khoản ví trùng CCCD (hoặc 1 tài khoản dùng CMND 9 số cũ, 1 tài khoản dùng CCCD 12 số mới) phải gọi tổng đài mở ticket chờ xử lý thủ công nhiều ngày. | • Tốn chi phí vận hành (*cost-to-serve*) lớn.<br>• Nếu xử lý gộp cơ học dễ vi phạm luật lưu trữ kiểm toán, làm mất dữ liệu dư nợ **Ví Trả Sau**, treo tài sản **Túi Thần Tài**, hoặc bị kẻ gian lợi dụng ảnh CCCD lộ lọt để **chiếm đoạt tài khoản (ATO)** qua yêu cầu gộp ví giả mạo. |
| **PP-02** | CSKH & Chủ quán (Merchant SME) | **Tra soát giao dịch lỗi đa hệ thống & Vấn nạn ảnh Bill giả (Fake Bill):** Khách bị trừ tiền nhưng chưa gạch nợ, hoặc đưa ảnh chụp màn hình chuyển khoản đã qua Photoshop để lừa chủ quán ít rành công nghệ. Nhân viên CSKH phải mở 4–5 màn hình (*Core Wallet, Cổng NAPAS, Partner Portal, CRM*) để đối chiếu thủ công từng mã giao dịch. | • Thời gian xử lý trung bình (AHT) kéo dài 15–30 phút/ca.<br>• Giảm niềm tin của Merchant (*Merchant Trust*) và gia tăng bức xúc của khách hàng. |
| **PP-03** | CSKH Khẩn cấp & Risk Ops | **Chậm trễ trong "cửa sổ vàng" chống lừa đảo (< 2 phút):** Khi khách gọi lên báo vừa bị lừa chuyển tiền hoặc lộ OTP, kẻ gian thường tẩu tán tiền qua 2–3 tầng ví/ngân hàng trong chưa đầy 2 phút. Nhân viên mất quá nhiều thời gian hỏi thông tin, tra cứu lịch sử giao dịch rời rạc và soạn biên bản trước khi kịp phong tỏa. | • Không kịp thu hồi tài sản cho nạn nhân.<br>• Không nhìn thấy nhanh toàn cảnh đồ thị dòng tiền tẩu tán (*Money-Trail Graph*). |
| **PP-04** | Chuyên viên tại Quầy (Counter/KYB) | **Thẩm định hồ sơ Merchant thủ công, dễ lọt "Merchant ma":** Chuyên viên tại quầy phải tự đọc CCCD, Giấy phép kinh doanh, đối chiếu ảnh mặt tiền quán và nhập liệu thủ công để mở tài khoản QR/Soundbox. | • Mất 15–30 phút/hồ sơ, dễ sai sót nhập liệu.<br>• Rủi ro duyệt nhầm cửa hàng ảo lập ra để rửa tiền hoặc rút tiền mặt trái phép từ thẻ tín dụng/ví trả sau. |
| **PP-05** | CSKH cấp cao, Risk Ops & Kỹ sư Hệ thống | **Điểm mù dữ liệu liên Microservices & Rủi ro khi truy vấn vận hành:** Nhân viên vận hành không có công cụ truy vấn thống nhất xuyên suốt các hệ thống. Nếu dùng giải pháp *Text-to-SQL* thô truyền thống sẽ vấp phải 4 rào cản sống còn: (1) Không thể SQL-`JOIN` giữa các DB phân tán, (2) Nguy cơ SQL Injection/lệnh ghi xóa phá hỏng dữ liệu, (3) Rò rỉ dữ liệu nhạy cảm (PII/PCI-DSS), và (4) Phụ thuộc cứng vào tên bảng DB nội bộ. | • Nhân viên bị phụ thuộc vào đội kỹ sư (Engineering) mỗi khi cần truy vấn bất thường.<br>• AI Chatbot thông thường dễ bị ảo giác số liệu (*hallucination*) và không có dấu vết kiểm toán (*Audit Trail*). |

---

### 1.3. Mục tiêu Nghiệp vụ & Chỉ số Đo lường Thành công (Business Objectives & KPIs)

| Mã BO | Mục tiêu Nghiệp vụ | Chỉ số Thành công (Success Metrics — Đo kiểm trên Sandbox Demo) |
| :--- | :--- | :--- |
| **BO-01** | Tự động hóa công đoạn điều tra & chẩn đoán sự cố đa hệ thống bằng AI Agent. | Giảm thời gian xử lý trung bình (AHT) cho 4 nghiệp vụ trọng điểm từ **15–30 phút** xuống **< 60 giây** (từ lúc nhận sự kiện đến khi nhân viên bấm Duyệt). |
| **BO-02** | Xóa bỏ sai sót vận hành & nợ kỹ thuật trong các thao tác nhạy cảm tài chính (gộp ví, hoàn tiền, phong tỏa). | **100%** hành động thay đổi dữ liệu (*Write/Execute*) đều phải đi qua chốt kiểm duyệt con người (*Human-in-the-Loop + RBAC*), có `Idempotency Key` chống thực thi lặp và cơ chế **Saga Rollback** khi lỗi giữa chừng. |
| **BO-03** | Chủ động phòng chống gian lận tài chính & bảo vệ người dùng/merchant theo thời gian thực. | Thời gian dựng sơ đồ dòng tiền và kích hoạt phong tỏa khẩn cấp **< 15 giây**; phát hiện tự động các ca Fake Bill, nghi vấn ATO khi gộp ví và bất thường hồ sơ KYB. |
| **BO-04** | Chuẩn hóa truy vấn vận hành an toàn, chống ảo giác AI và độc lập hạ tầng DB. | **100%** truy vấn điều tra của AI và chuyên viên đều được biên dịch qua ngôn ngữ **`FinQL`** (chỉ đọc, tự động che PII theo phân quyền, lưu đầy đủ vào Audit Log). |
| **BO-05** | Chứng minh khả năng sẵn sàng tích hợp thực tế vào hạ tầng Fintech (Enterprise-Ready). | Kiến trúc tách lớp 100% thông qua **Adapter Pattern** kèm bộ **Fintech Core Sandbox Simulator**, giúp Ban Giám khảo dùng thử trực tuyến toàn bộ luồng end-to-end mà không cần kết nối DB nội bộ của MoMo. |

---

### 1.4. Tuyên bố Tầm nhìn (Vision Statement)
*Theo chuẩn khuôn mẫu Geoffrey Moore:*

> **Dành cho** đội ngũ Nhân viên CSKH, Chuyên viên Vận hành rủi ro (Risk Ops) và Chuyên viên tại Quầy (Counter/KYB) của các tổ chức Fintech/Ví điện tử (như MoMo),  
> **những người cần** xử lý nhanh, chính xác và an toàn tuyệt đối các sự cố phức tạp về định danh, giao dịch, lừa đảo và thẩm định đối tác trên hạ tầng đa dịch vụ phân tán;  
> **ClearDesk FinQL** là một **Nền tảng Trợ lý AI Đa tác nhân (Multi-Agent Workspace)** tích hợp **Ngôn ngữ Truy vấn Vận hành chuyên biệt `FinQL`**;  
> **có khả năng** tự động điều tra dữ liệu liên hệ thống, phát hiện gian lận đa phương thức, đề xuất phương án tuân thủ quy định và thực thi giao dịch an toàn theo cơ chế Saga dưới sự kiểm soát của con người (*Human-in-the-Loop*).  
> **Khác với** các chatbot hỏi-đáp thụ động, công cụ tra cứu rời rạc hay các giải pháp Text-to-SQL tiềm ẩn rủi ro bảo mật,  
> **sản phẩm của chúng tôi** kết hợp tính minh bạch, kiểm toán được của `FinQL` (tương tự chuẩn CQL trong y tế) với kiến trúc lớp phủ không xâm lấn (*Zero-Invasion Overlay*), giúp thu hẹp thời gian xử lý sự cố xuống tính bằng giây mà không yêu cầu thay đổi cấu trúc cơ sở dữ liệu lõi hiện có.

---

### 1.5. Rủi ro Nghiệp vụ, Nợ Kỹ thuật & Biện pháp Giảm thiểu (Risks & Guardrails)

| Mã Rủi ro | Mô tả Rủi ro / Nợ Kỹ thuật | Mức độ | Chiến lược Kiểm soát & Giảm thiểu (Mitigation) |
| :--- | :--- | :---: | :--- |
| **RSK-01** | **Partial Merge / Split-Brain khi hợp nhất tài khoản hoặc hoàn tiền:** Lỗi mạng/timeout ở microservice thứ 3 khiến tiền đã trừ ở ví cũ nhưng chưa ghi nhận xong ở ví mới hoặc ngân hàng. | **Cao** | Áp dụng **Saga Orchestration Pattern** (thực thi từng bước nguyên tử + *Compensating Transaction* để Rollback an toàn) kết hợp khóa trạng thái tạm thời (`LOCKED_FOR_MIGRATION`) và `Idempotency Key`. |
| **RSK-02** | **Đứt gãy dấu vết kiểm toán & vi phạm luật lưu trữ tài chính khi gộp tài khoản.** | **Cao** | Tuyệt đối **không xóa hay ghi đè (Hard-Merge)** tài khoản cũ. Thực thi **Soft-Consolidation**: chuyển số dư bằng bút toán nội bộ minh bạch, đóng mềm tài khoản cũ (`CLOSED_CONSOLIDATED`) và liên kết về `Master CIF`. |
| **RSK-03** | **Lệch chuẩn nghiệp vụ (Policy Drift) & Lỗi con người (Human Error)** nếu để CSKH tự chọn từng trường dữ liệu được phép gộp. | **Cao** | Mã hóa quy định thành **Policy-as-Code 3 tầng**: (1) Cấm gộp cứng (*Hard Blockers* như dư nợ Ví Trả Sau), (2) Luật tự động cố định, (3) Chỉ hỏi con người các điểm mơ hồ/rủi ro cao. |
| **RSK-04** | **Chiếm đoạt tài khoản (ATO) qua yêu cầu gộp ví / đổi SĐT giả mạo.** | **Rất Cao** | Agent 1 bắt buộc chấm điểm rủi ro ATO (so khớp thiết bị, sinh trắc học, lịch sử giao dịch); nếu vượt ngưỡng rủi ro, tự động chặn gộp và **chuyển thẳng sang luồng Khóa khẩn cấp (Playbook 3)**. |
| **RSK-05** | **SQL Injection, rò rỉ dữ liệu cá nhân (PII) qua API hoặc qua văn bản LLM, AI ảo giác cú pháp DSL & nghẽn luồng đồng bộ.** | **Cao** | Không dùng Raw SQL và không cho LLM tự sinh chuỗi query tự do. AI sinh **Structured Query Spec (JSON Schema)** qua `IAiProvider` → **Spec-to-FinQL Compiler** → bảng **`tasks`** → **Background Worker** kiểm duyệt AST (Read-Only). Kết quả nội bộ giữ nguyên bản; cơ chế **Mask-on-Read** tại API/SSE Serializer che PII theo `req.actor.role` (kèm ghi `PII_UNMASKED_VIEW` cho `RISK_OPS_TIER2`), đồng thời áp dụng **Zero-PII-to-LLM** (luôn chạy `applyRbacPiiMask(raw, 'CSKH_TIER1')` trước khi gửi dữ liệu lên LLM viết `Decision Brief` / `Copilot Chat`). |
| **RSK-06** | **Bỏ dở gắn SĐT mới, trùng SĐT thứ 3 hoặc chiếm đoạt Link bàn giao (Handoff Hijacking) sau khi gộp ví.** | **Cao** | Áp dụng **Saga 2 Pha (`PENDING_PHONE_BINDING` có TTL)** kèm vòng quét **TTL Reaper (5–10 giây)** tự động Rollback khi quá hạn (có nút *"Simulate TTL Expiry"* để BGK test trong 1 click). Làm rõ ngữ cảnh Ví A mất/thu hồi SIM + CMND 9 số gộp về Ví B/Master CIF dùng số tạm, nên bắt buộc chính Khách hàng nhập SĐT chính chủ mới, kiểm tra trùng tức thời và xác thực kép (**SMS OTP** + **Sinh trắc học/NFC CCCD**) trước khi kích hoạt `ACTIVE`. |
| **RSK-07** | **Tác vụ treo (Zombie Task), chạy sai thứ tự Saga hoặc chạy trùng lặp trong Background Worker.** | **Trung bình** | Bảng `tasks` có `idempotency_key` duy nhất, `step_order` / `depends_on_task_id`, `lease_expires_at`, `max_retries` (Exponential Backoff) và `DEAD_LETTERED`. Tách bảng **`saga_steps`** kết hợp **Sequential Step-Chaining** (chỉ enqueue bước `k+1` khi bước `k` thành công; lỗi thì Rollback ngược `k-1 → 1`). |
| **RSK-08** | **Rủi ro tiến độ & Quy chế Cuộc thi (7 ngày còn lại; đóng băng sau 03/12/2026).** | **Cao** | Áp dụng **MoSCoW cứng**: tập trung 100% chất lượng vào `FinQL` + PB1→PB3 + PB2, giữ PB4 ở mức gọn nhẹ an toàn; phát triển song song 3 luồng (Contract-First từ trưa Ngày 1), deploy **Walking Skeleton từ Ngày 2** và đóng băng tính năng (Feature Freeze) từ tối Ngày 5 (`30/11`). |
| **RSK-09** | **7 Giám khảo dùng chung 1 Sandbox DB dẫn đến đè trạng thái hoặc Reset mất dữ liệu của nhau.** | **Rất Cao** | Áp dụng **Multi-Judge Client Session Isolation**: trình duyệt tự sinh `session_id` (lưu `localStorage`, gửi qua header `X-Demo-Session` & `?session=` cho SSE). Toàn bộ bảng Workflow & Sandbox phân tách theo `session_id`; bấm **Reset Sandbox** chỉ reset phiên hiện tại; tự dọn các phiên không hoạt động quá 24 giờ. |
| **RSK-10** | **Vision LLM đoán sai pixel ảnh chỉnh sửa (Fake Bill) hoặc cạn Quota AI / kẹt Wi-Fi chung tại chỗ chấm thi.** | **Cao** | Định vị **Hybrid Forensics 2 lớp**: Lớp 1 Vision OCR (`txn_id`, số tiền, bất thường trực quan); Lớp 2 `FinQL RECONCILE TXN` đối chiếu Sổ cái làm chân lý (`NOT_FOUND_IN_LEDGER` / lệch số tiền → 100% Fake Bill). Kết hợp **ảnh mẫu 1-click**, **`IAiProvider` (Amazon Bedrock dùng quỹ $20 AWS / Gemini + Universal Fallback `aiMode: "fallback"`)** và **Rate Limit 2 tầng (`40 req/10m/session_id`, `250 req/10m/IP`)** tránh bóp nhầm Wi-Fi MoMo / The Adora. |

---

## 2. Phạm vi & Giới hạn Dự án (Scope & Limitations)

### 2.1. Tổng quan Giải pháp & Danh mục Tính năng Chính (Major Features)

Giải pháp được thiết kế trên **3 Trụ cột Kiến trúc** phục vụ **4 Playbooks Nghiệp vụ** trong cùng một giao diện làm việc thống nhất:

| Mã Tính năng | Tên Tính năng / Module | Mô tả Chức năng Cốt lõi |
| :--- | :--- | :--- |
| **FE-01** | **Lõi `FinQL` + Spec Compiler + Background Worker & Bảng `tasks`** | Ngôn ngữ truy vấn ngữ nghĩa chuyên biệt cho Fintech (`FIND IDENTITY_CLUSTER`, `RECONCILE TXN`, `TRACE MONEY_TRAIL`, `VERIFY MERCHANT_KYB`) với ngữ pháp EBNF khép kín (biểu thức `WHERE` phẳng). Đường ống **AI Spec Generator (JSON Schema) → Deterministic Spec-to-FinQL Compiler → Bảng `tasks` (`task_id`, `run_id`, `step_order`, `status`, `compiled_finql`, `idempotency_key`) → Background Worker** có AST Validator (Read-Only) và cơ chế **Mask-on-Read** tại tầng API/SSE Serializer theo vai trò người xem (`req.actor.role`) kèm audit log `PII_UNMASKED_VIEW`. |
| **FE-02** | **Hệ thống Multi-Agent 2 Tầng, Copilot Chat & Run Trace Inspector** | • **Agent 1 (Investigator & Spec Generator):** Nhận sự kiện/ticket/câu hỏi tiếng Việt/ảnh tải lên → sinh `FinQL Spec` đẩy vào bảng `tasks` cho Worker thực thi bất đồng bộ (Copilot Chat trả `202 Accepted` < 200ms và stream tiến trình qua SSE) → đối chiếu Policy-as-Code → tạo Bản tóm tắt Quyết định (*Decision Brief*) có trích dẫn `task_id`.<br>• **Agent 2 (Safe Saga Executor):** Chỉ chạy sau khi có chữ ký duyệt của con người → thực thi tuần tự các bước trong `saga_steps` theo **Sequential Step-Chaining** (hỗ trợ tạm dừng chờ Khách hàng, TTL Reaper & Rollback ngược `k-1 → 1`), gắn chung `run_id` để truy vết toàn bộ vòng đời xử lý. |
| **FE-03** | **Playbook 1: Hợp nhất Tài khoản, Đổi SĐT & Cổng Bàn giao Khách hàng (2-Phase Saga)** | • **Pha 1 (CSKH & Agent 1/2):** Phát hiện trùng định danh (*Ví A dùng CMND 9 số + SĐT cũ đã mất/thu hồi SIM ↔ Ví B dùng CCCD 12 số với SĐT tạm/chờ đổi sang số chính chủ mới*) qua `FinQL FUZZY`; chặn rào cản cứng (*Ví Trả Sau, Túi Thần Tài*); chấm điểm ATO; sau khi CSKH duyệt, thực thi chuyển số dư về `Master CIF` và đưa ví đích vào trạng thái chờ **`PENDING_PHONE_BINDING` (có TTL & TTL Reaper)** kèm One-Time Handoff Link.<br>• **Pha 2 (Role Khách hàng — Self-Service Handoff Portal):** Khách mở link bảo mật → nhập SĐT chính chủ mới (kiểm tra trùng tức thời) → xác thực kép (**SMS OTP** + **Face Liveness/NFC CCCD**) → đánh thức Agent 2 chốt kích hoạt ví (`ACTIVE`) và đóng mềm ví cũ (`CLOSED_CONSOLIDATED`). Hỗ trợ nút **"Simulate TTL Expiry (Expire Now)"** để BGK kiểm chứng Rollback khi khách bỏ dở trong 1 click. |
| **FE-04** | **Playbook 2: Tra soát Giao dịch 3 bên & Hybrid Fake Bill Forensics (2 Lớp)** | • **Lớp 1 (Vision LLM via `IAiProvider` — OCR & Bất thường trực quan):** Đọc ảnh biên lai tải lên (hoặc chọn **ảnh mẫu 1-click**), trích xuất `txn_id`, số tiền, thời gian, người nhận và gắn cờ dấu hiệu chỉnh sửa rõ rệt.<br>• **Lớp 2 (`FinQL RECONCILE TXN` — Ground Truth Sổ cái):** Dùng `txn_id` đối chiếu 3 bên (*Core Wallet ↔ NAPAS Bank Switch ↔ Merchant Ack*). Nếu `txn_id` không tồn tại trả trạng thái **`NOT_FOUND_IN_LEDGER`** (bằng chứng pháp lý khẳng định 100% Fake Bill) hoặc phát hiện lệch trạng thái để CSKH duyệt 1 chạm lệnh Hoàn tiền / Gạch nợ bù có `idempotency_key`. |
| **FE-05** | **Playbook 3: Phản ứng Khẩn cấp Chống Lừa đảo & Truy vết Dòng tiền** | Kích hoạt khi khách báo bị lừa đảo/lộ OTP **hoặc liên thông trực tiếp từ Playbook 1** khi điểm rủi ro ATO vượt ngưỡng. Worker chạy `FinQL TRACE MONEY_TRAIL` dựng sơ đồ đồ thị dòng tiền đa tầng (*multi-hop*) và chuẩn bị sẵn lệnh `EMERGENCY_FREEZE` phong tỏa đồng loạt trong 1 chạm. |
| **FE-06** | **Playbook 4: Trợ lý Thẩm định KYB & Vận hành tại Quầy *(Should-Have / Lightweight)*** | Chuyên viên quầy chọn bộ ảnh mẫu 1-click hoặc tải ảnh giả lập (CCCD + Giấy phép kinh doanh + Ảnh mặt tiền quán); AI Multimodal OCR bóc tách & Worker chạy `FinQL VERIFY MERCHANT_KYB` đối chiếu chéo để phát hiện *"Merchant ma"*, tự điền biểu mẫu gọn nhẹ, cấp mã QR và liên kết Loa báo tiền (Soundbox). |
| **FE-07** | **Session-Isolated Sandbox Simulator, Guided Tour & Task Monitor** | Bộ giả lập 5 Microservices cô lập theo **`session_id` của từng trình duyệt** (*7 Giám khảo thao tác & Reset Sandbox hoàn toàn độc lập*) + bảng bơm tình huống 1 chạm + bộ **ảnh mẫu tĩnh 1-click** (Fake Bill / NAPAS Timeout / KYB) + thanh **"Judge 2-Minute Guided Tour (4 Bước)"** + Customer Handoff View + bảng **Task/RunId Trace Monitor** theo thời gian thực. |

---

### 2.2. Khoanh vùng Phạm vi — In-Scope vs. Out-of-Scope (Release 1.0 — Nộp bài 03/12/2026)

| Hạng mục | Trong Phạm vi (IN-SCOPE — Thực hiện cho Release 1.0) | Ngoài Phạm vi (OUT-OF-SCOPE — Không làm ở Release 1.0) |
| :--- | :--- | :--- |
| **Hệ thống lõi & Dữ liệu** | Xây dựng **Fintech Core Sandbox** chuẩn hóa theo Canonical Data Models (100% dữ liệu tổng hợp/ẩn danh), cô lập theo **`session_id`** từng trình duyệt kết nối qua lớp **Adapter Pattern** (`SQLite WAL` trên hạ tầng Container Persistent). | Không kết nối trực tiếp vào Database/API Production thật của MoMo, NAPAS, hệ thống CIC hay Cổng dữ liệu dân cư quốc gia (C06); không chạy đa cụm DB phân tán. |
| **Ngôn ngữ `FinQL` & Xử lý Nền** | Triển khai **AI Spec-to-FinQL Compiler + Lexer/Parser (ngữ pháp phẳng không lồng ngoặc `WHERE`) + AST Validator + Background Worker (`tasks`, `saga_steps`, `TTL Reaper`)** + **Mask-on-Read PII** theo `req.actor.role` + Universal Graceful AI Fallback (`aiMode: "fallback"`). | Không hỗ trợ biểu thức `WHERE` lồng ngoặc phức tạp, Stored Procedures, Triggers hay lệnh ghi/sửa qua `FinQL`; không triển khai cụm Kafka/Temporal vật lý phân tán ở Release 1.0. |
| **Tương tác & Role Khách hàng** | Giao diện Web SPA 3 cột + **Judge 2-Minute Guided Tour** + **Customer Handoff Portal tối giản** + **ảnh mẫu 1-click** cho Playbook 2 & 4 (kèm hỗ trợ tải ảnh giả lập ngoài). | Không xây dựng toàn bộ siêu ứng dụng MoMo B2C cho khách hàng, không làm app iOS/Android Native, không tích hợp tổng đài VoIP PSTN hay máy POS/Soundbox vật lý thật. |
| **Xác thực & Phân quyền** | **Role Switcher** (`CSKH_TIER1` / `RISK_OPS_TIER2` / `COUNTER_KYB`) đổi PII Mask-on-Read tức thì + Token 1 lần (có TTL & nút `Expire Now`) cho Customer Handoff + Rate Limiter & `robots.txt`. | Không tích hợp hệ thống SSO/Active Directory/LDAP doanh nghiệp thật. |
| **Môi trường Triển khai** | Triển khai trực tuyến công khai (**Walking Skeleton từ Ngày 2** trên **AWS Lightsail Ubuntu + Caddy Auto HTTPS + GHCR CI/CD** có `FREEZE_DEPLOY` Kill-Switch), hoạt động độc lập 24/7 với `SQLite WAL` trên SSD bền vững, không phụ thuộc máy local. | Không triển khai hạ tầng Kubernetes Multi-Region hay hệ thống chịu tải triệu giao dịch/giây; không dùng Lightsail Container Service, ALB, NAT Gateway hay RDS gây đội chi phí vượt $20 AWS. |

#### Phân tầng Ưu tiên MoSCoW (Scope Guardrail chống rủi ro tiến độ 7 Ngày)
* **MUST-HAVE (Làm sâu 100%, 0% lỗi — Trọng tâm ăn điểm Ban Giám khảo):**
  1. Lõi **`FinQL`** (EBNF phẳng + Read-Only AST chặn `DELETE/UPDATE`) + **Spec Compiler** + **Background Worker** (`tasks`, `saga_steps`, TTL Reaper) + **Mask-on-Read Role Switcher** + **Multi-Judge Session Isolation (`session_id`)**.
  2. **Luồng "Killer Demo" Playbook 1 → Playbook 3:** Hợp nhất tài khoản + PayLater Blocker + Saga Rollback + Customer Handoff (kèm `Expire Now`) **nối thẳng sang Playbook 3** (ATO Escalation → Money-Trail Graph → Emergency Freeze).
  3. **Playbook 2:** Hybrid Fake Bill Forensics (Vision OCR + `FinQL` `NOT_FOUND_IN_LEDGER` / 3-Way Reconciliation) + Hoàn tiền có `idempotency_key` + ảnh mẫu 1-click.
* **SHOULD-HAVE (Vùng tinh gọn an toàn nếu tiến độ tối Ngày 4 bị chậm):**
  * **Playbook 4 (Counter KYB):** Giữ quy trình tinh gọn (dùng bộ ảnh mẫu CCCD/GPKD/Mặt tiền có sẵn 1-click + form đối chiếu nhẹ, tập trung chứng minh cờ đỏ *"Merchant ma"* `shared_device_accounts > 3`). Tuyệt đối không để độ phức tạp giao diện của PB4 làm ảnh hưởng chất lượng PB1–PB3, Slide PDF và Video Demo.

#### Lộ trình Phát triển Tương lai (Future Releases — Khi tích hợp thực tế tại MoMo)
* **Phase 2 (Production Adapter Swap):** Thay thế `SandboxFintechAdapter` bằng `MoMoInternalAPIGatewayAdapter` (gRPC/Kafka/GraphQL) mà không cần sửa đổi tầng AI Agent hay `FinQL` Grammar.
* **Phase 3 (Omnichannel & Voice Realtime):** Tích hợp trực tiếp vào hệ thống tổng đài SIP (Speech-to-Text thời gian thực trong lúc khách hàng gọi báo lừa đảo) và hệ thống CRM nội bộ.

---

### 2.3. Giới hạn, Giả định & Ràng buộc (Limitations, Assumptions & Constraints)

#### A. Ràng buộc cứng (Constraints)
1. **Thời gian thực hiện:** Quỹ thời gian phát triển, kiểm thử, đóng gói và chuẩn bị hồ sơ còn **7 ngày** (`26/11/2026` → `23:59:59, 03/12/2026`).
2. **Quy chế Cuộc thi MoMo Tech Contest 2026:**
   * AI phải đóng vai trò **thành phần cốt lõi** tạo ra giá trị, không phải tính năng phụ.
   * Sản phẩm phải chạy trực tuyến độc lập để 7 giám khảo tự truy cập dùng thử ngay; **tuyệt đối không chỉnh sửa/deploy đè code sau hạn chót 03/12/2026** và phải duy trì uptime đến hết ngày **11/12/2026**.
   * Hồ sơ bắt buộc gồm 4 phần: HDSD PDF (≤ 1 trang A4), Source Code `.zip` (có `README.md` khai báo rõ công nghệ, thư viện mã nguồn mở, dữ liệu giả lập, công cụ AI, tài sản có sẵn), Slide PDF (≤ 10 trang, **khóa cứng dùng cho cả Chung kết**), và Video Demo MP4 (≤ 3 phút).
3. **An toàn Bảo mật:** Tuyệt đối không lưu API Key ở mã nguồn Frontend hay file `.zip` nộp bài; không sử dụng dữ liệu cá nhân thật của bất kỳ cá nhân/khách hàng nào.

#### B. Giả định (Assumptions)
* Giả định các dịch vụ lõi của tổ chức Fintech tuân thủ mô hình **Event-Driven Microservices** và cung cấp các API chuẩn hóa có hỗ trợ tham số `Idempotency-Key` và mã trạng thái phân tách (*Wallet / Switch / Merchant*).
* Giả định hệ thống hoạt động trong môi trường mạng có kết nối ổn định tới dịch vụ AI (`Amazon Bedrock` hoặc `Gemini API` qua `IAiProvider`) trong suốt thời gian chấm sơ loại (`04/12 – 08/12`) và chung kết (`11/12`), và tự hạ cấp sang Universal Fallback (`aiMode: "fallback"`) nếu gặp gián đoạn ngoài ý muốn.

---

## 3. Ngữ cảnh Hệ thống & Các bên Liên quan (Business Context)

### 3.1. Hồ sơ Các bên Liên quan & Ma trận Phân quyền (Stakeholders & RBAC)

| Vai trò (Actor) | Mục tiêu sử dụng chính | Quyền hạn trong Hệ thống (RBAC) | Mức độ hiển thị PII qua `FinQL` |
| :--- | :--- | :--- | :--- |
| **1. Nhân viên CSKH (Tier 1)** | Xử lý nhanh các ticket trùng định danh/đổi SĐT, tra soát giao dịch kẹt tiền, soi bill giả. | Dùng Copilot Chat tiếng Việt, chạy `FinQL` chuẩn, duyệt lệnh Hoàn tiền dưới hạn mức & đề xuất Soft-Consolidation (khi ATO thấp). | **Che một phần (Masked):** Ví dụ `CCCD: 079***512`, `SĐT: 090***456`. |
| **2. Chuyên viên Risk / Fraud Ops (Tier 2)** | Điều tra các ca nghi vấn ATO, săn mạng lưới lừa đảo, phong tỏa khẩn cấp dòng tiền. | Toàn quyền viết/chỉnh sửa `FinQL` trong Risk Console, duyệt lệnh `EMERGENCY_FREEZE`, xử lý các ca ATO bị chuyển cấp từ Tier 1. | **Hiển thị đầy đủ kèm Audit Log (Audited Full View)** khi có mã Ticket hợp lệ. |
| **3. Chuyên viên tại Quầy (Counter / KYB)** | Thẩm định hồ sơ mở quán mới, kiểm tra rủi ro Merchant ảo, cấp mã QR & Soundbox. | Tải ảnh hồ sơ KYB, chạy `VERIFY MERCHANT_KYB`, duyệt khởi tạo Merchant & gắn thiết bị thanh toán. | **Che theo phạm vi hồ sơ đang mở (Scoped Masked).** |
| **4. Khách hàng (Self-Service Handoff Actor)** | Hoàn tất bước gắn số điện thoại mới cho tài khoản vừa hợp nhất an toàn; nhận thông báo kết quả xử lý minh bạch. | Chỉ truy cập **Cổng Bàn giao 1 lần (Customer Handoff Portal)** qua `handoff_token` có thời hạn để nhập SĐT mới và xác thực kép (SMS OTP + Face/NFC). Không truy cập Workspace nội bộ. | Chỉ thấy thông tin đã che của chính hồ sơ được cấp token. |
| **5. Ban Giám khảo / Kiểm toán viên** | Đánh giá độ sáng tạo, tính hoàn thiện, khả năng mở rộng và tính minh bạch kiểm toán. | Truy cập trên phiên cô lập riêng (`session_id`), dùng **Judge 2-Minute Guided Tour**, **Scenario Simulator** (gồm `Simulate TTL Expiry`), chuyển đổi vai trò RBAC tức thì, dùng **Customer Handoff View** và soi bảng **`tasks` / `saga_steps`** theo thời gian thực. | Tùy vai trò đang mô phỏng (Mask-on-Read). |

---

### 3.2. Sơ đồ Ngữ cảnh Hệ thống (System Context Diagram)

```text
+-----------------------------------------------------------------------------------+
|       NGƯỜI DÙNG NỘI BỘ, KHÁCH HÀNG (HANDOFF) & 7 BAN GIÁM KHẢO (ISOLATED)        |
| [CSKH Tier 1]  [Risk Ops Tier 2]  [Quầy KYB]  [Khách hàng (Handoff)]  [X-Demo-Session]
+-------+----------------+--------------+------------------------+------------------+
        |                |              |                        | (OTP + Face/NFC)
        v                v              v                        v
=====================================================================================
|              RANH GIỚI HỆ THỐNG: CLEARDESK FINQL WORKSPACE (IN-SCOPE)             |
|                                                                                   |
|  +-------------------------------------------+  +------------------------------+  |
|  | 1. UNIFIED OPS WORKSPACE UI (3 CỘT)       |  | 1B. CUSTOMER HANDOFF PORTAL  |  |
|  | [Ticket/Sim] | [Chẩn đoán] | [Copilot/Task]| | Nhập SĐT mới + OTP + Face    |  |
|  +---------------------+---------------------+  +---------------+--------------+  |
|                        | [API + SSE + RBAC Mask-on-Read]        | Webhook Resume  |
|        +---------------+----------------------+                 |                 |
|        v                                      v                 v                 |
|  +----------------------------------+  +---------------------------------------+  |
|  | 2. TẦNG 1: INVESTIGATOR AGENT    |  | 5. TẦNG 2: SAFE SAGA EXECUTOR AGENT   |  |
|  | • AI sinh Structured Query Spec  |  | • Chạy sau Human Approval (RBAC)      |  |
|  | • Spec-to-FinQL Compiler         |  | • Sequential Chaining (`saga_steps`)  |  |
|  | • Enqueue vào bảng `tasks`       |  | • Wait `PENDING_PHONE_BIND` + Rollback|  |
|  +----------------+-----------------+  +-------------------+-------------------+  |
|                   | (session_id, runId, spec, finql)       |                      |
|                   v                                        |                      |
|  +----------------------------------+                      |                      |
|  | 3. DURABLE QUEUE (`tasks`/`steps`)|                     |                      |
|  | `step_order` | `sensitivity`     |                      |                      |
|  +----------------+-----------------+                      |                      |
|                   | (Claim Lease + Retry + TTL Reaper)     |                      |
|                   v                                        |                      |
|  +----------------------------------+                      |                      |
|  | 4. BACKGROUND WORKER + FINQL ENG |                      |                      |
|  | AST Validator (Read-Only) ->     |                      |                      |
|  | Federated Query Planner (Raw)    |                      |                      |
|  +----------------+-----------------+                      |                      |
|                   | (Read-Only Federated)                  | (Controlled Write)   |
|                   +--------------------+-------------------+                      |
|                                        v                                          |
|  +-----------------------------------------------------------------------------+  |
|  | 6. ZERO-INVASION ADAPTER LAYER (Session-Scoped `IFintechCoreAdapter`)       |  |
|  +-------------------------------------+---------------------------------------+  |
=========================================|===========================================
                                         v
+-----------------------------------------------------------------------------------+
|         HẠ TẦNG CORE FINTECH (RELEASE 1.0: SANDBOX SIMULATOR / PROD: MOMO)        |
|  [Identity/CIF]  [Core Wallet Ledger]  [NAPAS Switch]  [Fraud Graph]  [KYB Repo]  |
+-----------------------------------------------------------------------------------+
```

---

### 3.3. Ma trận Quản trị Chính sách (Policy-as-Code Governance Matrix)

Để loại bỏ rủi ro nhân viên tự ý quyết định sai quy định khi vận hành, hệ thống áp dụng chuẩn phân tầng quyết định sau đây cho toàn bộ 4 Playbooks:

| Phân tầng Chính sách | Nguyên tắc xử lý của Hệ thống | Ví dụ áp dụng thực tế |
| :--- | :--- | :--- |
| **Tầng 1: Hard Blockers (Cấm thực thi tự động)** | Agent 1 tự động khóa nút thực thi và nêu rõ nguyên nhân pháp lý/tài chính cần xử lý trước. | • Ví cũ đang có dư nợ **Ví Trả Sau** hoặc lệnh rút **Túi Thần Tài** chưa tất toán → Cấm hợp nhất.<br>• Tài khoản có điểm rủi ro ATO > 80% → Cấm gộp ví, ép chuyển sang luồng **Emergency Freeze**. |
| **Tầng 2: Deterministic Rules (Luật nghiệp vụ cố định)** | Không hỏi con người chọn tay; Agent 2 thực thi nhất quán theo chuẩn kế toán & kỹ thuật. | • Chuyển số dư ví bằng bút toán `INTERNAL_CONSOLIDATION_TRANSFER`, đóng mềm ví cũ về `Master CIF`.<br>• Hủy Token ngân hàng cũ (bắt buộc liên kết lại) thay vì sao chép token. |
| **Tầng 3: Human-in-the-Loop (Quyết định thuộc về Con người)** | Agent 1 trình bày đầy đủ bằng chứng + đề xuất; bắt buộc nhân viên xác nhận bằng chữ ký số phiên làm việc trước khi Agent 2 chạy. | • Duyệt phương án hợp nhất tài khoản (sau đó chuyển Pha 2 cho Khách hàng tự nhập SĐT mới & xác thực OTP/Sinh trắc học).<br>• Phê duyệt lệnh Hoàn tiền giao dịch kẹt / Kích hoạt khóa khẩn cấp mạng lưới ví lừa đảo / Duyệt hồ sơ KYB tại quầy. |

---

### 3.4. Mô hình Thực thi Bất đồng bộ & Truy vết (`AI Spec-to-FinQL` + Background Worker + Bảng `tasks`)

Để triệt tiêu lỗi sai cú pháp DSL từ LLM, tránh treo giao diện và bảo đảm khả năng truy vết kiểm toán đầu-cuối (End-to-End Observability), mọi hành động cần chạy `FinQL` tự động hoặc thực thi Saga đều được quản lý qua bảng trung tâm **`tasks`**:

1. **Đường ống 4 bước bất đồng bộ:**
   * **Bước 1 (AI Spec Generation):** AI không xuất chuỗi truy vấn tự do mà xuất **Typed Query Spec (JSON Schema chuẩn)** chứa `intent`, `entity`, `filters`, `include_fields`, `policy_id`.
   * **Bước 2 (Deterministic Spec-to-FinQL Compilation):** Bộ biên dịch nội bộ chuyển đổi JSON Spec thành chuỗi `FinQL` hợp lệ 100% về mặt cú pháp.
   * **Bước 3 (Enqueue vào bảng `tasks` & `saga_steps`):** Ghi bản ghi vào bảng `tasks` gắn chung **`session_id`** và **`run_id`** (Correlation ID xuyên suốt từ lúc phát sinh Ticket → truy vấn `FinQL` → Human Approval → Saga Step-Chaining → Customer Handoff).
   * **Bước 4 (Background Worker + Mask-on-Read & Zero-PII-to-LLM):** Worker định kỳ nhận việc (*claim lease*), kiểm tra **AST Validator** (Read-Only), gọi Adapter và lưu kết quả gốc nội bộ kèm `sensitivity_level`. Trước khi gửi dữ liệu lên `IAiProvider` để viết `Decision Brief` hoặc `Copilot Chat`, hệ thống luôn chạy `applyRbacPiiMask(raw, 'CSKH_TIER1')` (**Zero-PII-to-LLM**). Tại tầng **API/SSE Serializer**, `applyRbacPiiMask(payload, req.actor.role)` thực hiện **Mask-on-Read** trên các trường cấu trúc theo vai trò đang xem (kèm ghi `PII_UNMASKED_VIEW` vào `audit_logs` cho `RISK_OPS_TIER2`).

2. **Cấu trúc tối thiểu của Bảng `tasks` & `saga_steps` (Task Traceability Schema):**

| Trường dữ liệu | Ý nghĩa nghiệp vụ & Kiểm toán |
| :--- | :--- |
| `task_id` / `run_id` / `session_id` | Mã tác vụ, mã phiên chạy chung (`runId`) và mã cô lập phiên Giám khảo (`session_id`). |
| `task_type` / `step_order` | `FINQL_QUERY` \| `VISION_FORENSICS` \| `POLICY_EVAL` \| `SAGA_STEP` \| `CUSTOMER_HANDOFF_WAIT` \| `SAGA_COMPENSATE` \| `COPILOT_SYNTHESIS` (kèm `step_order` & bảng `saga_steps` cho Step-Chaining tuần tự). |
| `status` | Vòng đời trạng thái: `QUEUED` → `VALIDATING` → `RUNNING` → `SUCCEEDED` / `RETRYING` / `FAILED_VALIDATION` / `DEAD_LETTERED` / `WAITING_HUMAN` / `WAITING_CUSTOMER`. |
| `ai_spec_json` & `compiled_finql` | Lưu đồng thời bản đặc tả JSON do AI sinh và câu lệnh `FinQL` bất biến đã biên dịch để kiểm chứng không có ảo giác. |
| `requested_by_role` & `sensitivity_level` | Vai trò kích hoạt gốc (phục vụ kiểm tra quyền thực thi) và mức độ nhạy cảm dữ liệu phục vụ **Mask-on-Read** theo `req.actor.role`. |
| `idempotency_key` & `lease_expires_at` | Ngăn enqueue/thực thi trùng và cho phép thu hồi an toàn các tác vụ bị treo (Zombie Tasks). |
| `result_payload` / `error_code` / `latency_ms` | Kết quả nội bộ (được Mask-on-Read khi xuất API/SSE), mã lỗi và thời gian xử lý phục vụ **Task & Run Trace Monitor**. |

---

## 4. Lộ trình Bàn giao & Tài liệu Đóng gói (Delivery Milestones)

| Mốc thời gian | Giai đoạn / Hạng mục Bàn giao | Tiêu chí Hoàn tất (Definition of Done) |
| :--- | :--- | :--- |
| **Ngày 1 (26/11)** | **Contract-First, Kiro Steering, AWS Check & DB Session Isolation** | Chốt `src/shared/types.ts`, `.kiro/steering/architecture-invariants.md`, AWS Budget Alert (`$12/$16`), test nhanh Bedrock `ConverseCommand` (10p) để chốt `IAiProvider`, Store có `session_id` + khóa ngoại phức hợp `(session_id, id)` + `saga_steps`, `IFintechCoreAdapter`, `Dockerfile`, `/api/health`; `[UI-DOC]` dựng khung 3 cột bằng mock data. |
| **Ngày 2 (27/11)** | **Lõi `FinQL`, Spec Compiler, UI PB1 & Lightsail CI/CD Walking Skeleton** | Hoàn tất `FinQL` (EBNF phẳng + AST chặn `DELETE`), Mask-on-Read, 7 Scenarios Seed, UI PB1 + `CustomerHandoffModal`, cấu hình **AWS Lightsail + `Caddyfile` + `docker-compose.yml` + `.github/workflows/ci-cd.yml`** và **Deploy Walking Skeleton HTTPS** (`200 OK` `/api/health`). *(Hoàn tất đăng ký đội thi trước 23:59, 27/11).* |
| **Ngày 3 (28/11)** | **Worker/TTL Reaper, Policy Engine + Nối thông End-to-End PB1 → PB3 ATO** | Hoàn tất `policy-engine.ts` từ sáng Ngày 3, Worker (Lease/Retry/TTL Reaper 5–10s), Saga 2 Pha + Rollback PB1 & PB3, REST/SSE APIs (`demo_handoff_token`), Rate Limit 2 tầng (`40/session`, `250/IP`), **Money-Trail Graph UI**, ảnh mẫu 1-click & khung 10 Slide. |
| **Ngày 4 (29/11)** | **Hoàn thiện Playbook 2 (Hybrid Fake Bill) & Playbook 4 (KYB)** | `IAiProvider` Vision 2 lớp (`NOT_FOUND_IN_LEDGER` / 3-Way), Copilot Chat `202 Accepted` + SSE + **Zero-PII-to-LLM**, UI PB2 + PB4 (tinh gọn nếu cần) + Judge Guided Tour + Unit Test bảo mật & Hash-chain. |
| **Ngày 5 (30/11)** | **Tích hợp, Stress Test Fallback & Feature Freeze** | Kiểm chứng Multi-Session Isolation (2 tab ẩn danh Reset độc lập), 8+ ca biên, test tắt/lỗi key Bedrock/Gemini, chốt nháp 10 Slide PDF & HDSD A4. **Feature Freeze tối 30/11.** |
| **Ngày 6 (01/12)** | **Deploy Bản Final, UptimeRobot & Bản nháp Video** | Push `main` kích hoạt CI/CD + Smoke Test Auto-Rollback trên AWS Lightsail, bật UptimeRobot 5 phút/lần, kiểm tra console/SSE trên 2 trình duyệt ẩn danh, chụp screenshot thật vào Slide & quay nháp Video Demo (< 3 phút). |
| **Ngày 7 (02–03/12)** | **Đóng gói 4 Hồ sơ Bắt buộc & Kích hoạt `FREEZE_DEPLOY = true`** | Nộp trước **20:00, 03/12/2026** (hạn chót `23:59:59`): (1) HDSD A4 PDF, (2) Source `.zip` sạch qua `git archive` (khai báo `Kiro IDE`, `AWS Lightsail/Bedrock` trong `README.md`, test chạy `npm start` trên máy trắng), (3) 10 Slide PDF khóa cứng cho Chung kết, (4) Video MP4 < 2p45s. **Bật `FREEZE_DEPLOY = true` đóng băng đến hết 11/12/2026.** |
| **08/12 & 11/12/2026** | **Công bố Top 5 & Thuyết trình Chung kết** | Bảo vệ kiến trúc và demo trực tiếp trên sân khấu **MoMo TechDay 2026** (The Adora Premium, TP.HCM). |
