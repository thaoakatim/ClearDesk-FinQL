# PROJECT TASK LIST & 7-DAY PARALLEL EXECUTION PLAN
**Dự án:** ClearDesk FinQL — Trợ lý AI Đa tác nhân, `FinQL` Engine & Saga Orchestrator  
**Tham chiếu:** `vision-scope.md` (`v1.2`) · `architecture.md` (`v1.2`) · `infrastructure.md` (`v1.2`)  
**Khung thời gian:** `26/11/2026` → Hạn chót nộp bài `23:59:59, 03/12/2026` (Đóng băng đến `11/12/2026`)

---

## 1. Phân công Luồng Công việc Song song (Contract-First + Kiro Spec-Driven — Team 2–3 Thành viên)

Để tránh dồn việc Frontend vào 3 ngày cuối, cả 3 luồng làm việc **song song ngay từ Ngày 1** dựa trên hợp đồng dữ liệu `src/shared/types.ts` (chốt vào trưa Ngày 1). `[UI-DOC]` dựng khung UI và 10 Slide nháp bằng Mock JSON từ chiều Ngày 1 → Ngày 3, sau đó cắm API/SSE thật vào Ngày 4:

| Ký hiệu Role | Vai trò phụ trách | Phạm vi mã nguồn & đầu ra chính |
| :--- | :--- | :--- |
| **`[CORE]`** | Backend Core, `FinQL`, Worker & Saga | `src/shared/*`, `src/server/db/*`, `src/server/finql/*`, `src/server/engine/*`, `src/server/adapter/*`, `tests/*`, `SIGTERM` WAL flush |
| **`[AI-API]`** | AI Orchestration, Express API & AWS Infra | `Dockerfile`, `deploy/*`, `.github/workflows/*`, `src/server/ai/*`, `policy-engine.ts`, `src/server/http/*`, `/api/health`, Lightsail Deploy |
| **`[UI-DOC]`** | Frontend Workspace, Sample Assets & Hồ sơ thi | `public/samples/*`, `src/client/*`, `index.html`, 10 Slide PDF (từ Ngày 3–4), HDSD A4, Video Demo, `README.md` |

*(Nếu đội chỉ có 2 thành viên: gộp `[CORE]` + `[AI-API]` cho Backend Lead, còn Frontend Lead phụ trách `[UI-DOC]` và hỗ trợ nối API).*

> **Quy tắc Kiro IDE ($40/người × 2–3 người) & MoSCoW Guardrail:**  
> * **Tiết kiệm credit Kiro:** Chỉ đưa ~100 dòng luật bất biến vào `.kiro/steering/architecture-invariants.md`, tách `.kiro/specs/` theo 3 luồng độc lập; **KHÔNG** nhồi cả 4 file tài liệu dài vào mọi chat và **KHÔNG** bật Kiro Hook gọi LLM mỗi lần bấm Save (`Ctrl+S`) — chạy `npx tsc --noEmit && npm test` qua terminal miễn phí.  
> * **MoSCoW cứng:** Playbook 1 → Playbook 3 (ATO Escalation + Customer Handoff), Playbook 2 (Hybrid Fake Bill + 3-Way) và Lõi `FinQL` là **Must-Have 100% không lỗi**. Nếu tới tối Ngày 4 chưa hoàn tất mượt PB1–PB3, tinh gọn tối đa **Playbook 4 (Counter KYB)** sang chế độ lightweight và **Feature Freeze đúng tối Ngày 5 (`30/11`)**.

---

## 2. Danh sách Công việc Chi tiết (Work Breakdown Structure)

### Epic 0: Thủ tục Cuộc thi, Kiro Steering & Kiểm chứng AWS Ngày 1 (Ưu tiên P0 — 26/11 – 27/11)
- [ ] **T0.1 `[ALL]`** Kiểm tra xác nhận đăng ký đội thi hợp lệ từ email `techday@mservice.com.vn` trước hạn đóng đăng ký **23:59:59, 27/11/2026**.
- [ ] **T0.2 `[ALL]`** Rà soát đề thi; nếu có câu hỏi làm rõ đề, gửi email về `techday@mservice.com.vn` trước **23:59:59, 27/11/2026**.
- [ ] **T0.3 `[CORE]`** Cập nhật `index.html`, `package.json` (giữ `tsx` trong `dependencies`), `tsconfig.client.json` / `tsconfig.server.json` (khóa biên import), `eslint.config.js`, `.env.example` (`AI_PROVIDER`, `AWS_REGION`, `BEDROCK_REGION`, `BEDROCK_MODEL_ID`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `GEMINI_API_KEY` đều để rỗng, kèm `APP_DOMAIN`, `PORT=3000`, `SQLITE_DB_PATH`, `SESSION_TTL_HOURS=24`) và kiểm tra `src/server/index.ts` chạy Express + Vite trên Port 3000 kèm **Graceful Shutdown (`SIGTERM`/`SIGINT`)** dừng Worker và gọi `closeDb()`.
- [ ] **T0.4 `[CORE]`** **Chốt hợp đồng kiểu dữ liệu dùng chung (`src/shared/types/*` & `src/shared/mocks/ui-fixtures.ts`) vào trưa Ngày 1** (RBAC Roles, `DemoSession`, Ticket, Run, Task kèm `step_order`/`sensitivity_level`, `SagaStep`, Approval, CustomerHandoff kèm `demo_handoff_token`, AuditLog, `NOT_FOUND_IN_LEDGER`, 5 Canonical Sandbox Entities).
- [ ] **T0.5 `[ALL]` (Sáng Ngày 1 — 30 phút) Thiết lập Kiro Steering, AWS Budget & Chốt `IAiProvider`:**
  - Tạo `.kiro/steering/architecture-invariants.md` (~100 dòng) & tách 3 `.kiro/specs/`.
  - Vào AWS Console đặt **2 Billing Budget Alerts ở `$12` và `$16`** (bảo vệ quỹ $20 AWS, tuyệt đối cấm dùng Lightsail Container Service, ALB, NAT Gateway, RDS, ECR).
  - Test gọi thử 1 lệnh **Amazon Bedrock `ConverseCommand`** (`amazon.nova-lite-v1:0` / `nova-pro-v1:0` tại `us-east-1` hoặc `ap-southeast-1`) trong 10 phút: nếu xanh → chốt `AI_PROVIDER=bedrock`; nếu tài khoản khuyến mãi bị giới hạn → dùng `AI_PROVIDER=gemini`.

