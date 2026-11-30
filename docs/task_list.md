# PROJECT TASK LIST & 7-DAY PARALLEL EXECUTION PLAN

**Dự án:** ClearDesk FinQL — Trợ lý AI Đa tác nhân, `FinQL` Engine & Saga Orchestrator  
**Tham chiếu:** `vision-scope.md` (`v1.3`) · `architecture.md` (`v1.3`) · `infrastructure.md` (`v1.3`)  
**Phiên bản:** `1.3 (Cập nhật: 29/11/2026)` · **Khung thời gian:** `26/11/2026` → Hạn chót nộp bài `23:59:59, 03/12/2026` (Đóng băng đến `11/12/2026`)

---

## 1. Phân công Luồng Công việc Song song (Contract-First + Kiro Spec-Driven — Team 2–3 Thành viên)

Để tránh dồn việc Frontend vào 3 ngày cuối, cả 3 luồng làm việc **song song ngay từ Ngày 1** dựa trên hợp đồng dữ liệu `src/shared/types/*` (chốt vào trưa Ngày 1). `[UI-DOC]` dựng khung UI và 10 Slide nháp bằng Mock JSON từ chiều Ngày 1 → Ngày 3, sau đó cắm API/SSE thật vào Ngày 4:

| Ký hiệu Role   | Vai trò phụ trách                             | Phạm vi mã nguồn & đầu ra chính                                                                                                              |
| :------------- | :-------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| **`[CORE]`**   | Backend Core, `FinQL`, Worker & Saga          | `src/shared/*`, `src/server/db/*`, `src/server/finql/*`, `src/server/engine/*`, `src/server/adapter/*`, `tests/*`, `SIGTERM` WAL flush       |
| **`[AI-API]`** | AI Orchestration, Express API & AWS Infra     | `Dockerfile`, `deploy/*`, `.github/workflows/*`, `src/server/ai/*`, `policy-engine.ts`, `src/server/http/*`, `/api/health`, Lightsail Deploy |
| **`[UI-DOC]`** | Frontend Workspace, Sample Assets & Hồ sơ thi | `public/samples/*`, `src/client/*`, `index.html`, 10 Slide PDF (từ Ngày 3–4), HDSD A4, Video Demo, `README.md`                               |

_(Nếu đội chỉ có 2 thành viên: gộp `[CORE]` + `[AI-API]` cho Backend Lead, còn Frontend Lead phụ trách `[UI-DOC]` và hỗ trợ nối API)._

> **Quy tắc Kiro IDE ($40/người × 2–3 người) & MoSCoW Guardrail:**
> - **Tiết kiệm credit Kiro:** Chỉ đưa quy tắc cốt lõi vào `AGENTS.md` (tự nạp qua `.kiro/steering/agents-harness.md`), tách `.kiro/specs/` theo 3 luồng độc lập; **KHÔNG** nhồi cả 4 file tài liệu dài vào mọi chat và **KHÔNG** bật Kiro Hook gọi LLM mỗi lần bấm Save (`Ctrl+S`) — chạy `npm run typecheck && npm test` qua terminal miễn phí.
> - **MoSCoW cứng:** Playbook 1 → Playbook 3 (ATO Escalation + Customer Handoff), Playbook 2 (Hybrid Fake Bill + 3-Way), Lõi `FinQL` + **Tiền kiểm NĐ 13/2023** là **Must-Have 100% không lỗi**; **Playbook 4 (Thừa kế Tài sản Ví điện tử 2 Pha — Digital Estate Settlement)** hoàn thiện chuẩn pháp lý Việt Nam (BLDS 2015, Luật Công chứng 2024, TT 40/2024/TT-NHNN) và **Feature Freeze đúng tối Ngày 5 (`30/11`)**.

---

## 2. Danh sách Công việc Chi tiết (Work Breakdown Structure)

### Epic 0: Thủ tục Cuộc thi, Kiro Steering & Kiểm chứng AWS Ngày 1 (Ưu tiên P0 — 26/11 – 27/11)

- [x] **T0.1 `[ALL]`** Kiểm tra xác nhận đăng ký đội thi hợp lệ từ email `techday@mservice.com.vn` trước hạn đóng đăng ký **23:59:59, 27/11/2026**.
- [x] **T0.2 `[ALL]`** Rà soát đề thi; nếu có câu hỏi làm rõ đề, gửi email về `techday@mservice.com.vn` trước **23:59:59, 27/11/2026**.
- [x] **T0.3 `[CORE]`** _(DONE 27/11/2026)_ Cập nhật `index.html`, `package.json` (giữ `tsx` trong `dependencies`), `tsconfig.client.json` / `tsconfig.server.json` (khóa biên import), `eslint.config.js`, `.env.example` (`AI_PROVIDER`, `BEDROCK_PROXY_URL`, `BEDROCK_PROXY_SECRET`, `BEDROCK_MODEL_ID=apac.amazon.nova-lite-v1:0`, `GEMINI_API_KEY` đều để rỗng — zero static AWS keys, kèm `APP_DOMAIN`, `PORT=3000`, `SQLITE_DB_PATH`, `SESSION_TTL_HOURS=24`) và kiểm tra `src/server/index.ts` & `src/server/app.ts` chạy Express + Vite trên Port 3000 kèm **Graceful Shutdown (`SIGTERM`/`SIGINT`)** dừng Worker và gọi `closeDb()`.
- [ ] **T0.4 `[CORE]`** **Chốt hợp đồng kiểu dữ liệu dùng chung (`src/shared/types/*` & `src/shared/mocks/ui-fixtures.ts`)** (RBAC Roles hợp nhất `CSKH_TIER1` / `RISK_OPS_TIER2` / `CUSTOMER_HANDOFF`, `DemoSession`, Ticket, Run, Task kèm `step_order`/`sensitivity_level`, `SagaStep`, Approval, CustomerHandoff kèm `demo_handoff_token`, AuditLog, `NOT_FOUND_IN_LEDGER`, Canonical Sandbox Entities gồm `estate_obligations` & `is_sensitive_flagged`).
- [x] **T0.5 `[ALL]` _(DONE 27/11/2026)_ Thiết lập Kiro Steering, AWS Budget & Chốt `IAiProvider`:**
  - Kích hoạt Kiro IAM Identity Center, hoàn thiện `AGENTS.md` harness (nạp tự động qua `.kiro/steering/agents-harness.md`) & tách 3 `.kiro/specs/`.
  - Đặt AWS Billing Budget Alerts bảo vệ quỹ $20 AWS (cấm Lightsail Container Service, ALB, NAT Gateway, RDS, ECR).
  - Kiểm chứng thành công **Amazon Bedrock Nova Lite (`apac.amazon.nova-lite-v1:0`)** qua **AWS Lambda Proxy (`cleardesk-bedrock-proxy`, Execution Role: `hackathon-bedrock-lambda`, độ trễ ~378ms, zero static AWS keys)** → chốt `AI_PROVIDER=bedrock`.