---

### Epic 1: Lớp Dữ liệu Bền vững, Session Isolation & Bộ Giả lập Lõi Fintech (`FE-07`)
*Mục tiêu: Hoàn tất hạ tầng SQLite WAL cô lập theo `session_id` (7 Giám khảo không đụng độ nhau) và bộ ảnh mẫu tĩnh 1-click.*

- [ ] **T1.1 `[CORE]`** Xây dựng `src/server/db/schema.sql`, `client.ts` và `repositories/*` dùng **`better-sqlite3` (SQLite WAL)** cho **Workflow Plane** (`demo_sessions`, `tickets`, `runs`, `tasks`, `saga_steps`, `approvals`, `customer_handoffs`, `audit_logs`) với `UNIQUE(session_id, idempotency_key)`. Bọc `appendAuditLog()` trong **1 transaction ghi tuần tự (`BEGIN IMMEDIATE`)** theo `session_id` để chống rẽ nhánh hash-chain khi chạy song song.
- [ ] **T1.2 `[CORE]`** Định nghĩa giao diện không xâm lấn `IFintechCoreAdapter` và factory `createFintechAdapter(sessionId)` tại `src/server/adapter/interface.ts` tách rõ nhóm **Read-Only** và **Governed Write** (bắt buộc `idempotencyKey`).
- [ ] **T1.3 `[CORE]`** Triển khai `src/server/adapter/sandbox-adapter.ts` mô phỏng đủ 5 Microservices cô lập theo **`session_id`** (khóa chính phức hợp `(session_id, id)` và **khóa ngoại phức hợp SQLite `FOREIGN KEY (session_id, ...) REFERENCES ...(session_id, ...) ON DELETE CASCADE`** để tránh lỗi `foreign key mismatch` khi bật `PRAGMA foreign_keys = ON`):
  - `IdentityService`: tra cứu chính xác & so khớp mờ (*CMND 9 số ↔ CCCD 12 số*, bỏ dấu tiếng Việt, cờ SIM thu hồi).
  - `CoreLedgerService`: sổ cái append-only (`DEBIT/CREDIT`), số dư khả dụng, Ví Trả Sau, Túi Thần Tài, Bank Tokens.
  - `NapasSwitchService`: giao dịch 3 trạng thái độc lập; trả `null` khi không tìm thấy `txn_id` (để Executor chuẩn hóa thành `NOT_FOUND_IN_LEDGER`).
  - `FraudGraphService`: đồ thị cạnh chuyển tiền đa tầng (*multi-hop*) kèm `target_risk_score`.
  - `MerchantKybService`: mã số thuế, thông tin chủ quán, bộ đếm cụm thiết bị trùng (`shared_device_accounts`) và cấp phát QR/Soundbox.
- [ ] **T1.4 `[AI-API]`** Xây dựng bộ dữ liệu seed mẫu ẩn danh 100% và **7 kịch bản bơm tình huống (1-Click Scenario Injector)**:
  1. `duplicate-clean`: Ví A dùng CMND 9 số + SĐT cũ mất/thu hồi SIM; Ví B dùng CCCD 12 số với SĐT tạm → Hợp nhất sạch về Ví đích/Master CIF + dừng ở `PENDING_PHONE_BINDING` để Khách tự gắn SĐT chính chủ mới.
  2. `duplicate-paylater-blocker`: Trùng CCCD nhưng ví cũ còn dư nợ Ví Trả Sau 1.250.000đ → Bị chặn cứng (`BLOCKED_POLICY`).
  3. `duplicate-ato-scam`: Kẻ gian dùng ảnh CCCD lộ lọt đòi gộp ví từ thiết bị lạ → Điểm ATO 94% → Tự leo thang sang **Playbook 3 (Emergency Freeze)**.
  4. `saga-rollback-fault`: Bật công tắc giả lập lỗi timeout ở bước 3 của Saga → Tự động chạy **Compensating Rollback** ngược (`k-1 → 1`) hoàn tiền về ví cũ an toàn.
  5. `fake-bill-napas-timeout`: Gồm 2 ca mẫu: (a) Giao dịch bị trừ ví nhưng `NAPAS_SWITCH = TIMEOUT_68` → Hoàn tiền/gạch nợ bù; (b) Ảnh bill giả bịa `txn_id` hoặc sửa số tiền → Lớp 2 `FinQL` trả `NOT_FOUND_IN_LEDGER` / lệch số tiền khẳng định 100% Fake Bill.
  6. `scam-3hop`: Khách báo vừa bị lừa chuyển 45.000.000đ đang tẩu tán qua 3 tầng ví trong 8 phút → Dựng Money-Trail Graph & khóa khẩn cấp.
  7. `kyb-ghost-merchant`: Hồ sơ quầy có thông tin địa chỉ sai lệch & dùng chung thiết bị với 5 tài khoản khác → Cờ đỏ *"Merchant ma"* + 1 ca hồ sơ sạch để duyệt cấp QR/Soundbox.