---

### Epic 1: Lớp Dữ liệu Bền vững, Session Isolation & Bộ Giả lập Lõi Fintech (`FE-07`)

_Mục tiêu: Hoàn tất hạ tầng SQLite WAL cô lập theo `session_id` (7 Giám khảo không đụng độ nhau), mô hình `estate_obligations` & bộ ảnh mẫu tĩnh 1-click._

- [ ] **T1.1 `[CORE]`** Xây dựng `src/server/db/schema.sql`, `client.ts` và `repositories/*` dùng **`better-sqlite3` (SQLite WAL)** cho **Workflow Plane** (`demo_sessions`, `tickets`, `runs`, `tasks`, `saga_steps`, `approvals`, `customer_handoffs`, `audit_logs`) với `UNIQUE(session_id, idempotency_key)`. Bọc `appendAuditLog()` trong **1 transaction ghi tuần tự (`BEGIN IMMEDIATE`)** theo `session_id` để chống rẽ nhánh hash-chain khi chạy song song.
- [ ] **T1.2 `[CORE]`** Định nghĩa giao diện không xâm lấn `IFintechCoreAdapter` và factory `createFintechAdapter(sessionId)` tại `src/server/adapter/interface.ts` tách rõ nhóm **Read-Only** (`auditEstateClaim`, `findIdentityCluster`, `getTransaction3Way`, `traceMoneyTrail`, `checkPhoneAvailability`) và **Governed Write** (bắt buộc `idempotencyKey`, gồm `freezeEstateHoldAndSuspendAutoDebits`, `revertEstateHoldAndRestoreAutoDebits`, `settleEstateAndSoftClose`).
- [ ] **T1.3 `[CORE]`** Triển khai `src/server/adapter/sandbox/sandbox-adapter.ts` mô phỏng đủ 5 Microservices cô lập theo **`session_id`** (khóa chính phức hợp `(session_id, id)` và **khóa ngoại phức hợp SQLite `FOREIGN KEY (session_id, ...) REFERENCES ...(session_id, ...) ON DELETE CASCADE`**):
  - `IdentityService`: tra cứu chính xác & so khớp mờ (_CMND 9 số ↔ CCCD 12 số_, bỏ dấu tiếng Việt, cờ SIM thu hồi); bổ sung trạng thái `FROZEN_ESTATE_HOLD`, `CLOSED_ESTATE_SETTLED` và cờ nhạy cảm `is_sensitive_flagged` / `sensitive_flag_reason` (VD: tài khoản VIP `ACC-VIP-999` phục vụ demo Tiền kiểm NĐ 13/2023).
  - `CoreLedgerService`: sổ cái append-only (`DEBIT/CREDIT`), số dư khả dụng, Ví Trả Sau, Túi Thần Tài, Bank Tokens.
  - `NapasSwitchService`: giao dịch 3 trạng thái độc lập kèm bảng tra cứu tối thiểu `merchants`; trả `null` khi không tìm thấy `txn_id` (để Executor chuẩn hóa thành `NOT_FOUND_IN_LEDGER`).
  - `FraudGraphService`: đồ thị cạnh chuyển tiền đa tầng (_multi-hop_) kèm `target_risk_score`.
  - `EstateService`: bảng `estate_obligations` với **4 nhóm nghĩa vụ MoMo** (`PARTNER_LOAN`, `AUTO_DEBIT_BANK`, `RECURRING_SUBSCRIPTION`, `PENDING_DISPUTE_FEE`), `has_debit_authorization`, và truy vết giao dịch phát sinh sau ngày mất (`postDateTransactions`).
- [ ] **T1.4 `[AI-API]`** Xây dựng bộ dữ liệu seed mẫu ẩn danh 100% (`ACC-VIP-999` gắn `is_sensitive_flagged = 1` cho demo NĐ 13/2023) và **8 kịch bản bơm tình huống (1-Click Scenario Injector)**:
  1. `duplicate-clean`: Ví A dùng CMND 9 số + SĐT cũ mất/thu hồi SIM; Ví B dùng CCCD 12 số với SĐT tạm → Hợp nhất sạch về Ví đích/Master CIF + dừng ở `PENDING_PHONE_BINDING` để Khách tự gắn SĐT chính chủ mới.
  2. `duplicate-paylater-blocker`: Trùng CCCD nhưng ví cũ còn dư nợ Ví Trả Sau 1.250.000đ → Bị chặn cứng (`BLOCKED_POLICY`).
  3. `duplicate-ato-scam`: Kẻ gian dùng ảnh CCCD lộ lọt đòi gộp ví từ thiết bị lạ → Điểm ATO 94% → Tự leo thang sang **Playbook 3 (Emergency Freeze)**.
  4. `saga-rollback-fault`: Bật công tắc giả lập lỗi timeout ở bước 3 của Saga → Tự động chạy **Compensating Rollback** ngược (`k-1 → 1`) hoàn tiền về ví cũ an toàn.
  5. `fake-bill-napas-timeout`: Gồm 2 ca mẫu: (a) Giao dịch bị trừ ví nhưng `NAPAS_SWITCH = TIMEOUT_68` → Hoàn tiền/gạch nợ bù; (b) Ảnh bill giả bịa `txn_id` hoặc sửa số tiền → Lớp 2 `FinQL` trả `NOT_FOUND_IN_LEDGER` / lệch số tiền khẳng định 100% Fake Bill.
  6. `scam-3hop`: Khách báo vừa bị lừa chuyển 45.000.000đ đang tẩu tán qua 3 tầng ví trong 8 phút → Dựng Money-Trail Graph & khóa khẩn cấp.
  7. `estate-phase1-postmortem-fraud`: Giấy chứng tử (ngày mất `18/11/2026`) → Vision + `FinQL` phát hiện rút trộm `15.000.000đ` ngày `20/11` (`POST_MORTEM_DRAINING_ALERT` → tự mở PB3) + 4 nhóm nghĩa vụ MoMo + HTKH Advisory Card → 1-click duyệt (khóa `FROZEN_ESTATE_HOLD` + tạm dừng Auto-Debit `SUSPENDED_ESTATE`) → Step 4 Outbox phát hành Giấy xác nhận & Thông báo Gia đình.
  8. `estate-phase2-notarized-settle`: Văn bản công chứng di sản (đủ 15 ngày niêm yết) → HTKH Tier 1 trình Hội sở `RISK_OPS_TIER2` → Policy kiểm chứng Điều 59 Luật Công chứng 2024 (kèm case test `< 15 ngày` bị chặn `ERR_LEGAL_NOTICE_UNDER_15D`) & cấn trừ `PARTNER_LOAN` theo Điều 615 BLDS 2015 → Saga hủy vĩnh viễn Auto-Debit/Bank Token, chi trả ròng & đóng mềm `CLOSED_ESTATE_SETTLED`.
- [ ] **T1.5 `[CORE]` Multi-Judge Session Isolation:** Gắn `session_id` vào toàn bộ bảng Sandbox/Workflow + middleware đọc `X-Demo-Session` (hoặc `?session=` cho SSE) + tự seed các kịch bản cho phiên mới + `POST /api/sandbox/reset` chỉ reset đúng `session_id` + **Session Janitor** tự dọn session không hoạt động > 24 giờ.
- [ ] **T1.6 `[UI-DOC]` Bộ ảnh mẫu tĩnh (Sample Assets):** Chuẩn bị 100% ảnh giả lập trong `public/samples/` (**Fake Bill**, **NAPAS Timeout Bill**, **Giấy chứng tử giả lập**, **Văn bản phân chia di sản đã công chứng giả lập**) và tích hợp nút chọn ảnh mẫu **1-click** ngay trong khu vực Upload của Playbook 2 & Playbook 4.

---


### Epic 2: Ngôn ngữ `FinQL`, Trình Biên dịch Spec, Tiền kiểm NĐ 13/2023, Mask-on-Read & Worker (`FE-01`)

_Mục tiêu: Hoàn thành "vũ khí kỹ thuật" lõi — EBNF phẳng, Read-Only + Preventive NĐ 13/2023 Guard, Mask-on-Read, Sequential Saga và TTL Reaper._

- [ ] **T2.1 `[CORE]`** Triển khai `src/shared/finql/spec.ts` và `compiler.ts`: định nghĩa schema `FinQLQuerySpec` (4 loại: `IDENTITY_CLUSTER`, `RECONCILE_TXN`, `TRACE_MONEY_TRAIL`, `AUDIT_ESTATE_CLAIM`) và hàm biên dịch xác định `compileSpecToFinQL(spec) -> string` phát sinh biểu thức phẳng.
- [ ] **T2.2 `[CORE]`** Viết bộ phân tích cú pháp tại `src/server/finql/lexer.ts` và `src/server/finql/parser.ts` tuân thủ **ngữ pháp EBNF khép kín** trong `architecture.md` (`AUDIT ESTATE_CLAIM`, `ConditionExpr` phẳng nối `AND`, **không hỗ trợ lồng ngoặc** trong Release 1.0).
- [ ] **T2.3 `[CORE]`** Viết `src/server/finql/validator.ts`: từ chối ngay mọi lệnh chứa từ khóa ghi/xóa (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `EXEC`, `;` → `ERR_FINQL_MUTATION_FORBIDDEN`), giới hạn `DEPTH <= 4 HOPS`, VÀ áp dụng **Preventive NĐ 13/2023 Ticket-Bound Scope Guard** — chặn TRƯỚC khi truy vấn DB nếu truy vấn vượt ngoài phạm vi `ticket_id` đang mở (đặc biệt các tài khoản `is_sensitive_flagged = 1` như `ACC-VIP-999`) với lỗi **`ERR_FINQL_OUT_OF_TICKET_SCOPE`** (`FAILED_VALIDATION`) + ghi ngay cảnh báo đỏ **`SOC_INSIDER_THREAT_ALERT`** vào `audit_logs`.
- [ ] **T2.4 `[CORE]`** Viết `src/server/finql/pii-masker.ts` phục vụ **Mask-on-Read (`applyRbacPiiMask(payload, actorRole)`)** cho 3 actor hợp nhất (`CSKH_TIER1`, `RISK_OPS_TIER2`, `CUSTOMER_HANDOFF`) — dùng cả tại **API & SSE Response Serializer** lẫn bước **Zero-PII-to-LLM (`'CSKH_TIER1'`)** trước khi gọi LLM.
- [ ] **T2.5 `[CORE]`** Viết `src/server/finql/executor.ts`: nhận AST đã duyệt → điều phối truy vấn tới `createFintechAdapter(sessionId)` (gồm `AUDIT ESTATE_CLAIM`) → chuẩn hóa `getTransaction3Way() === null` thành trạng thái **`NOT_FOUND_IN_LEDGER`** → lưu kết quả gốc nội bộ kèm `sensitivity_level`.
- [ ] **T2.6 `[CORE]`** Viết `src/server/engine/worker.ts`: Background Worker Loop (nhịp 300ms, bọc `try/catch` chặt chẽ + cập nhật `lastWorkerHeartbeatAt`):
  - Claim `QUEUED` (kiểm tra `depends_on_task_id` đã `SUCCEEDED` cho Sequential Step-Chaining) hoặc thu hồi Zombie Task quá hạn `lease_expires_at`.
  - Chuyển trạng thái chuẩn (`QUEUED → VALIDATING → RUNNING → SUCCEEDED / RETRYING / FAILED_VALIDATION / DEAD_LETTERED`).
  - Phát sự kiện realtime qua **SSE Event Broadcaster** (áp dụng **Mask-on-Read** theo `subscriber.role` của từng client kết nối).