- [ ] **T1.5 `[CORE]` Multi-Judge Session Isolation:** Gắn `session_id` vào toàn bộ bảng Sandbox/Workflow + middleware đọc `X-Demo-Session` (hoặc `?session=` cho SSE) + tự seed 7 kịch bản cho phiên mới + `POST /api/sandbox/reset` chỉ reset đúng `session_id` + **Session Janitor** tự dọn session không hoạt động > 24 giờ.
- [ ] **T1.6 `[UI-DOC]` Bộ ảnh mẫu tĩnh (Sample Assets):** Chuẩn bị 100% ảnh giả lập trong `public/samples/` (1 ảnh Fake Bill mẫu, 1 ảnh Bill thật kẹt NAPAS mẫu, 1 bộ ảnh CCCD/GPKD/Mặt tiền quán giả lập) và tích hợp nút chọn ảnh mẫu **1-click** ngay trong khu vực Upload của Playbook 2 & Playbook 4.

---

### Epic 2: Ngôn ngữ `FinQL`, Trình Biên dịch Spec, Mask-on-Read & Background Worker (`FE-01`)
*Mục tiêu: Hoàn thành "vũ khí kỹ thuật" lõi — EBNF phẳng không bug parser, Read-Only tuyệt đối, Mask-on-Read, Sequential Saga và TTL Reaper.*

- [ ] **T2.1 `[CORE]`** Triển khai `src/shared/finql-spec.ts`: định nghĩa schema `FinQLQuerySpec` (4 loại: `IDENTITY_CLUSTER`, `RECONCILE_TXN`, `TRACE_MONEY_TRAIL`, `VERIFY_MERCHANT_KYB`) và hàm biên dịch xác định `compileSpecToFinQL(spec) -> string` phát sinh biểu thức phẳng.
- [ ] **T2.2 `[CORE]`** Viết bộ phân tích cú pháp tại `src/server/finql/lexer.ts` và `src/server/finql/parser.ts` tuân thủ **ngữ pháp EBNF khép kín** trong `architecture.md` (`ConditionExpr` phẳng nối `AND`, **không hỗ trợ lồng ngoặc** trong Release 1.0).
- [ ] **T2.3 `[CORE]`** Viết `src/server/finql/validator.ts`: từ chối ngay mọi lệnh chứa từ khóa ghi/xóa (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `EXEC`, `;`), giới hạn `DEPTH <= 4 HOPS` và độ phức tạp truy vấn.
- [ ] **T2.4 `[CORE]`** Viết `src/server/finql/pii-masker.ts` phục vụ **Mask-on-Read (`applyRbacPiiMask(payload, actorRole)`)** cho 4 vai trò (`CSKH_TIER1`, `COUNTER_KYB`, `RISK_OPS_TIER2`, `CUSTOMER_HANDOFF`) — dùng cả tại **API & SSE Response Serializer** lẫn bước **Zero-PII-to-LLM (`'CSKH_TIER1'`)** trước khi gọi LLM.
- [ ] **T2.5 `[CORE]`** Viết `src/server/finql/executor.ts`: nhận AST đã duyệt → điều phối truy vấn tới `createFintechAdapter(sessionId)` → chuẩn hóa `getTransaction3Way() === null` thành trạng thái **`NOT_FOUND_IN_LEDGER`** → lưu kết quả gốc nội bộ kèm `sensitivity_level`.
- [ ] **T2.6 `[CORE]`** Viết `src/server/engine/worker.ts`: Background Worker Loop (nhịp 300ms, bọc `try/catch` chặt chẽ + cập nhật `lastWorkerHeartbeatAt`):
  - Claim `QUEUED` (kiểm tra `depends_on_task_id` đã `SUCCEEDED` cho Sequential Step-Chaining) hoặc thu hồi Zombie Task quá hạn `lease_expires_at`.
  - Chuyển trạng thái chuẩn (`QUEUED → VALIDATING → RUNNING → SUCCEEDED / RETRYING / FAILED_VALIDATION / DEAD_LETTERED`).
  - Phát sự kiện realtime qua **SSE Event Broadcaster** (áp dụng **Mask-on-Read** theo `subscriber.role` của từng client kết nối).