- [ ] **T2.7 `[CORE]`** Viết unit test tự động kiểm chứng: (a) Prompt/SQL Injection bị chặn ở Lexer/AST; (b) **Preventive NĐ 13/2023 Ticket-Bound Scope Guard** (truy vấn `ACC-VIP-999` ngoài phạm vi ticket bị chặn trước khi đọc DB với `ERR_FINQL_OUT_OF_TICKET_SCOPE` và ghi `SOC_INSIDER_THREAT_ALERT`); (c) **Mask-on-Read & Zero-PII-to-LLM** giữ nguyên dữ liệu gốc nội bộ nhưng che cho `CSKH_TIER1`, mở (+ `PII_UNMASKED_VIEW`) cho `RISK_OPS_TIER2`, và không bao giờ đưa PII thô vào prompt/văn bản LLM; (d) Worker retry, lease recovery, khóa ngoại phức hợp SQLite & `appendAuditLog()` hash-chain an toàn khi ghi song song.
- [ ] **T2.8 `[CORE]` TTL Expiration Reaper + Nút "Simulate TTL Expiry":** Thêm vòng quét mỗi **5–10 giây** trong Worker kiểm tra `customer_handoffs WHERE status = 'PENDING' AND expires_at < NOW()` → tự động kích hoạt Compensating Rollback (`k-1 → 1`); kèm endpoint `POST /api/handoff/:token/expire-now` để BGK kiểm chứng Rollback do khách bỏ dở ngay trong 1 click.

---


### Epic 3: AI Tầng 1 (`IAiProvider` Lambda Bedrock Proxy / Gemini, Hybrid Vision, Policy Engine, Copilot & Fallback) (`FE-02`)

_Mục tiêu: Tận dụng Amazon Bedrock Nova Lite qua AWS Lambda Proxy (zero static AWS keys), Zero-PII-to-LLM và bất tử trước lỗi quota._

- [ ] **T3.1 `[AI-API]`** Xây dựng lớp trừu tượng `src/server/ai/provider.ts` (`IAiProvider`: `generateStructuredSpec`, `analyzeImage`, `synthesizeText`), `src/server/ai/providers/bedrock.provider.ts` gọi `fetch(process.env.BEDROCK_PROXY_URL)` với header `X-Proxy-Secret: process.env.BEDROCK_PROXY_SECRET` (`modelId: apac.amazon.nova-lite-v1:0`, hỗ trợ Vision `{ image: { format, source: { bytesBase64 } } }`, zero static AWS keys) và `gemini.provider.ts` (`@google/genai` làm phương án dự phòng, timeout cứng `15s`).
- [ ] **T3.2 `[AI-API]`** Xây dựng `src/server/ai/spec-generator.ts`: dùng `IAiProvider.generateStructuredSpec()` chuyển đổi sự kiện ticket/câu hỏi tiếng Việt thành `FinQLQuerySpec` (gồm `AUDIT_ESTATE_CLAIM`) → gọi `compileSpecToFinQL()` → đẩy bản ghi vào bảng `tasks`.
- [ ] **T3.3 `[AI-API]`** Xây dựng `src/server/ai/vision-analyzer.ts`:
  - **Playbook 2 — Hybrid Fake Bill Forensics (2 Lớp):** Lớp 1 `IAiProvider.analyzeImage()` trích xuất `txn_id`, số tiền, thời gian và bất thường trực quan → Lớp 2 `FinQL RECONCILE TXN` kiểm chứng Sổ cái (`NOT_FOUND_IN_LEDGER` hoặc lệch số tiền = khẳng định 100% Fake Bill).
  - **Playbook 4 — Digital Estate Document OCR:** Bóc tách thông tin từ **Giấy chứng tử** (`death_date`, CCCD người mất) và **Văn bản khai nhận/phân chia di sản đã công chứng** (`notice_start_date`, `notarized_date`, danh sách người thừa kế & tỷ lệ chia).
- [ ] **T3.4 `[AI-API]`** Xây dựng `src/server/engine/policy-engine.ts`: đánh giá dữ liệu trả về từ `tasks` theo **Ma trận Policy-as-Code 3 tầng** (gồm PB1–PB3 và **PB4 Legal-Compliant Estate Rules**: **Điều 59 Luật Công chứng 2024** `>= 15 days` → `ERR_LEGAL_NOTICE_UNDER_15D`, **Điều 650–651 BLDS 2015** tổng tỷ lệ hưởng thừa kế `=== 100%` → `ERR_LEGAL_SHARE_MISMATCH`, **Điều 615 & 658 BLDS 2015** `CAP_DEBT_TO_ESTATE = min(authorized_partner_loans, total_estate_assets)`, và giữ tranh chấp Nhóm 4 `ERR_PENDING_DISPUTE_HOLD`).
- [ ] **T3.5 `[AI-API]`** Xây dựng `src/server/ai/copilot-agent.ts`:
  - **Bắt buộc Zero-PII-to-LLM:** Trước khi đưa `tasks.result_payload` vào `IAiProvider.synthesizeText()` để viết `tickets.decision_brief_json`, **Bản nháp Thông báo Gia đình PB4**, hoặc trả lời Chat, luôn chạy `applyRbacPiiMask(raw, 'CSKH_TIER1')` để không bao giờ rò rỉ CCCD/SĐT thô vào văn bản tự do.
  - Xử lý **Copilot Chat theo mô hình Async `202 Accepted` (< 200ms)**: trả ngay `{ runId, taskId }`, đẩy tiến trình qua SSE (_Sinh truy vấn FinQL → Thực thi Sandbox → Tổng hợp câu trả lời có trích dẫn `task_id`_).
- [ ] **T3.6 `[AI-API]` Rate Limiter 2 Tầng + Universal Graceful AI Fallback:**
  - **Rate Limit 2 tầng:** **`40 req AI / 10 phút / session_id`** (chống spam từng phiên) và **`250 req AI / 10 phút / IP`** (bảo vệ nhưng **không bóp nhầm Corporate NAT Wi-Fi** khi 7 Giám khảo chấm cùng chỗ tại MoMo / The Adora).
  - **Universal Fallback cho TẤT CẢ route AI:** Khi Bedrock Proxy/Gemini trả `429`/`500`/timeout `> 15s`, tự động chuyển sang Rule-based Spec Generator / Grounded Template / Pre-computed Analysis kèm cờ `aiMode: "fallback"` để không bao giờ crash.

---

### Epic 4: Tầng 2 Safe Saga Executor, Customer Handoff & REST/SSE APIs (`FE-03` – `FE-06`)

_Mục tiêu: Hoàn tất toàn bộ luồng thực thi tuần tự qua `saga_steps`, Saga 2 Pha (PB1 & PB4), Customer Handoff và Healthcheck thật._