- [ ] **T2.7 `[CORE]`** Viết unit test tự động kiểm chứng: (a) Prompt/SQL Injection bị chặn ở Lexer/AST; (b) **Mask-on-Read & Zero-PII-to-LLM** giữ nguyên dữ liệu gốc nội bộ nhưng che cho `CSKH_TIER1`, mở (+ `PII_UNMASKED_VIEW`) cho `RISK_OPS_TIER2`, và không bao giờ đưa PII thô vào prompt/văn bản LLM; (c) Worker retry, lease recovery, khóa ngoại phức hợp SQLite & `appendAuditLog()` hash-chain an toàn khi ghi song song.
- [ ] **T2.8 `[CORE]` TTL Expiration Reaper + Nút "Simulate TTL Expiry":** Thêm vòng quét mỗi **5–10 giây** trong Worker kiểm tra `customer_handoffs WHERE status = 'PENDING' AND expires_at < NOW()` → tự động kích hoạt Compensating Rollback (`k-1 → 1`); kèm endpoint `POST /api/handoff/:token/expire-now` để BGK kiểm chứng Rollback do khách bỏ dở ngay trong 1 click.

---

### Epic 3: AI Tầng 1 (`IAiProvider` Bedrock/Gemini, Hybrid Vision, Policy Engine, Copilot & Fallback) (`FE-02`)
*Mục tiêu: Tận dụng Amazon Bedrock ($20 AWS) hoặc Gemini qua `IAiProvider` sạch sẽ, Zero-PII-to-LLM và bất tử trước lỗi quota.*

- [ ] **T3.1 `[AI-API]`** Xây dựng lớp trừu tượng `src/server/ai/provider.ts` (`IAiProvider`: `generateStructuredSpec`, `analyzeImage`, `synthesizeText`), `src/server/ai/bedrock-client.ts` (`@aws-sdk/client-bedrock-runtime` `ConverseCommand` cho Amazon Nova Lite/Pro hoặc Claude 3.5 Haiku) và `src/server/ai/gemini-client.ts` (`@google/genai` làm phương án chuyển đổi dự phòng, timeout cứng `15s`).
- [ ] **T3.2 `[AI-API]`** Xây dựng `src/server/ai/spec-generator.ts`: dùng `IAiProvider.generateStructuredSpec()` chuyển đổi sự kiện ticket/câu hỏi tiếng Việt thành `FinQLQuerySpec` → gọi `compileSpecToFinQL()` → đẩy bản ghi vào bảng `tasks`.
- [ ] **T3.3 `[AI-API]`** Xây dựng `src/server/ai/vision-analyzer.ts`:
  - **Playbook 2 — Hybrid Fake Bill Forensics (2 Lớp):** Lớp 1 `IAiProvider.analyzeImage()` trích xuất `txn_id`, số tiền, thời gian và bất thường trực quan → Lớp 2 `FinQL RECONCILE TXN` kiểm chứng Sổ cái (`NOT_FOUND_IN_LEDGER` hoặc lệch số tiền = khẳng định 100% Fake Bill).
  - **Playbook 4 — Counter KYB OCR:** Bóc tách thông tin từ ảnh CCCD, GPKD, ảnh mặt tiền quán (hỗ trợ cả ảnh mẫu 1-click và ảnh tải lên).
- [ ] **T3.4 `[AI-API]` (Sáng Ngày 3 — 28/11)** Xây dựng `src/server/engine/policy-engine.ts`: đánh giá dữ liệu trả về từ `tasks` theo **Ma trận Policy-as-Code 3 tầng** (Tầng 1: Hard Blockers / Auto-Escalate ATO; Tầng 2: Deterministic Accounting Rules; Tầng 3: Human Decision Points) — hoàn tất ngay sáng Ngày 3 để nối API/SSE PB1 & PB3 không bị nghẽn phụ thuộc.
- [ ] **T3.5 `[AI-API]`** Xây dựng `src/server/ai/copilot-agent.ts`:
  - **Bắt buộc Zero-PII-to-LLM:** Trước khi đưa `tasks.result_payload` vào `IAiProvider.synthesizeText()` để viết `tickets.decision_brief_json` hoặc trả lời Chat, luôn chạy `applyRbacPiiMask(raw, 'CSKH_TIER1')` để không bao giờ rò rỉ CCCD/SĐT thô vào văn bản tự do.
  - Xử lý **Copilot Chat theo mô hình Async `202 Accepted` (< 200ms)**: trả ngay `{ runId, taskId }`, đẩy tiến trình qua SSE (*Sinh truy vấn FinQL → Thực thi Sandbox → Tổng hợp câu trả lời có trích dẫn `task_id`*).
- [ ] **T3.6 `[AI-API]` Rate Limiter 2 Tầng + Universal Graceful AI Fallback:**
  - **Rate Limit 2 tầng:** **`40 req AI / 10 phút / session_id`** (chống spam từng phiên) và **`250 req AI / 10 phút / IP`** (bảo vệ nhưng **không bóp nhầm Corporate NAT Wi-Fi** khi 7 Giám khảo chấm cùng chỗ tại MoMo / The Adora).
  - **Universal Fallback cho TẤT CẢ route AI:** Khi Bedrock/Gemini trả `429`/`500`/timeout `> 15s`, tự động chuyển sang Rule-based Spec Generator / Grounded Template / Pre-computed Analysis kèm cờ `aiMode: "fallback"` để không bao giờ crash.

---

### Epic 4: Tầng 2 Safe Saga Executor, Customer Handoff & REST/SSE APIs (`FE-03` – `FE-06`)
*Mục tiêu: Hoàn tất toàn bộ luồng thực thi tuần tự qua `saga_steps`, Saga 2 Pha, Customer Handoff và Healthcheck thật.*

- [ ] **T4.1 `[CORE]`** Xây dựng `src/server/engine/saga-orchestrator.ts` dùng bảng **`saga_steps` + Sequential Step-Chaining** (`Step k SUCCEEDED → enqueue Step k+1`; lỗi hết retry → Rollback ngược `k-1 → 1`):
  - **Playbook 1 (2-Phase Consolidation Saga):** Step 1 Lock A → Step 2 Internal Ledger Transfer → Step 3 Revoke Bank Tokens → Step 4 Stage `PENDING_PHONE_BINDING` (TTL 30p) + sinh SHA-256 `token_hash` & lưu `demo_handoff_token` để nút Demo mở được Modal → Pause (`WAITING_CUSTOMER`). Nhận Webhook xác thực khách hàng → Resume Step 5 Bind New Phone (`ACTIVE`) → Step 6 Soft-Close A (`CLOSED_CONSOLIDATED`) → Step 7 Audit & Close.
  - **Playbook 2:** Saga Hoàn tiền (`REFUND`) / Gạch nợ bù (`RETRY_SETTLEMENT`) / Gửi cảnh báo Fake Bill (có `NOT_FOUND_IN_LEDGER` và `idempotency_key`).
  - **Playbook 3:** Saga `EMERGENCY_FREEZE` khóa đồng loạt các ví đích trong Money-Trail Graph + liên thông tạo `run_id` con từ Playbook 1 khi ATO > 80%.
  - **Playbook 4 *(Should-Have Lightweight)*:** Saga tạo Merchant, cấp mã QR & liên kết Loa báo tiền (Soundbox).
- [ ] **T4.2 `[AI-API]`** Triển khai REST & SSE endpoints tại `src/server/routes/api.ts` (đọc `X-Demo-Session` + `X-Actor-Role`, qua **Mask-on-Read Serializer** + ghi `PII_UNMASKED_VIEW` cho `RISK_OPS_TIER2`):
  - `/api/tickets`, `/api/runs/:runId` (trả kèm `demo_handoff_token` nếu đang `PENDING`), `/api/runs/:runId/stream?session=...&role=...` (SSE)
  - `/api/copilot/chat` (`202 Accepted`), `/api/finql/execute`, `/api/tasks`
  - `/api/runs/:runId/approve`, `/api/runs/:runId/escalate-scam`
  - **`/api/handoff/:token/*` (`/`, `/check-phone`, `/verify`, `/expire-now`):** Tự tra `session_id` từ bảng `customer_handoffs` theo `token_hash` (không bắt buộc header `X-Demo-Session` để mở được ở tab mới/điện thoại).
  - `/api/sandbox/inject/:scenarioId`, `/api/sandbox/reset` (reset theo `session_id`)
- [ ] **T4.3 `[AI-API]` Endpoint `GET /api/health` (kèm Worker Heartbeat check) & `/robots.txt`:** Kiểm tra DB + `Date.now() - lastWorkerHeartbeatAt < 5000` (trả `503` nếu Worker kẹt) + `aiProvider` (`bedrock`/`gemini`), và phục vụ `/robots.txt` (`User-agent: * / Disallow: /`).

---

### Epic 5: Giao diện Unified Ops Workspace (3 Cột), Guided Tour & Customer Handoff (`FE-02` – `FE-07`)
*Mục tiêu: Dựng khung UI bằng Mock Data song song từ Ngày 1–3; cắm API/SSE thật vào Ngày 4; tối ưu trải nghiệm chấm thi 2 phút cho BGK.*

- [ ] **T5.1 `[UI-DOC]`** Xây dựng `WorkspaceShell.tsx`: tự sinh `session_id` (`localStorage`), thanh điều hướng trên cùng gồm **Role Switcher** (`CSKH Tier 1` / `Risk Ops Tier 2` / `Chuyên viên Quầy` — gọi API/SSE refetch thấy Mask-on-Read đổi tức thì), nút mở **Task & RunId Monitor**, nút **Reset Sandbox** (theo phiên hiện tại).
- [ ] **T5.2 `[UI-DOC]`** Xây dựng `TicketQueuePane.tsx` (Cột trái): danh sách ticket theo độ ưu tiên (`P0_SCAM_FREEZE`, `P1_CONSOLIDATION`, `P1_MONEY_STUCK`, `P2_KYB`) + thanh **1-Click Scenario Simulator** cho 7 kịch bản demo.
- [ ] **T5.3 `[UI-DOC]`** Xây dựng `CaseDetailPane.tsx` (Cột giữa) thích ứng thông minh theo từng Playbook:
  - *Playbook 1:* Bảng so sánh 2 ví, Ma trận Policy 3 tầng, thanh tiến trình **Saga 2 Pha** (từ `saga_steps`, hiển thị rõ Rollback khi lỗi/hết TTL) và nút **`[Mở màn hình Khách hàng (Customer Handoff)]`** dùng `demo_handoff_token`.
  - *Playbook 2:* Khu vực tải ảnh Bill + nút **Chọn ảnh mẫu 1-click (Fake Bill / NAPAS Stuck)** + thẻ kết quả **Hybrid Forensics 2 lớp** (Vision OCR + `NOT_FOUND_IN_LEDGER` / 3-Way Table).
  - *Playbook 3:* Biểu đồ trực quan **Money-Trail Graph** (tô đỏ theo risk score) + nút **`[PHONG TỎA KHẨN CẤP]`**.
  - *Playbook 4 (Lightweight):* Nút chọn **bộ ảnh mẫu KYB 1-click** / upload + Form AI điền gọn + cờ đỏ *"Merchant ma"* + thẻ xem trước QR & Soundbox.
  - Khung **Human-in-the-Loop Approval Bar** (chỉ mở khi không bị Hard Blocker & đúng RBAC role).