- [ ] **T4.1 `[CORE]`** Xây dựng `src/server/engine/saga-orchestrator.ts` dùng bảng **`saga_steps` + Sequential Step-Chaining** (`Step k SUCCEEDED → enqueue Step k+1`; lỗi hết retry → Rollback ngược `k-1 → 1`):
  - **Playbook 1 (2-Phase Consolidation Saga):** Step 1 Lock A → Step 2 Internal Ledger Transfer → Step 3 Revoke Bank Tokens → Step 4 Stage `PENDING_PHONE_BINDING` (TTL 30p) + sinh SHA-256 `token_hash` & lưu `demo_handoff_token` để nút Demo mở được Modal → Pause (`WAITING_CUSTOMER`). Nhận Webhook xác thực khách hàng → Resume Step 5 Bind New Phone (`ACTIVE`) → Step 6 Soft-Close A (`CLOSED_CONSOLIDATED`) → Step 7 Audit & Close.
  - **Playbook 2:** Saga Hoàn tiền (`REFUND`) / Gạch nợ bù (`RETRY_SETTLEMENT`) / Gửi cảnh báo Fake Bill (có `NOT_FOUND_IN_LEDGER` và `idempotency_key`).
  - **Playbook 3:** Saga `EMERGENCY_FREEZE` khóa đồng loạt các ví đích trong Money-Trail Graph + liên thông tạo `run_id` con từ Playbook 1 (ATO > 80%) hoặc Playbook 4 (`POST_MORTEM_DRAINING_ALERT`).
  - **Playbook 4 (2-Phase Digital Estate Saga — Strict HITL & Transactional Outbox):**
    - _Pha 1 (Reversible — sau 1-Click Approval của HTKH):_ Step 1 Freeze bảo vệ ví (`FROZEN_ESTATE_HOLD`) → Step 2 Tạm dừng `AUTO_DEBIT_BANK` & `RECURRING_SUBSCRIPTION` (`SUSPENDED_ESTATE`) → Step 3 Đánh dấu tạm giữ `PARTNER_LOAN` & `PENDING_DISPUTE_FEE` → **Step 4 (Transactional Outbox)** CHỈ phát hành **Giấy xác nhận Số dư & Thông báo Gia đình** sau khi Steps 1–3 `SUCCEEDED` 100% (hỗ trợ Rollback nếu phát hiện giả mạo/sai sót).
    - _Pha 2 (Irreversible — sau ≥ 15 ngày công chứng & chữ ký `RISK_OPS_TIER2` Hội sở):_ Tất toán Túi Thần Tài → Cấn trừ `min(authorized_partner_loans, total_estate_assets)` theo Điều 615 BLDS 2015 → Hủy vĩnh viễn Auto-Debit/Tokens (`CANCELLED`/`REVOKED`) → Chi trả di sản ròng & Đóng mềm `CLOSED_ESTATE_SETTLED` + Phát hành Thông báo Tất toán cuối.
- [ ] **T4.2 `[AI-API]`** Triển khai REST & SSE endpoints tại `src/server/http/routes/*` (đọc `X-Demo-Session` + `X-Actor-Role`, qua **Mask-on-Read Serializer** + ghi `PII_UNMASKED_VIEW` cho `RISK_OPS_TIER2`):
  - `/api/tickets`, `/api/runs/:runId` (trả kèm `demo_handoff_token` nếu đang `PENDING`), `/api/runs/:runId/stream?session=...&role=...` (SSE)
  - `/api/copilot/chat` (`202 Accepted`), `/api/finql/execute`, `/api/tasks`
  - `/api/runs/:runId/approve`, `/api/runs/:runId/escalate-scam`
  - **`/api/handoff/:token/*` (`/`, `/check-phone`, `/verify`, `/expire-now`):** Tự tra `session_id` từ bảng `customer_handoffs` theo `token_hash` (không bắt buộc header `X-Demo-Session` để mở được ở tab mới/điện thoại).
  - `/api/sandbox/inject/:scenarioId`, `/api/sandbox/reset` (reset theo `session_id`)
- [x] **T4.3 `[AI-API]` _(DONE 27/11/2026)_ Endpoint `GET /api/health` (kèm Worker Heartbeat check) & `/robots.txt`:** Kiểm tra DB + `Date.now() - lastWorkerHeartbeatAt < 5000` (trả `503` nếu Worker kẹt) + `aiProvider` (`bedrock`/`gemini`) + `aiProviderConfigured` (kiểm tra `BEDROCK_PROXY_URL && BEDROCK_PROXY_SECRET` hoặc `GEMINI_API_KEY`, không dùng static AWS Access Key), phục vụ `/robots.txt` (`User-agent: * / Disallow: /`) và hoàn tất `tests/health.test.ts`.

---

### Epic 5: Giao diện Unified Ops Workspace (3 Cột), Guided Tour & Customer Handoff (`FE-02` – `FE-07`)

_Mục tiêu: Dựng khung UI bằng Mock Data song song từ Ngày 1–3; cắm API/SSE thật vào Ngày 4; tối ưu trải nghiệm chấm thi 2 phút cho BGK._