- [ ] **T5.4 `[UI-DOC]`** Xây dựng `CopilotFinqlPane.tsx` (Cột phải — 3 Tab):
  - *Tab 1 — Copilot Chat:* Hỏi đáp tiếng Việt phản hồi `< 200ms` (`202 Accepted`), hiển thị thanh tiến trình SSE từng bước + badge `task_id` + huy hiệu `Fallback Mode` nếu kích hoạt.
  - *Tab 2 — FinQL Console:* Xem câu lệnh `FinQL` AI biên dịch từ Spec; cho phép `RISK_OPS_TIER2` sửa và chạy trực tiếp (thử gõ `DELETE`/`UPDATE` để thấy AST Validator chặn ngay).
  - *Tab 3 — Tasks & Audit Trace:* Bảng live `tasks` + `saga_steps` cập nhật realtime qua SSE + chuỗi `audit_logs` (gồm dòng `PII_UNMASKED_VIEW`).
- [ ] **T5.5 `[UI-DOC]`** Xây dựng `CustomerHandoffModal.tsx` (Màn hình di động Role Khách hàng):
  - Hiển thị thông tin đã che PII, bộ đếm ngược TTL và nút **"Mô phỏng hết hạn TTL (Expire Now)"** để BGK test Rollback tức thì.
  - Ô nhập SĐT chính chủ mới + kiểm tra trùng tức thời + xác thực kép (**SMS OTP** + **Face/NFC**).
- [ ] **T5.6 `[UI-DOC]` Thanh "Judge 2-Minute Guided Tour":** Xây dựng `GuidedTourBanner.tsx` (có thể thu gọn) đánh dấu rõ 4 nút trải nghiệm ăn điểm nhất khớp 1-1 với tờ HDSD A4 PDF (1. Chặn `DELETE` trên FinQL; 2. Role Switcher Mask-on-Read; 3. PB1 Saga + Handoff/TTL Rollback + PB1→PB3 ATO; 4. PB2 Hybrid Fake Bill).

---

### Epic 6: AWS Lightsail Infra, CI/CD Freeze Kill-Switch, Kiểm thử & Đóng băng
- [ ] **T6.0a `[AI-API]` (Chiều Ngày 2 — 45 phút) Khởi tạo AWS Lightsail & Caddy HTTPS:** Tạo **AWS Lightsail Ubuntu 24.04 (`ap-southeast-1` Singapore, `2GB RAM $12/mo` hoặc `1GB $7/mo`)**, gắn Static IP + mở port `80`/`443` + trỏ tên miền `.id.vn`/DuckDNS, cài Docker + tạo `docker-compose.yml` (`stop_grace_period: 15s`, volume `./data:/app/data`) + `Caddyfile` (`flush_interval -1` cho SSE) + `.env.prod`.
- [ ] **T6.0b `[AI-API]` (Tối Ngày 2 — 30 phút) Thiết lập `Dockerfile`, `.dockerignore` & GitHub Actions CI/CD (`.github/workflows/ci-cd.yml`):** Gồm CI Secret Leak Guard (`.env*`, `AIza...`, `AKIA...`), `tsc --noEmit && npm run lint && npm test && npm run build`, biến **`FREEZE_DEPLOY`** Kill-Switch, push `ghcr.io`, SSH deploy + **Auto-Rollback** nếu `/api/health` lỗi, và deploy **Walking Skeleton HTTPS** lên Live URL. Ngày 6 bật **UptimeRobot** ping 5 phút/lần.
- [ ] **T6.1 `[AI-API]`** Kiểm thử bộ ca biên bảo mật & vận hành (Ngày 5):
  1. Thử gõ `DELETE` / `UPDATE` / Prompt Injection vào Chat và FinQL Console → Trả `FAILED_VALIDATION`.
  2. Chuyển vai trò `CSKH_TIER1` ↔ `RISK_OPS_TIER2` → Xác nhận **Mask-on-Read** đổi tức thì mà không mất dữ liệu gốc, ghi `PII_UNMASKED_VIEW`, và xác nhận **Zero-PII-to-LLM** (văn bản `Decision Brief` & `Copilot Chat` không chứa CCCD/SĐT thô).
  3. **Multi-Session Isolation & Tab Handoff:** Mở 2 tab ẩn danh, bấm `Reset Sandbox` ở Tab 1 → Tab 2 giữ nguyên; mở link `/api/handoff/:token` ở tab mới không gửi `X-Demo-Session` vẫn hoạt động bình thường.
  4. **Rate Limit 2 Tầng (NAT Wi-Fi):** Xác nhận 7 phiên giả lập trên cùng IP (tối đa 250/10m/IP) không bị bóp nhầm; vượt 40 req/10m trên cùng `session_id` mới bị giới hạn.
  5. Bấm đúp nút Duyệt (Double-Click) → Xác nhận `idempotency_key` chặn thực thi lần 2; chạy `saga-rollback-fault` & bấm **"Simulate TTL Expiry (`Expire Now`)"** → Rollback ngược `k-1 → 1`.
  6. Chạy `duplicate-ato-scam` → Tự khóa gộp và tạo `run_id` liên thông sang Playbook 3.
  7. Stress test **Graceful AI Fallback** & **CI/CD `SIGTERM`**: Tắt/làm sai key Bedrock/Gemini → `aiMode: "fallback"` chạy mượt; restart container qua `docker compose up -d` → `SIGTERM` chốt WAL sạch, không mất dữ liệu SQLite.
  8. Test ảnh mẫu 1-click & upload ảnh thật ở PB2 (`NOT_FOUND_IN_LEDGER` Fake Bill) & PB4; chạy `npx tsc --noEmit && npm run build && npm run lint` sạch 0 lỗi.
- [ ] **T6.2 `[AI-API]`** Deploy bản Final qua CI/CD lên AWS Lightsail (ngày `01/12`), kiểm tra console/SSE trên 2 trình duyệt ẩn danh, `/robots.txt` và xác nhận AWS Billing Budget Alert (`$12/$16`) an toàn trong mức `$20`.

---

### Epic 7: Đóng gói 4 Hồ sơ Bắt buộc & Kích hoạt `FREEZE_DEPLOY = true` (`02/12 – 03/12/2026`)
*Tuân thủ tuyệt đối Điều 10, Điều 12 và Điều 31 Thể lệ MoMo Tech Contest 2026.*

- [ ] **T7.1 `[UI-DOC]`** Viết **File HDSD 1 trang A4 (PDF)** (khớp 1-1 với *Judge 2-Minute Guided Tour*, chứa Live URL HTTPS và hướng dẫn test nhanh 4 bước).
- [ ] **T7.2 `[UI-DOC]`** Thiết kế **Slide Thuyết trình tối đa 10 trang (PDF — BẢN CHUẨN CHUNG KẾT, KHÔNG ĐƯỢC SỬA SAU KHI NỘP)** — *dựng khung nội dung từ Ngày 3–4, chèn screenshot thật vào Ngày 6*:
  - *Slide 1–3:* Thông điệp *"Human Centered. AI Powered"*, 5 Nỗi đau Fintech, Giải pháp **ClearDesk FinQL** (1 Lõi — 4 Playbooks).
  - *Slide 4–6:* Kiến trúc **Zero-Invasion Overlay** + `IFintechCoreAdapter`, **`FinQL` Spec Compiler + Worker (`tasks`/`saga_steps`)**, **Saga 2 Pha + Soft-Consolidation + Customer Handoff**.
  - *Slide 7–10:* Screenshot thật (PB1→PB3 ATO, Hybrid Fake Bill `NOT_FOUND_IN_LEDGER`, KYB), Bảo mật (**Mask-on-Read, Zero-PII-to-LLM**, Hash-Chain, Fallback), Tác động AHT & Lộ trình tích hợp MoMo (kèm kiến trúc AWS/Bedrock).
- [ ] **T7.3 `[UI-DOC]`** Quay **Video Demo chạy thật ≤ 3 phút (MP4 — khuyến nghị ≤ 2 phút 45 giây)** bao phủ: Mở bài (0:25) → PB1 + Handoff (0:50) → PB1→PB3 ATO + chặn `DELETE` (0:40) → PB2 Hybrid Fake Bill + PB4 (0:35) → Chốt tác động (0:15).
- [ ] **T7.4 `[CORE]`** Hoàn thiện `README.md` (khai báo đầy đủ: cách chạy, kiến trúc, dữ liệu giả lập ẩn danh, thư viện mã nguồn mở, công cụ AI & hạ tầng tài trợ **`Kiro IDE (AWS)`**, **`AWS Lightsail / Amazon Bedrock` (AWS & G-AsiaPacific Vietnam)**, tài sản có sẵn) và đóng gói `.zip` qua **`git archive --format=zip HEAD`** (hoặc workflow `build-submission-zip.yml`) — **loại trừ hoàn toàn `node_modules`, `dist`, `.env`, `.env.*`, `*.db`, `*.db-wal`, `*.db-shm`, `.git`**, kiểm tra giải nén & chạy `npm start` thành công trên máy trắng.
- [ ] **T7.5 `[ALL]`** Nộp toàn bộ 4 thành phần lên cổng nộp bài trước **20:00 ngày 03/12/2026** (trừ hao 4 tiếng trước hạn chót `23:59:59`).
- [ ] **T7.6 `[ALL]`** **ĐÓNG BĂNG HỆ THỐNG (`FREEZE_DEPLOY = true`):** Bật `vars.FREEZE_DEPLOY = true` trên GitHub Actions từ **20:00 ngày 03/12/2026** đến hết **11/12/2026** để khóa cứng mọi lượt deploy lên Live URL đã nộp; chỉ theo dõi UptimeRobot & AWS Budget Alert.

---