- [ ] **T5.1 `[UI-DOC]`** Xây dựng `WorkspaceShell.tsx`: tự sinh `session_id` (`localStorage`), thanh điều hướng trên cùng gồm **Role Switcher** (`CSKH Tier 1 — HTKH Tuyến dưới` / `Risk Ops & Pháp chế Tier 2 — Hội sở` — gọi API/SSE refetch thấy Mask-on-Read đổi tức thì), nút mở **Task & RunId Monitor**, nút **Reset Sandbox** (theo phiên hiện tại).
- [ ] **T5.2 `[UI-DOC]`** Xây dựng `TicketQueuePane.tsx` (Cột trái): danh sách ticket theo độ ưu tiên (`P0_SCAM_FREEZE`, `P1_CONSOLIDATION`, `P1_MONEY_STUCK`, `P2_ESTATE_SETTLEMENT`) + thanh **1-Click Scenario Simulator** cho 8 kịch bản demo.
- [ ] **T5.3 `[UI-DOC]`** Xây dựng `CaseDetailPane.tsx` (Cột giữa) thích ứng thông minh theo từng Playbook:
  - _Playbook 1:_ Bảng so sánh 2 ví, Ma trận Policy 3 tầng, thanh tiến trình **Saga 2 Pha** (từ `saga_steps`, hiển thị rõ Rollback khi lỗi/hết TTL) và nút **`[Mở màn hình Khách hàng (Customer Handoff)]`** dùng `demo_handoff_token`.
  - _Playbook 2:_ Khu vực tải ảnh Bill + nút **Chọn ảnh mẫu 1-click (Fake Bill / NAPAS Stuck)** + thẻ kết quả **Hybrid Forensics 2 lớp** (Vision OCR + `NOT_FOUND_IN_LEDGER` / 3-Way Table).
  - _Playbook 3:_ Biểu đồ trực quan **Money-Trail Graph** (tô đỏ theo risk score) + nút **`[PHONG TỎA KHẨN CẤP]`**.
  - _Playbook 4 (`EstateSettlementView.tsx`):_ Upload / chọn **ảnh mẫu 1-click** (Giấy chứng tử giả lập & Văn bản công chứng giả lập), bảng kê minh bạch Tài sản – **4 Nhóm Nghĩa vụ MoMo** – Di sản Ròng Dự kiến, cảnh báo `POST_MORTEM_DRAINING_ALERT`, thẻ **HTKH Advisory & Family Brief Card** (3 khối thông tin + nút Copy 1-click), và luồng duyệt Bottom-Up 2 tầng (`[Xác nhận đủ chứng từ & Trình Hội sở]` bởi HTKH Tier 1 → `[Ký duyệt Giải ngân]` bởi Hội sở `RISK_OPS_TIER2`).
  - Khung **Human-in-the-Loop Approval Bar** (chỉ mở khi không bị Hard Blocker & đúng RBAC role).
- [ ] **T5.4 `[UI-DOC]`** Xây dựng `CopilotFinqlPane.tsx` (Cột phải — 3 Tab):
  - _Tab 1 — Copilot Chat:_ Hỏi đáp tiếng Việt phản hồi `< 200ms` (`202 Accepted`), hiển thị thanh tiến trình SSE từng bước + badge `task_id` + huy hiệu `Fallback Mode` nếu kích hoạt.
  - _Tab 2 — FinQL Console:_ Xem câu lệnh `FinQL` AI biên dịch từ Spec; cho phép thử gõ `DELETE`/`UPDATE` (AST Validator chặn) hoặc truy vấn `ACC-VIP-999` ngoài scope ticket (Tiền kiểm NĐ 13/2023 chặn với `ERR_FINQL_OUT_OF_TICKET_SCOPE` + báo `SOC_INSIDER_THREAT_ALERT`).
  - _Tab 3 — Tasks & Audit Trace:_ Bảng live `tasks` + `saga_steps` cập nhật realtime qua SSE + chuỗi `audit_logs` (gồm dòng `PII_UNMASKED_VIEW` và `SOC_INSIDER_THREAT_ALERT`).
- [ ] **T5.5 `[UI-DOC]`** Xây dựng `CustomerHandoffModal.tsx` (Màn hình di động Role Khách hàng):
  - Hiển thị thông tin đã che PII, bộ đếm ngược TTL và nút **"Mô phỏng hết hạn TTL (Expire Now)"** để BGK test Rollback tức thì.
  - Ô nhập SĐT chính chủ mới + kiểm tra trùng tức thời + xác thực kép (**SMS OTP** + **Face/NFC**).
- [ ] **T5.6 `[UI-DOC]` Thanh "Judge 2-Minute Guided Tour":** Xây dựng `GuidedTourBanner.tsx` (có thể thu gọn) đánh dấu rõ các điểm trải nghiệm ăn điểm nhất khớp 1-1 với tờ HDSD A4 PDF: (1) Chặn `DELETE` & Tiền kiểm NĐ 13/2023 (`ACC-VIP-999`); (2) Role Switcher Mask-on-Read; (3) PB1 Saga + Handoff/TTL Rollback + PB1→PB3 ATO; (4) PB2 Hybrid Fake Bill; (5) **PB4 Digital Estate** (Tuân thủ pháp luật VN ≥ 15 ngày + Phát hiện rút trộm sau ngày mất + 4 nhóm nghĩa vụ MoMo + HTKH Advisory Brief).

---

### Epic 6: AWS Lightsail Infra, CI/CD Freeze Kill-Switch, Kiểm thử & Đóng băng

- [x] **T6.0a `[AI-API]` _(LIVE & GREEN 27/11/2026)_ Khởi tạo AWS Lightsail & Caddy HTTPS:** AWS Lightsail Ubuntu 24.04 (`ap-southeast-1`, `1GB Swapfile`), Static IP + DuckDNS **`https://cleardesk-finql.duckdns.org`**, port `80`/`443` mở (`3000` khóa riêng tư), Docker + `deploy/docker-compose.yml` (`stop_grace_period: 15s`, `./data:/app/data`) + `deploy/Caddyfile` (`flush_interval -1` cho SSE, Auto TLS 1.3) + `/opt/cleardesk/.env` & `.env.prod` (`chmod 600`, zero static AWS keys, dùng `BEDROCK_PROXY_URL` + `BEDROCK_PROXY_SECRET`).
- [x] **T6.0b `[AI-API]` _(LIVE & GREEN 27/11/2026)_ Thiết lập 3-Stage `Dockerfile`, `.dockerignore` & GitHub Actions CI/CD (`.github/workflows/ci-cd.yml`):** Gồm CI Secret Leak Guard (`.env*`, `AIza...`, `AKIA...`), `npm run typecheck && npm run lint && npm test && npm run build`, biến **`FREEZE_DEPLOY`** Kill-Switch, push `ghcr.io/thaoakatim/cleardesk-finql:latest`, SSH Ed25519 deploy + **Auto-Rollback** (`:rollback` tag) nếu `/api/health` lỗi, đã chạy xanh tại `https://cleardesk-finql.duckdns.org`. Ngày 6 bật **UptimeRobot** ping 5 phút/lần.
- [ ] **T6.1 `[AI-API]`** Kiểm thử bộ ca biên bảo mật & vận hành (Ngày 5):
  1. Thử gõ `DELETE` / `UPDATE` / Prompt Injection vào Chat và FinQL Console → Trả `FAILED_VALIDATION`; thử truy vấn `ACC-VIP-999` ngoài phạm vi ticket → Bị Tiền kiểm NĐ 13/2023 chặn với `ERR_FINQL_OUT_OF_TICKET_SCOPE` + ghi `SOC_INSIDER_THREAT_ALERT`.
  2. Chuyển vai trò `CSKH_TIER1` ↔ `RISK_OPS_TIER2` → Xác nhận **Mask-on-Read** đổi tức thì mà không mất dữ liệu gốc, ghi `PII_UNMASKED_VIEW`, và xác nhận **Zero-PII-to-LLM** (văn bản `Decision Brief`, `HTKH Family Brief` & `Copilot Chat` không chứa CCCD/SĐT thô).
  3. **Multi-Session Isolation & Tab Handoff:** Mở 2 tab ẩn danh, bấm `Reset Sandbox` ở Tab 1 → Tab 2 giữ nguyên; mở link `/api/handoff/:token` ở tab mới không gửi `X-Demo-Session` vẫn hoạt động bình thường.
  4. **Rate Limit 2 Tầng (NAT Wi-Fi):** Xác nhận 7 phiên giả lập trên cùng IP (tối đa 250/10m/IP) không bị bóp nhầm; vượt 40 req/10m trên cùng `session_id` mới bị giới hạn.
  5. Bấm đúp nút Duyệt (Double-Click) → Xác nhận `idempotency_key` chặn thực thi lần 2; chạy `saga-rollback-fault` & bấm **"Simulate TTL Expiry (`Expire Now`)"** → Rollback ngược `k-1 → 1`.
  6. Chạy `duplicate-ato-scam` → Tự khóa gộp và tạo `run_id` liên thông sang Playbook 3.
  7. Stress test **Graceful AI Fallback** & **CI/CD `SIGTERM`**: Tắt/làm sai `BEDROCK_PROXY_SECRET` hoặc `GEMINI_API_KEY` → `aiMode: "fallback"` chạy mượt; restart container qua `docker compose up -d` → `SIGTERM` chốt WAL sạch, không mất dữ liệu SQLite.
  8. Test ảnh mẫu 1-click & upload ảnh thật ở PB2 (`NOT_FOUND_IN_LEDGER` Fake Bill) & PB4 (Giấy chứng tử `POST_MORTEM_DRAINING_ALERT` + Văn bản công chứng `< 15 ngày` bị chặn vs `>= 15 ngày` tất toán); chạy `npm run typecheck && npm run build && npm run lint` sạch 0 lỗi.
- [ ] **T6.2 `[AI-API]`** Deploy bản Final qua CI/CD lên AWS Lightsail (ngày `01/12`), kiểm tra console/SSE trên 2 trình duyệt ẩn danh, `/robots.txt` và xác nhận AWS Billing Budget Alert (`$12/$16`) an toàn trong mức `$20`.

---

### Epic 7: Đóng gói 4 Hồ sơ Bắt buộc & Kích hoạt `FREEZE_DEPLOY = true` (`02/12 – 03/12/2026`)

_Tuân thủ tuyệt đối Điều 10, Điều 12 và Điều 31 Thể lệ MoMo Tech Contest 2026._

- [ ] **T7.1 `[UI-DOC]`** Viết **File HDSD 1 trang A4 (PDF)** (khớp 1-1 với _Judge 2-Minute Guided Tour_, chứa Live URL `https://cleardesk-finql.duckdns.org` và hướng dẫn test nhanh).
- [ ] **T7.2 `[UI-DOC]`** Thiết kế **Slide Thuyết trình tối đa 10 trang (PDF — BẢN CHUẨN CHUNG KẾT, KHÔNG ĐƯỢC SỬA SAU KHI NỘP)** — _dựng khung nội dung từ Ngày 3–4, chèn screenshot thật vào Ngày 6_:
  - _Slide 1–3:_ Thông điệp _"Human Centered. AI Powered"_ (Trợ lý AI + An ninh mạng), 5 Nỗi đau Fintech, Giải pháp **ClearDesk FinQL** (1 Lõi — 4 Playbooks).
  - _Slide 4–6:_ Kiến trúc **Zero-Invasion Overlay** + `IFintechCoreAdapter`, **`FinQL` Spec Compiler + Worker (`tasks`/`saga_steps`)**, **Saga 2 Pha + Soft-Consolidation + Customer Handoff**.
  - _Slide 7–10:_ Screenshot thật (PB1→PB3 ATO, Hybrid Fake Bill `NOT_FOUND_IN_LEDGER`, **PB4 Digital Estate tuân thủ BLDS 2015 / Luật Công chứng 2024 + 4 nhóm nghĩa vụ MoMo + HTKH Brief**), Bảo mật (**Tiền kiểm NĐ 13/2023 `ACC-VIP-999`, Mask-on-Read, Zero-PII-to-LLM**, Hash-Chain, Fallback), Tác động AHT & Lộ trình tích hợp MoMo (kèm kiến trúc AWS Lightsail + Lambda Bedrock Proxy).
- [ ] **T7.3 `[UI-DOC]`** Quay **Video Demo chạy thật ≤ 3 phút (MP4 — khuyến nghị ≤ 2 phút 45 giây)** bao phủ: Mở bài (0:20) → PB1 + Handoff (0:45) → PB1→PB3 ATO + chặn `DELETE` + **Tiền kiểm NĐ 13/2023 (`ACC-VIP-999`)** (0:40) → PB2 Hybrid Fake Bill + **PB4 Digital Estate (Legal VN + Post-Mortem Fraud + 4 MoMo Obligations + HTKH Brief)** (0:45) → Chốt tác động (0:15).
- [ ] **T7.4 `[CORE]`** Hoàn thiện `README.md` (khai báo đầy đủ: cách chạy, kiến trúc, dữ liệu giả lập ẩn danh, thư viện mã nguồn mở, công cụ AI & hạ tầng tài trợ **`Kiro IDE (AWS)`**, **`AWS Lightsail / Amazon Bedrock` (AWS & G-AsiaPacific Vietnam)**, tài sản có sẵn) và đóng gói `.zip` qua **`git archive --format=zip HEAD`** (hoặc workflow `build-submission-zip.yml`) — **loại trừ hoàn toàn `node_modules`, `dist`, `.env`, `.env.*`, `*.db`, `*.db-wal`, `*.db-shm`, `.git`**, kiểm tra giải nén & chạy `npm start` thành công trên máy trắng.
- [ ] **T7.5 `[ALL]`** Nộp toàn bộ 4 thành phần lên cổng nộp bài trước **20:00 ngày 03/12/2026** (trừ hao 4 tiếng trước hạn chót `23:59:59`).
- [ ] **T7.6 `[ALL]`** **ĐÓNG BĂNG HỆ THỐNG (`FREEZE_DEPLOY = true`):** Bật `vars.FREEZE_DEPLOY = true` trên GitHub Actions từ **20:00 ngày 03/12/2026** đến hết **11/12/2026** để khóa cứng mọi lượt deploy lên Live URL đã nộp; chỉ theo dõi UptimeRobot & AWS Budget Alert.