## 3. Lịch trình Song song 7 Ngày (Parallel Critical Path & Daily Gates)

| Ngày | `[CORE]` (Backend / `FinQL` / Saga) | `[AI-API]` (AI / API / AWS Infra) | `[UI-DOC]` (Frontend / Slide / Video) | Mốc Kiểm chứng (Daily Gate) |
| :--- | :--- | :--- | :--- | :--- |
| **Ngày 1 (26/11)** | Chốt `src/shared/types.ts` (trưa) + DB Store `SQLite WAL` (khóa ngoại phức hợp, `saga_steps`, `SIGTERM` WAL flush) + `IFintechCoreAdapter` (`T0.3`, `T0.4`, `T1.1`–`T1.3`, `T1.5`) | Thiết lập Kiro Steering + AWS Budget (`$12/$16`) + Test Bedrock 10p (`T0.5`) + `Dockerfile` + `server.ts` + `/api/health` + `IAiProvider` (`T0.1`, `T0.2`, `T3.1`, `T4.3`) | Dựng khung UI 3 cột (`WorkspaceShell`, `TicketQueuePane`) chạy bằng mock JSON (`T5.1`, `T5.2`) | Xong `shared/types.ts`, Kiro Steering, chốt `AI_PROVIDER=bedrock\|gemini`, đăng ký đội thi |
| **Ngày 2 (27/11)** | `FinQL` Spec Compiler + Lexer/Parser phẳng + AST Validator + PII Mask-on-Read (`T2.1`–`T2.5`) | 7 Scenarios Seed (`T1.4`) + `spec-generator` (`T3.2`) + **Setup AWS Lightsail + Caddy + CI/CD & Deploy Walking Skeleton HTTPS (`T6.0a`, `T6.0b`)** | Dựng UI Playbook 1 + `CustomerHandoffModal` + `CopilotFinqlPane` 3 tab (`T5.3` PB1, `T5.4`, `T5.5`) | Live URL HTTPS chạy xanh `/api/health` qua CI/CD; `FinQL` chặn `DELETE` |
| **Ngày 3 (28/11)** | Background Worker (Lease/Retry/TTL Reaper/Session Janitor/SSE) + Saga PB1 (`demo_handoff_token` & Rollback) + PB3 (`T2.6`, `T2.8`, `T4.1` PB1 & PB3) | **Hoàn tất `policy-engine.ts` (`T3.4` sáng Ngày 3)** + REST/SSE APIs cho PB1 & PB3 + Rate Limit 2 tầng & Universal Fallback (`T3.6`, `T4.2` PB1/PB3) | Dựng UI PB3 (**Money-Trail Graph**) + Bộ ảnh mẫu `public/samples/` (`T1.6`) + Khung nháp 10 Slide (`T7.2` khung) | **Nối thông End-to-End PB1 → Customer Handoff & PB1 → PB3 ATO** |
| **Ngày 4 (29/11)** | Saga PB2 + PB4 (tinh gọn nếu cần) + Unit Test bảo mật, **Zero-PII-to-LLM**, khóa ngoại phức hợp & Hash-chain (`T2.7`, `T4.1` PB2 & PB4) | `vision-analyzer` (Hybrid 2 lớp) + `copilot-agent` (**Zero-PII-to-LLM** + `202` SSE) + API PB2/PB4 (`T3.3`, `T3.5`, `T4.2` đủ) | Nối API thật cho UI PB2 (Fake Bill + 3-Way) + PB4 (KYB) + **Judge Guided Tour** (`T5.3` PB2/PB4, `T5.6`) | Chạy thông đủ 4 Playbooks trên môi trường thật |
| **Ngày 5 (30/11)** | Fix bug tích hợp, kiểm chứng Multi-Session Isolation & `SIGTERM` WAL checkpoint | Kiểm thử toàn bộ ca biên (NAT Wi-Fi Rate Limit, Handoff không cần header, Stress test Fallback khi tắt key AI) (`T6.1`) | Hoàn thiện UI polish + Viết xong bản nháp 10 Slide PDF & HDSD A4 (`T7.1`, `T7.2`) | **FEATURE FREEZE** (không thêm tính năng mới sau tối `30/11`) |
| **Ngày 6 (01/12)** | Review code sạch, hoàn thiện `README.md` (khai báo Kiro IDE + AWS/Bedrock) (`T7.4`) | Push `main` deploy Final qua CI/CD (kiểm tra Auto-Rollback) + bật **UptimeRobot** + check AWS Budget (`T6.0b`, `T6.2`) | Chụp screenshot thật vào 10 Slide PDF + Quay bản nháp Video Demo < 3 phút (`T7.2`, `T7.3`) | Live URL HTTPS ổn định 100%, không lỗi console/SSE |
| **Ngày 7 (02–03/12)** | Đóng gói `.zip` sạch bằng `git archive` & test giải nén chạy `npm start` trên máy trắng (`T7.4`) | Kiểm tra cuối cùng AWS Budget (`$12/$16`) + Smoke test Live URL | Chốt 10 Slide PDF, HDSD A4, Video MP4 < 2p45s → **Nộp trước 20:00 ngày 03/12** (`T7.1`–`T7.5`) | **NỘP BÀI & BẬT `FREEZE_DEPLOY = true` ĐẾN `11/12/2026` (`T7.6`)** |