---

## 3. Lịch trình Song song 7 Ngày (Parallel Critical Path & Daily Gates)

| Ngày                  | `[CORE]` (Backend / `FinQL` / Saga)                                                                                                                                                                     | `[AI-API]` (AI / API / AWS Infra)                                                                                                                                                           | `[UI-DOC]` (Frontend / Slide / Video)                                                                                                            | Mốc Kiểm chứng (Daily Gate)                                                                        |
| :-------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------- |
| **Ngày 1 (26/11)**    | Chốt `src/shared/types/*` (trưa) + DB Store `SQLite WAL` (khóa ngoại phức hợp, `saga_steps`, `SIGTERM` WAL flush) + `IFintechCoreAdapter` (`T0.3` ✓, `T0.4`, `T1.1`–`T1.3`, `T1.5`)                     | Kiro Steering + AWS Budget + Lambda Bedrock Proxy Nova Lite (`T0.5` ✓) + `Dockerfile` + `src/server/{index,app}.ts` + `/api/health` (`T4.3` ✓) + `IAiProvider` (`T0.1` ✓, `T0.2` ✓, `T3.1`) | Dựng khung UI 3 cột (`WorkspaceShell`, `TicketQueuePane`) chạy bằng mock JSON (`T5.1`, `T5.2`)                                                   | Xong `shared/types`, `AGENTS.md`, chốt Bedrock Proxy `apac.amazon.nova-lite-v1:0`, đăng ký đội thi |
| **Ngày 2 (27/11)**    | `FinQL` Spec Compiler + Lexer/Parser phẳng + AST Validator + PII Mask-on-Read (`T2.1`–`T2.5`)                                                                                                           | Scenario Seeds (`T1.4`) + `spec-generator` (`T3.2`) + **AWS Lightsail + Caddy TLS 1.3 + CI/CD LIVE tại `cleardesk-finql.duckdns.org` (`T6.0a` ✓, `T6.0b` ✓)**                               | Dựng UI Playbook 1 + `CustomerHandoffModal` + `CopilotFinqlPane` 3 tab (`T5.3` PB1, `T5.4`, `T5.5`)                                              | Live URL HTTPS chạy xanh `/api/health` qua CI/CD; `FinQL` chặn `DELETE`                            |
| **Ngày 3 (28/11)**    | Background Worker (Lease/Retry/TTL Reaper/Session Janitor/SSE) + Saga PB1 (`demo_handoff_token` & Rollback) + PB3 (`T2.6`, `T2.8`, `T4.1` PB1 & PB3)                                                    | Hoàn tất `policy-engine.ts` (`T3.4`) + REST/SSE APIs cho PB1 & PB3 + Rate Limit 2 tầng & Universal Fallback (`T3.6`, `T4.2` PB1/PB3)                                                        | Dựng UI PB3 (**Money-Trail Graph**) + Bộ ảnh mẫu `public/samples/` (`T1.6`) + Khung nháp 10 Slide (`T7.2` khung)                                 | **Nối thông End-to-End PB1 → Customer Handoff & PB1 → PB3 ATO**                                    |
| **Ngày 4 (29/11)**    | **Preventive NĐ 13/2023 Guard (`ACC-VIP-999`)** + Saga PB2 & **PB4 Digital Estate 2 Pha** + Unit Test bảo mật, **Zero-PII-to-LLM**, khóa ngoại phức hợp & Hash-chain (`T2.3`, `T2.7`, `T4.1` PB2 & PB4) | `vision-analyzer` (PB2 Fake Bill + PB4 Chứng tử/Công chứng) + `copilot-agent` (**Zero-PII-to-LLM** + Family Brief + `202` SSE) + API PB2/PB4 (`T3.3`, `T3.5`, `T4.2` đủ)                    | Nối API thật cho UI PB2 (Fake Bill + 3-Way) + **PB4 (`EstateSettlementView.tsx` + HTKH Brief)** + **Judge Guided Tour** (`T5.3` PB2/PB4, `T5.6`) | Chạy thông đủ 4 Playbooks & Tiền kiểm NĐ 13/2023 trên môi trường thật                              |
| **Ngày 5 (30/11)**    | Fix bug tích hợp, kiểm chứng Multi-Session Isolation & `SIGTERM` WAL checkpoint                                                                                                                         | Kiểm thử toàn bộ ca biên (NAT Wi-Fi Rate Limit, Handoff không cần header, Stress test Fallback khi sai `BEDROCK_PROXY_SECRET`) (`T6.1`)                                                     | Hoàn thiện UI polish + Viết xong bản nháp 10 Slide PDF & HDSD A4 (`T7.1`, `T7.2`)                                                                | **FEATURE FREEZE** (không thêm tính năng mới sau tối `30/11`)                                      |
| **Ngày 6 (01/12)**    | Review code sạch, hoàn thiện `README.md` (khai báo Kiro IDE + AWS/Bedrock) (`T7.4`)                                                                                                                     | Push `main` deploy Final qua CI/CD (kiểm tra Auto-Rollback) + bật **UptimeRobot** + check AWS Budget (`T6.0b`, `T6.2`)                                                                      | Chụp screenshot thật vào 10 Slide PDF + Quay bản nháp Video Demo < 3 phút (`T7.2`, `T7.3`)                                                       | Live URL HTTPS ổn định 100%, không lỗi console/SSE                                                 |
| **Ngày 7 (02–03/12)** | Đóng gói `.zip` sạch bằng `git archive` & test giải nén chạy `npm start` trên máy trắng (`T7.4`)                                                                                                        | Kiểm tra cuối cùng AWS Budget (`$12/$16`) + Smoke test Live URL                                                                                                                             | Chốt 10 Slide PDF, HDSD A4, Video MP4 < 2p45s → **Nộp trước 20:00 ngày 03/12** (`T7.1`–`T7.5`)                                                   | **NỘP BÀI & BẬT `FREEZE_DEPLOY = true` ĐẾN `11/12/2026` (`T7.6`)**                                 |
