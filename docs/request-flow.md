# Luồng một request trong ClearDesk FinQL

> **English summary.** Every browser call reaches Caddy, then Express, which attaches a persona and a demo session before any route runs.
> Reads (`GET /api/runs/:id`) are masked by role. Writes are one of two kinds. A FinQL query becomes a `tasks` row that the worker runs through
> parser, validator, NĐ 13/2023 scope guard and the Fintech adapter. A decision (`approve`) is one `IMMEDIATE` SQLite transaction that checks
> idempotency, RBAC, run status and policy, then runs a Saga whose steps are published to the browser over SSE. AI is only advice: the chain is
> Bedrock → Gemini → deterministic fallback, and OCR output reaches the policy only after a human confirms it. The sections below follow
> PB1 end to end, then show how PB2, PB3 and PB4 differ, then the parts every flow shares.

Tài liệu này mô tả đường đi của một request, từ trình duyệt đến SQLite và quay lại. Mọi đường dẫn tệp, route, trạng thái và mã lỗi dưới đây
được đối chiếu với mã nguồn tại thời điểm viết (`src/server/*`, `src/shared/*`). Dữ liệu trong sandbox là giả lập 100%.

## Mục lục

1. [Kiến trúc tổng quan](#1-kiến-trúc-tổng-quan)
2. [Mọi request đều đi qua pipeline này](#2-mọi-request-đều-đi-qua-pipeline-này)
3. [PB1 từ đầu đến cuối (luồng chính)](#3-pb1-từ-đầu-đến-cuối-luồng-chính)
4. [PB2, PB3 và PB4 khác PB1 ở đâu](#4-pb2-pb3-và-pb4-khác-pb1-ở-đâu)
5. [Phần dùng chung cho mọi luồng](#5-phần-dùng-chung-cho-mọi-luồng)
6. [Bảng tra: bước nào nằm ở tệp nào](#6-bảng-tra-bước-nào-nằm-ở-tệp-nào)

---

## 1. Kiến trúc tổng quan

```mermaid
flowchart LR
    B["Trình duyệt<br/>React 19 + Tailwind (src/client)"]
    C["Caddy<br/>TLS, gzip (trừ SSE)"]
    subgraph APP["Express (src/server)"]
        MW["Middleware<br/>request-context, JSON, session"]
        RT["Routes<br/>tickets, sandbox, copilot, vision, handoff, health"]
        ENG["Engine<br/>approval-service, saga-orchestrator,<br/>escalation, estate-phase2, decision-brief"]
        WK["Worker<br/>poll 300ms, TTL reaper 5s, janitor 5m"]
        FQ["FinQL<br/>lexer, parser, validator,<br/>scope-guard, executor"]
        SSE["SSE hub<br/>mask theo vai trò"]
    end
    AI["IAiProvider router<br/>Bedrock, Gemini, fallback xác định"]
    AD["IFintechCoreAdapter<br/>Sandbox (dữ liệu giả)"]
    DB[("SQLite WAL<br/>tickets, runs, tasks, saga_steps,<br/>approvals, audit_logs, estate_outbox")]

    B -->|"REST + header X-Demo-Session, X-Actor-Persona"| C --> MW --> RT
    B -.->|"EventSource /api/runs/:id/stream"| C -.-> SSE
    RT --> ENG
    RT --> WK
    WK --> FQ --> AD
    ENG --> AD
    ENG --> SSE
    WK --> SSE
    RT --> AI
    ENG --> AI
    WK --> AI
    RT --> DB
    ENG --> DB
    WK --> DB
    FQ --> DB
    AD --> DB
```

Ba nguyên tắc quyết định hình dạng của luồng:

- **Đọc và ghi tách riêng.** FinQL chỉ đọc. Mọi thay đổi trên Fintech Core chỉ xảy ra trong Saga, sau một quyết định của người.
- **AI chỉ đề xuất.** Kết quả AI (spec, Decision Brief, OCR) không bao giờ tự thực thi; chính sách và người duyệt mới quyết định.
- **Mỗi phiên là một sandbox.** Mọi bảng có `session_id`; các route trong phiên chỉ thấy dữ liệu của chính nó.

---

## 2. Mọi request đều đi qua pipeline này

Thứ tự thật trong `app.ts` và `routes/index.ts`:

| # | Lớp | Việc làm | Lỗi có thể trả |
| :-: | :--- | :--- | :--- |
| 1 | Caddy (`deploy/Caddyfile`) | TLS tự động. `/api/runs/*/stream` đi thẳng, không nén; phần còn lại nén gzip/zstd. Thêm `X-Real-IP`. | |
| 2 | `requestContext` | Gán `X-Request-Id` (8 ký tự), ghi một dòng log JSON mỗi request `/api` (token Handoff trong đường dẫn bị thay bằng `:token`). | |
| 3 | `express.json` | Giới hạn 6MB (đủ cho ảnh OCR 3MB sau base64). `trust proxy = 1` để `req.ip` là IP thật Caddy thấy. | `400 ERR_BAD_REQUEST`, `413 ERR_PAYLOAD_TOO_LARGE` |
| 4 | `/api/health`, `/api/handoff/*` | Không cần phiên: health không tạo phiên; link Handoff của khách chỉ cần token. | |
| 5 | `attachSessionContext` | `resolveActor` đọc **một chỗ duy nhất** `X-Actor-Persona` (SSE: `?persona=`), suy ra vai trò từ persona. Sau đó `ensureSession` tạo và seed sandbox cho `X-Demo-Session` (SSE: `?session=`); một IP tạo tối đa 30 phiên mới mỗi 10 phút; tối đa 500 phiên, khi đủ thì phiên nghỉ lâu nhất (≥ 30 phút) nhường chỗ. | `400 ERR_UNKNOWN_PERSONA`, `400 ERR_ACTOR_MISMATCH`, `429 ERR_RATE_LIMIT_NEW_SESSION`, `503 ERR_CAPACITY` |
| 6 | Rate limit | `aiRateLimiter` cho route gọi AI (`POST /tickets`, `POST /sandbox/inject/:id`, `POST /copilot/chat`, `POST /runs/:id/vision`): 40 lượt mỗi phiên và 250 mỗi IP trong 10 phút. `finqlConsoleRateLimiter`: 60 truy vấn Console mỗi phiên. `handoffRateLimiter`: 30 thao tác mỗi (IP, link). | `429 ERR_RATE_LIMIT_SESSION`, `ERR_RATE_LIMIT_IP`, `ERR_RATE_LIMIT_FINQL`, `ERR_RATE_LIMIT_HANDOFF` |
| 7 | Route | Kiểm tra Zod, quyền `can(role, action)` qua `assertCan` (mọi route có tác động, kể cả inject, tạo ticket, Copilot), rồi gọi engine. | `400 ERR_VALIDATION`, `403 ERR_ROLE_FORBIDDEN` |
| 8 | `apiErrorHandler` | `FinQLError` → 400, `WorkflowError` → mã của nó, tham chiếu chéo phiên → 404. Lỗi lạ → `500 ERR_INTERNAL` kèm `requestId`; chi tiết chỉ nằm trong log. | |

Danh tính trong demo do client khai báo (không có đăng nhập). Hai persona mặc định: `staff-cskh_tier1` (HTKH Tier 1) và `staff-risk_ops_tier2`
(Risk Ops Tier 2). Khi gắn vào MoMo chỉ thay `resolveActor` bằng claims SSO.

---

## 3. PB1 từ đầu đến cuối (luồng chính)

Kịch bản `duplicate-clean`: hai ví của một khách (một ví đã thu hồi SIM). Mục tiêu là gộp về ví mới, rồi khách tự xác nhận số điện thoại mới qua link.

### 3.1. Tạo hồ sơ và chạy FinQL

```mermaid
sequenceDiagram
    autonumber
    participant B as Trình duyệt
    participant R as Route sandbox
    participant AI as AI router
    participant DB as SQLite
    participant W as Worker (runTaskNow)
    participant F as FinQL executor
    participant A as Adapter sandbox
    participant H as SSE hub

    B->>R: POST /api/sandbox/inject/duplicate-clean
    Note over R: pipeline mục 2, rate limit AI
    R->>AI: generateFinqlSpecFromNaturalLanguage (số dài thay bằng placeholder)
    AI-->>R: spec IDENTITY_CLUSTER, aiMode bedrock, gemini hoặc fallback
    R->>DB: 1 transaction: ticket WAITING_HUMAN, run WAITING_HUMAN, task FINQL_QUERY QUEUED
    R->>W: runTaskNow(taskId), chờ tối đa 3s
    W->>DB: claim QUEUED thành VALIDATING (lease 30s), rồi RUNNING
    W->>F: executeFinQL(compiled FinQL)
    F->>F: parse, validate (chặn ghi/xóa, chặn id rỗng)
    F->>F: scope guard PRE_READ (NĐ 13/2023)
    F->>A: findIdentityCluster
    A-->>F: tài khoản, thiết bị, điểm ATO
    F->>F: scope guard POST_READ
    F-->>W: rawResult + sensitivity_level
    W->>DB: task SUCCEEDED, result_payload thô, audit FINQL_EXECUTED
    W->>DB: onFinqlTaskSucceeded: xếp COPILOT_SYNTHESIS, kiểm tra tự leo thang PB3
    R-->>B: 201 scenarioId, ticketId, runId, taskId
    W-)H: task.updated, run.updated
```

Điểm cần nhớ:

- **Ticket tạo từ kịch bản bắt đầu ở `WAITING_HUMAN`.** Ticket tạo bằng `POST /api/tickets` thì run bắt đầu ở `INVESTIGATING`
  và `onFinqlTaskSucceeded` chuyển nó sang `WAITING_HUMAN` khi FinQL xong.
- **Route không chờ AI viết Decision Brief.** `runTaskNow` chỉ chờ task FinQL (tối đa 3 giây). Task `COPILOT_SYNTHESIS` được xếp hàng với
  khóa `synth:<evidenceTaskId>` và chạy nền (lease 120 giây, mỗi provider tối đa 15 giây).
- **Scope guard chạy hai lần.** `PRE_READ` kiểm mọi định danh trong câu lệnh; `POST_READ` kiểm mọi tài khoản adapter trả về (FUZZY có thể khớp thừa).
  Vi phạm → đúng một `SOC_INSIDER_THREAT_ALERT` cho task đó, task `FAILED_VALIDATION` với `ERR_FINQL_OUT_OF_TICKET_SCOPE`, kết quả thô bị bỏ.
- **Kết quả thô được lưu nguyên** trong `result_payload` cùng `sensitivity_level`; việc che dữ liệu xảy ra lúc **đọc** (Mask-on-Read), không phải lúc ghi.

### 3.2. Decision Brief chạy nền và người xem thấy gì

```mermaid
sequenceDiagram
    autonumber
    participant W as Worker nền
    participant S as decision-brief
    participant AI as AI router
    participant DB as SQLite
    participant H as SSE hub
    participant B as Trình duyệt

    W->>S: executeSynthesisTask(evidenceTaskId)
    S->>S: sanitizePayloadForLlm: che CCCD, SĐT trước khi gọi mô hình
    S->>AI: synthesizeText (Bedrock, rồi Gemini, rồi fallback xác định)
    AI-->>S: tóm tắt tiếng Việt, aiMode
    W->>DB: task SUCCEEDED, ticket.decision_brief_json, audit DECISION_BRIEF_READY
    W-)H: run.updated (đã che theo vai trò từng người nghe)
    H-->>B: event run.updated
    B->>B: gom 250ms rồi GET /api/runs/:id (đọc run, tasks, policy, audit từ SQLite)
```

`GET /api/runs/:id` (`tickets.routes.ts`) chỉ **đọc kết quả đã lưu**, không bao giờ gọi mô hình:

- `policyEvaluation` đến từ `evaluateRunPolicy`, **cùng hàm** route Duyệt dùng. Người duyệt thấy đúng chính sách mà máy chủ sẽ áp dụng.
- `tasks` đi qua `serializeTaskForActor`: Tier 1 thấy `079******512`; Tier 2 thấy số gốc, và mỗi lần đọc dữ liệu nhạy cảm ghi `PII_UNMASKED_VIEW`
  (một dòng mỗi 5 phút cho mỗi đối tượng, kèm `view_count`).
- `customerHandoff`, `outbox`, `visionResults`, `estateAdvisory`, `childRuns` đi kèm; dữ liệu cấp run của Tier 2 cũng được ghi `PII_UNMASKED_VIEW` nếu khác bản Tier 1 thấy.

### 3.3. Duyệt và chạy Saga

```mermaid
sequenceDiagram
    autonumber
    participant B as Trình duyệt (Tier 1)
    participant R as Route approve
    participant S as approval-service
    participant DB as SQLite
    participant G as saga-orchestrator
    participant A as Adapter sandbox
    participant H as SSE hub

    B->>R: POST /api/runs/:id/approve {decision APPROVED, idempotencyKey approve:runId:APPROVED}
    R->>S: approveRun(actor, runId, input)
    S->>DB: BEGIN IMMEDIATE (claimDecision)
    S->>S: 1. run có trong phiên? (404)
    S->>S: 2. trùng khóa hoặc trùng (run, decision)? trả lại quyết định cũ, chỉ cho đúng vai trò hoặc vai trò có quyền
    S->>S: 3. can(role, permission)? (403 ERR_ROLE_FORBIDDEN)
    S->>S: 4. run.status = WAITING_HUMAN? (409 ERR_RUN_NOT_APPROVABLE)
    S->>S: 5. chạy lại policy trên máy chủ: allowedToExecute? (409 ERR_POLICY_BLOCKED)
    S->>S: 6. maker-checker (chỉ ký giải ngân PB4 Pha 2)
    S->>DB: initializeSagaSteps (7 bước PB1), insert approval, audit HUMAN_APPROVED, run EXECUTING_SAGA
    S->>DB: COMMIT
    S-)H: audit.appended, run.updated
    S->>G: runPlaybook1Phase1 (chạy trong chính request này)
    loop Bước 1 đến 4
        G->>A: lock ví nguồn, chuyển nội bộ, thu hồi token ngân hàng, stage ví đích chờ số điện thoại
        G->>DB: saga_steps cập nhật
        G-)H: saga.step
    end
    G->>DB: insert customer_handoffs (token băm, TTL 30 phút), run và ticket WAITING_CUSTOMER
    R-->>B: 200 {approvalId, runStatus WAITING_CUSTOMER, demoHandoffToken}
```

Hai chi tiết dễ nhầm:

- **Kiểm tra trước khi chạm vào Core đều nằm trong một transaction `IMMEDIATE`.** Hai lần bấm đồng thời chỉ có một lần giành được claim; lần kia nhận `deduplicated: true`.
- **Saga chạy ngay trong request.** `approve` chỉ trả lời sau khi bước 4 xong (hoặc sau khi rollback). Tiến độ từng bước đến trình duyệt qua SSE `saga.step`.

Bảy bước của PB1 (`SAGA_PLANS.PB1_CONSOLIDATION`):

| Bước | Hành động | Hoàn tác khi lỗi |
| :-: | :--- | :--- |
| 1 | `LOCK_ACCOUNT_A` | `UNLOCK_ACCOUNT_A` |
| 2 | `INTERNAL_LEDGER_TRANSFER` | `REVERSE_INTERNAL_TRANSFER` |
| 3 | `REVOKE_BANK_TOKENS` | `FLAG_RELINK_NOTICE` |
| 4 | `STAGE_HANDOFF_PENDING_PHONE` | `REVERT_STAGE_AND_TOKEN` |
| 5 | `BIND_NEW_PHONE_ACTIVE` | không (do khách thực hiện) |
| 6 | `SOFT_CLOSE_ACCOUNT_A` | không |
| 7 | `AUDIT_AND_CLOSE_TICKET` | không |

**Nhánh lỗi (`saga-rollback-fault`).** Bước 3 ném lỗi giả lập → `failSaga` đánh dấu bước 3 `FAILED`, rồi hoàn tác các bước đã `SUCCEEDED` theo thứ tự ngược (2 rồi 1).
Số dư hai ví về đúng giá trị ban đầu. Trong **cùng một transaction**: run thành `ROLLED_BACK`, audit `SAGA_ROLLED_BACK`, và
`openRetryRunInTx` (`engine/retry-service.ts`) mở **lượt chạy lại**:

- run mới cùng ticket, playbook, `parent_run_id` và `trigger_source`, có `retry_of_run_id` = run vừa hoàn nguyên (tối đa một lượt mỗi run, `idx_runs_retry_of`);
- một task FinQL chép spec của bằng chứng cũ (chạy lại trên trạng thái sandbox đã khôi phục), cùng bản sao các task OCR đã được người xác nhận
  (audit `OCR_EVIDENCE_CARRIED_OVER`); approval không được chép, nên PB4 Pha 2 vẫn cần Tier 1 trình rồi Tier 2 ký lại;
- audit `RUN_RETRY_OPENED` (run cũ) và `RETRY_RUN_OPENED` (run mới); ticket về `INVESTIGATING` rồi `WAITING_HUMAN` khi FinQL xong.

Lượt chạy lại sở hữu ticket giống run nó thay thế, không tái hiện lỗi giả lập của kịch bản (`scenarioFaultStep` bỏ qua), không tự mở thêm
run PB3, và là `latest_run_id` của ticket. `GET /runs/:id` của run cũ trả `retryRun`; UI hiện nút "Lượt chạy lại".

### 3.4. Khách xác nhận qua link (không cần phiên nhân viên)

```mermaid
sequenceDiagram
    autonumber
    participant K as Trình duyệt của khách
    participant R as Route handoff (công khai)
    participant DB as SQLite
    participant G as completePlaybook1Phase2
    participant T as TTL reaper (5 giây)

    K->>R: GET /api/handoff/:token
    R-->>K: thông tin đã che, không có token băm, token gốc, session_id
    K->>R: POST /api/handoff/:token/check-phone {phone}
    R-->>K: available, isRecycledSim, message
    K->>R: POST /api/handoff/:token/verify {phone, otpCode, biometricMatch}
    alt OTP 123456 và sinh trắc đúng (giả lập demo)
        R->>DB: UPDATE ... VERIFIED WHERE status = PENDING AND expires_at > now
        R->>G: bước 5 gắn số mới, bước 6 đóng mềm ví cũ, bước 7 audit và đóng ticket
        alt Pha 2 thành công
            G->>DB: run COMPLETED, ticket RESOLVED
            R-->>K: 200 {status VERIFIED, runId}
        else bước 5 hoặc 6 lỗi
            R->>DB: handoff CANCELLED, audit HANDOFF_PHASE2_FAILED
            R->>G: compensateSagaFromStep(5) → ROLLED_BACK + lượt chạy lại
            R-->>K: 409 ERR_HANDOFF_PHASE2_FAILED
        end
    else sai lần 1–2
        R->>DB: failed_attempts + 1 (có điều kiện PENDING), audit HANDOFF_VERIFICATION_FAILED
        R-->>K: 401 ERR_VERIFICATION_FAILED
    else sai lần 3
        R->>DB: LOCKED_FRAUD, audit HANDOFF_LOCKED_FRAUD
        R->>G: compensateSagaFromStep(5): mở khóa ví A, hoàn chuyển tiền, ROLLED_BACK + lượt chạy lại
        R-->>K: 401 ERR_LOCKED_FRAUD
    end
    Note over T,DB: Quá 30 phút (hoặc POST /handoff/:token/expire-now, chỉ khi còn PENDING)
    T->>DB: UPDATE ... EXPIRED WHERE status = PENDING, audit HANDOFF_TTL_EXPIRED
    T->>G: compensateSagaFromStep(5): hoàn tác bước 4 về 1, run ROLLED_BACK + lượt chạy lại
```

Mọi lượt reaper (bộ hẹn giờ, route verify, nút "Hết hạn ngay") chạy **tuần tự** qua `expireDueHandoffs` (`engine/handoff-service.ts`), nên một
run không bao giờ bị hoàn tác hai lần; một dòng lỗi được audit `HANDOFF_COMPENSATION_FAILED` và không chặn các dòng khác. Ba route công khai
`check-phone`, `verify`, `expire-now` giới hạn 30 lượt mỗi 10 phút cho mỗi (IP, link) (`ERR_RATE_LIMIT_HANDOFF`).

### 3.5. Trạng thái của PB1

| Thời điểm | `runs.status` | `tickets.status` |
| :--- | :--- | :--- |
| Vừa tạo từ kịch bản, FinQL xong | `WAITING_HUMAN` | `WAITING_HUMAN` |
| Sau khi claim, trong lúc Saga chạy | `EXECUTING_SAGA` | `WAITING_HUMAN` |
| Saga bước 1 đến 4 xong | `WAITING_CUSTOMER` | `WAITING_CUSTOMER` |
| Khách xác nhận (bước 5 đến 7) | `COMPLETED` | `RESOLVED` |
| Lỗi trong Saga, link hết hạn, sai OTP 3 lần, hoặc Pha 2 của khách lỗi | `ROLLED_BACK` (run cũ); lượt chạy lại `INVESTIGATING` → `WAITING_HUMAN` | `INVESTIGATING` → `WAITING_HUMAN` |
| Server khởi động lại giữa Saga | `recoverInterruptedSagas` đưa về trạng thái cuối hợp lệ (xem 5.6) | theo run |
| Từ chối (`REJECTED`) | `COMPLETED` | `RESOLVED` |
| Policy chặn cứng (Ví Trả Sau còn nợ) | không đổi; `approve` trả `409 ERR_POLICY_BLOCKED` | không đổi |
| Nghi ATO > 80 và chuyển cấp | `ESCALATED_SCAM` (run gốc) | `ESCALATED` |

---

## 4. PB2, PB3 và PB4 khác PB1 ở đâu

Phần chung (pipeline, FinQL, Decision Brief, approve, SSE) giữ nguyên. Chỉ ba thứ đổi: **bằng chứng**, **chính sách**, **kế hoạch Saga**.

### 4.1. PB2: đối soát giao dịch và bill giả

```mermaid
sequenceDiagram
    autonumber
    participant B as Trình duyệt
    participant V as Route vision
    participant AI as AI router
    participant DB as SQLite
    participant W as Worker (runTaskNow)
    participant G as Saga PB2

    B->>V: POST /api/runs/:id/vision {target PB2_BILL, sampleId hoặc imageBase64+mimeType}
    V->>V: quyền UPLOAD_CONFIRM_OCR, đúng 1 nguồn ảnh, tối đa 3MB, MIME + magic bytes, đúng playbook (409 nếu sai)
    V->>AI: analyzeImage (Bedrock, rồi Gemini, rồi fallback)
    V->>DB: task VISION_FORENSICS ở WAITING_HUMAN, chỉ lưu sha256 và kích thước, không lưu ảnh
    V-->>B: 201 {ocrMode SAMPLE_CANNED, MANUAL_ENTRY hoặc MODEL, fields, visualAnomalyScore}
    B->>V: POST /api/runs/:id/vision/:taskId/confirm {fields đã sửa}
    V->>DB: 1 transaction: xếp RECONCILE TXN, task OCR thành SUCCEEDED với confirmedFields, audit OCR_CONFIRMED_BY_HUMAN
    V->>W: chạy RECONCILE TXN qua scope guard
    W-->>V: FOUND hoặc NOT_FOUND_IN_LEDGER
    V->>DB: nếu số tiền khác Sổ cái, ghi AMOUNT_MISMATCH
    B->>B: duyệt như mục 3.3
    Note over G: NOT_FOUND_IN_LEDGER: PB2_FAKE_BILL, không ghi Core, audit FAKE_BILL_CONFIRMED<br/>FOUND và TIMEOUT_68: retry quyết toán. FOUND và FAILED: hoàn tiền.
```

- Ảnh mẫu 1-click ở chế độ `fallback` trả giá trị chuẩn (`SAMPLE_CANNED`); ảnh tải lên ở `fallback` trả form rỗng (`MANUAL_ENTRY`). Dữ liệu giả không bao giờ hiện như thể vừa đọc từ ảnh của người dùng.
- **OCR không tự quyết định.** `evaluateRunPolicy` chỉ dùng `confirmedFields`; mã giao dịch phải khớp `^TXN-[A-Z0-9-]{3,60}$` trước khi vào FinQL.
- Saga chỉ có 2 bước: thực hiện đối soát (hoặc xác nhận bill giả), rồi `AUDIT_AND_CLOSE_TICKET` → `COMPLETED` và `RESOLVED`.

### 4.2. PB3: truy vết dòng tiền và khóa ví khẩn cấp

PB3 thường là **run con** của PB1 hoặc PB4:

```mermaid
flowchart TD
    A["FinQL của run cha thành công<br/>(onFinqlTaskSucceeded)"] --> P{"policy.tier = AUTO_ESCALATE_ATO<br/>hoặc có policy.escalation?"}
    P -- "có" --> E["ensureScamEscalation (tự động)"]
    P -- "không" --> N["không làm gì"]
    U["Người bấm: POST /api/runs/:id/escalate-scam"] --> E
    E --> C{"Run cha đã có run con PB3?"}
    C -- "rồi" --> D["trả run con cũ, deduplicated: true"]
    C -- "chưa" --> K["tạo 1 run con PB3 (WAITING_HUMAN)<br/>+ task TRACE MONEY_TRAIL depth 3, 15 phút"]
    K --> Q["PB1: run cha thành ESCALATED_SCAM<br/>PB4: run cha giữ nguyên, vẫn cần Pha 1"]
    K --> T["Tier 2 duyệt đóng băng:<br/>APPROVE_PB3_EMERGENCY_FREEZE"]
```

- Tạo run con **không đóng băng gì**. Việc khóa ví là một quyết định riêng của Tier 2 (Tier 1 nhận `403 ERR_ROLE_FORBIDDEN`).
- Saga PB3: bước 1 `EMERGENCY_FREEZE_OUTBOUND` (không bao giờ khóa ví nạn nhân hay ví `is_sensitive_flagged`), bước 2 `ISSUE_INCIDENT_REPORT`. Không có hoàn tác: một lần khóa không bị gỡ vì bước báo cáo lỗi.

### 4.3. PB4: thừa kế, hai pha

```mermaid
sequenceDiagram
    autonumber
    participant T1 as Tier 1 (HTKH)
    participant T2 as Tier 2 (Pháp chế)
    participant P as Run PB4 Pha 1
    participant C as Run con PB4 Pha 2
    participant G as Saga
    participant DB as SQLite

    T1->>P: inject estate-phase1-postmortem-fraud
    Note over P: AUDIT ESTATE_CLAIM, POST_MORTEM_DRAINING_ALERT tự mở 1 run con PB3
    T1->>P: approve APPROVED (Pha 1)
    P->>G: bước 1 FREEZE_ESTATE_HOLD, bước 2 SUSPEND_AUTO_DEBITS, bước 3 HOLD_LOANS_AND_DISPUTES
    G->>DB: bước 3 cùng transaction ghi bản nháp outbox PENDING
    G->>DB: bước 4 RELEASE_ESTATE_OUTBOX, chỉ khi bước 1 đến 3 SUCCEEDED
    Note over P: run COMPLETED, ticket WAITING_CUSTOMER. Lỗi ở bước 3: hoàn nguyên, outbox không phát hành.
    T1->>C: POST /api/runs/:parent/estate-phase2
    C->>DB: run con (trigger ESTATE_PHASE2), AUDIT ESTATE_CLAIM mới, rồi WAITING_HUMAN
    Note over C: policy chặn với ERR_OCR_NOT_CONFIRMED, không bao giờ rơi về Pha 1
    T1->>C: vision PB4_NOTARIZED rồi confirm
    C->>C: confirmedEvidence, policy Pha 2: ERR_LEGAL_NOTICE_UNDER_15D, ERR_LEGAL_SHARE_MISMATCH, trần nợ Điều 615
    T1->>C: approve SUBMIT_TO_HQ_LEGAL
    T2->>C: approve APPROVED (ký giải ngân)
    C->>G: settleEstateAndSoftClose (1 transaction), 4 bước hiển thị, outbox SETTLEMENT_NOTICE
    Note over C: run COMPLETED, ticket RESOLVED
```

- **Pha 2 là run con riêng** vì Pha 1 đã kết thúc run của nó và không run nào quay lại `WAITING_HUMAN`. Run con có bước Saga riêng, nên không đụng ràng buộc `UNIQUE(run_id, step_index)`.
- **Run con quyết định trạng thái ticket** (`runOwnsTicket`): ticket chỉ thành `RESOLVED` khi Pha 2 xong. Run con PB3 thì không.
- **Maker-checker:** ký giải ngân chỉ hợp lệ khi đã có `SUBMIT_TO_HQ_LEGAL` do người khác trình; thiếu thì `409 ERR_MAKER_CHECKER`. Tier 1 ký thì `403`.
- **Kịch bản #8** (`estate-phase2-notarized-settle`) là đường tắt: Pha 2 chạy ngay trên run gốc, bằng chứng công chứng xác nhận trên chính run đó.
- **Run Pha 1 đã `COMPLETED` không nhận quyết định nữa.** `claimDecision` chỉ nhận run `WAITING_HUMAN`, nên `SUBMIT_TO_HQ_LEGAL` hay `APPROVED` trên run Pha 1 trả `409 ERR_RUN_NOT_APPROVABLE`. Muốn xử lý Pha 2 phải mở run con.
- **Đã xác nhận OCR công chứng trên run Pha 1 trước khi mở run con vẫn mở được.** Điều kiện mở: run cha `COMPLETED`, có approval `APPROVED`, và bước Saga 1 của nó là `FREEZE_ESTATE_HOLD` đã `SUCCEEDED` (tức run cha đã thực hiện phong tỏa Pha 1). Bằng chứng xác nhận trên run cha không chuyển sang run con: policy tính theo task của chính từng run, nên run con vẫn bị chặn với `ERR_OCR_NOT_CONFIRMED` cho đến khi xác nhận lại OCR công chứng trên run con.
- **Run gốc kịch bản #8 không bao giờ mở được run con**, kể cả sau khi đã tất toán (lúc đó run cũng `COMPLETED`, có approval `APPROVED` và có bằng chứng). Bước Saga 1 của nó là `LIQUIDATE_SAVINGS_TO_ESTATE`, không phải `FREEZE_ESTATE_HOLD`, nên `POST /api/runs/:id/estate-phase2` trả `409 ERR_ESTATE_PHASE2_NOT_APPLICABLE`. Run Pha 1 chưa hoàn tất trả `409 ERR_ESTATE_PHASE1_NOT_COMPLETED`.
- **Giới hạn đã biết (client):** nhánh này chưa có lời gọi `/estate-phase2` và chưa có nút "Mở Run Pha 2". `isEstatePhase2` trong `src/client/lib/run-rules.ts` coi run PB4 có OCR công chứng đã xác nhận là Pha 2, nên trên run Pha 1 đã `COMPLETED` giao diện vẫn hiện "Trình Hội sở" và nhận `409`. Phần này thuộc nhánh UI `[FE-DOC]`.

---

## 5. Phần dùng chung cho mọi luồng

### 5.1. Copilot Chat (trả lời ngay, làm việc sau)

```mermaid
sequenceDiagram
    autonumber
    participant B as Trình duyệt
    participant R as Route copilot
    participant H as SSE hub
    participant W as Worker (runTaskNow)

    B->>R: POST /api/copilot/chat {runId, message}
    R-->>B: 202 {runId, taskId, status QUEUED} (dưới 200ms)
    R-)H: copilot.progress GENERATING_SPEC
    R->>R: spec-generator (số dài thay bằng placeholder trước khi gọi mô hình)
    R-)H: copilot.progress EXECUTING_FINQL
    R->>W: tạo task FINQL_QUERY rồi runTaskNow
    alt task SUCCEEDED
        R-)H: SYNTHESIZING
        R->>R: synthesizeText(<cau_hoi> + <du_lieu>, system [BASE, COPILOT_ANSWER])
        alt mô hình trả OUT_OF_SCOPE, hoặc fallback khớp từ khóa ngoài phạm vi
            R->>R: audit COPILOT_OUT_OF_SCOPE (không lưu câu hỏi)
            R-)H: COMPLETED {answer cố định, outOfScope: true, aiMode}
        else trong phạm vi
            R-)H: COMPLETED {answer plain text + "Nguồn: FinQL task …", citedTaskIds, aiMode}
        end
    else FAILED_VALIDATION, DEAD_LETTERED hoặc chưa xong sau 3s
        R-)H: FAILED {message tiếng Việt, errorCode}
        Note over R: không gọi mô hình. Ví dụ ERR_FINQL_OUT_OF_TICKET_SCOPE
    end
```

- **System prompt.** Hướng dẫn nằm trong 2 system block (`ai/system-prompts.ts`): `BASE_SYSTEM_PROMPT` (vai trò, phạm vi, Zero-PII,
  không bịa số liệu hay điều luật, chống prompt injection, plain text) và block riêng `COPILOT_ANSWER_PROMPT` (cách trình bày, mã
  `OUT_OF_SCOPE`, bảng tham chiếu nghiệp vụ tĩnh). Tin nhắn `user` chỉ chứa dữ liệu: câu hỏi trong `<cau_hoi>`, kết quả FinQL đã che
  trong `<du_lieu>`; thẻ do người dùng gõ vào bị xóa trước (`stripPromptTags`).
- **Phạm vi.** Dữ liệu ticket đang mở, quy trình 4 playbook, trạng thái và mã lỗi, các quy định trong bảng tham chiếu. Câu hỏi ngoài phạm vi
  nhận thông báo cố định `COPILOT_OUT_OF_SCOPE_MESSAGE`. Khi có mô hình, chỉ mã `OUT_OF_SCOPE` mới gây từ chối; danh sách từ khóa
  (`ai/copilot-scope.ts`) chỉ dùng trên đường xác định (fallback hoặc mô hình trả rỗng). Lưu ý: truy vấn FinQL chỉ đọc vẫn chạy trước bước này.
- **Định dạng.** `normalizePlainText(..., 'list')` (`ai/output-format.ts`) bỏ markdown (`**`, `#`, bảng, code fence, link, HTML, emoji),
  đổi mọi bullet thành `- ` và bỏ dòng "Nguồn:" mô hình tự viết. Sau đó `redactLongDigitRuns`, cắt 1500 ký tự, rồi server gắn
  `\n\nNguồn: FinQL task …`. UI hiển thị bằng `whitespace-pre-wrap`; tin bị từ chối có viền amber và nhãn "Ngoài phạm vi".

### 5.2. Idempotency và gửi lại

- **Quyết định:** khóa `approve:<runId>:<decision>`. Cùng khóa hoặc cùng `(run, decision)` → trả lại quyết định cũ với `deduplicated: true`, không chạy Saga lần hai.
  Khóa dùng cho quyết định khác → `409 ERR_IDEMPOTENCY_KEY_REUSED`. Vai trò khác không có quyền → `403`.
- **Task:** `idempotency_key` duy nhất theo phiên (ví dụ `synth:<taskId>`, `ocr-confirm:<taskId>`, `escalation:<runId>:trace`).
- **Adapter:** mỗi thao tác ghi dùng khóa riêng (`pb1:<runId>:step2`, `comp:<runId>:step:<n>`), lưu trong `executed_idempotency_keys`.
- **Mở Pha 2 và chuyển cấp PB3:** mỗi run cha chỉ có một run con cùng loại (sau rollback là lượt chạy lại mới nhất); gọi lại trả run con hiện tại.
  UI mở Pha 2 bằng nút "Mở Pha 2 (Tất toán di sản)" trên run PB4 Pha 1 đã `COMPLETED` (quyền `OPEN_ESTATE_PHASE2`).
- **Lượt chạy lại:** một lượt mỗi run `ROLLED_BACK` (`idx_runs_retry_of`).
- **Chạy lại truy vấn bằng chứng:** `POST /runs/:id/rerun-evidence` (quyền `RERUN_EVIDENCE_QUERY`) chỉ khi run chưa có bằng chứng và task FinQL
  bước 1 đã `DEAD_LETTERED` (lỗi `FAILED_VALIDATION` là cố định nên không chạy lại); khóa `rerun:<runId>:<n>`, audit `EVIDENCE_QUERY_RERUN`.
- **Retry của worker:** lỗi không phải validation thì task về `QUEUED` với `next_attempt_at` = 1s, 2s, 4s (+ ≤ 250ms jitter); sau 3 lần thì `DEAD_LETTERED`.
  Chỉ worker đang giữ lease mới ghi được kết quả (`WHERE lease_owner = ?`), nên kết quả và `FINQL_EXECUTED` không bao giờ ghi hai lần.

### 5.3. Audit hash-chain và truy cập dữ liệu gốc

- Mỗi hành động quan trọng gọi `appendAuditLog`, bọc trong `BEGIN IMMEDIATE`. Từ schema v3:
  `entry_hash = SHA-256(JSON[prev_hash, audit_id, session, run, task_id, actor_type, actor_id, action, detail, thời điểm])`, nên sửa người
  thao tác hay chuyển dòng sang task khác cũng làm hỏng chuỗi. `GET /api/audit/verify` tính lại chuỗi của phiên; tab Tasks & Audit hiện kết quả.
- Tên hành động đáng chú ý: `FINQL_EXECUTED`, `SOC_INSIDER_THREAT_ALERT`, `HUMAN_APPROVED`, `SAGA_ROLLED_BACK`, `HANDOFF_TTL_EXPIRED`, `OCR_CONFIRMED_BY_HUMAN`,
  `AMOUNT_MISMATCH`, `DECISION_BRIEF_READY`, `ESTATE_PHASE2_OPENED`, `ROLE_SWITCHED`, `PII_UNMASKED_VIEW`,
  `COPILOT_OUT_OF_SCOPE` (detail: `ai_mode`, `detected_by` MODEL hoặc KEYWORD, người hỏi; không lưu câu hỏi),
  `RUN_RETRY_OPENED`, `RETRY_RUN_OPENED`, `OCR_EVIDENCE_CARRIED_OVER`, `HANDOFF_VERIFICATION_FAILED`, `HANDOFF_LOCKED_FRAUD`, `HANDOFF_PHASE2_FAILED`,
  `HANDOFF_COMPENSATION_FAILED`, `SAGA_RECOVERED` (detail `strategy`), `SAGA_RECOVERY_FAILED`, `EVIDENCE_QUERY_RERUN`.
- `PII_UNMASKED_VIEW` cũng được ghi khi luồng SSE của Tier 2 nhận khung có dữ liệu Tier 1 chỉ thấy bản che (`source: SSE`, `event_type`), một dòng
  mỗi 5 phút cho mỗi (run, người xem).
- Nội dung nhạy cảm không vào audit: CCCD trong diff OCR bị che, ghi chú tự do của người duyệt chỉ nằm ở bảng `approvals`.

### 5.4. SSE (`GET /api/runs/:id/stream`)

- Header `Content-Type: text/event-stream`, `X-Accel-Buffering: no`, khung đầu `: connected`, nhịp tim `: ping` mỗi 20 giây (Caddy không nén luồng này).
- Mỗi người nghe gắn với `(phiên, run, vai trò)`. `publish` che payload theo vai trò **ngay trước khi ghi khung**.
- Sự kiện: `task.updated` (mọi task FinQL kết thúc, kể cả lỗi; task OCR), `saga.step`, `run.updated`, `audit.appended` (kể cả `FINQL_EXECUTED`),
  `copilot.progress`, `server.shutdown`.
- Tối đa 5 luồng mỗi phiên (luồng cũ nhất bị đóng khi có luồng thứ 6). Client dùng một `EventSource` cho mỗi `(run, persona)`, gom làm mới 250ms, và chỉ poll khi luồng đứt.
- Vai trò của luồng được cố định lúc kết nối; đổi persona thì client mở luồng mới.

### 5.5. Chuỗi AI và các điểm rơi về fallback

| Việc | Đầu vào gửi mô hình | Khi mô hình lỗi hoặc trả sai |
| :--- | :--- | :--- |
| NL → FinQL spec (`spec-generator.ts`) | prompt đã thay số dài bằng `{{ID_n}}` | spec xác định dựng từ prompt gốc; spec sai kiểu cũng rơi về đây |
| Decision Brief, HTKH Advisory, Copilot | system `[BASE, <tác vụ>]` (`ai/system-prompts.ts`); `user` chỉ chứa dữ liệu trong thẻ `<du_lieu>` (Copilot thêm `<cau_hoi>`), đã `applyRbacPiiMask(..., 'CSKH_TIER1')` + `redactLongDigitRuns` | văn bản xác định theo từng playbook. Câu trả lời của mô hình đi qua `normalizePlainText` (Copilot: `list`; Brief và thư chia buồn: `prose`, một đoạn), `redactLongDigitRuns`, rồi cắt (Copilot 1500, Brief 1200, thư chia buồn 800 ký tự). Rỗng sau khi làm sạch, hoặc Brief/thư trả `OUT_OF_SCOPE`, thì dùng văn bản xác định |
| OCR (`vision-ocr.ts`) | ảnh (không PII trong prompt); văn bản trong ảnh coi là dữ liệu | ảnh mẫu: giá trị chuẩn; ảnh tải lên: form nhập tay |

Router thử tuần tự `bedrock → gemini → fallback`; mỗi provider có timeout 15 giây, mỗi lần tụt bậc ghi một dòng log `[AI] a -> b op=... reason=...` (không kèm prompt).
**Hạn chót tổng** (`deadlineAt`): mỗi provider chỉ được thời gian còn lại; còn dưới 2 giây thì vào thẳng fallback (`reason=DEADLINE_EXCEEDED`).
Copilot Chat 25 giây cho cả sinh spec và tổng hợp; `COPILOT_SYNTHESIS` 60 giây cho Brief cộng thư chia buồn (lease 120 giây);
tạo ticket và inject kịch bản 20 giây cho sinh spec.
Mọi provider trong chuỗi nhận cùng prompt và cùng system block: Bedrock gửi `system: [{text}]` (proxy cho tối đa 2 block), Gemini gửi
`config.systemInstruction` (nối 2 block) với `temperature: 0.2` như Bedrock, fallback bỏ qua.
`/api/health` báo `aiProviderChain` và `aiLastAnsweredBy`.

### 5.6. Worker, hết hạn và tắt máy

| Bộ hẹn giờ | Chu kỳ | Việc |
| :--- | :-: | :--- |
| Poll | 300ms | lấy task `QUEUED` cũ nhất đã tới `next_attempt_at`; task hết lease về `QUEUED` (còn lượt) hoặc `DEAD_LETTERED`; task OCR hết lease (60 giây) thành `DEAD_LETTERED` `ERR_VISION_INTERRUPTED` |
| TTL reaper | 5 giây | link Handoff hết hạn → hoàn tác Saga PB1 (tuần tự với mọi lượt reaper khác) |
| Heartbeat SSE | 20 giây | `: ping` tới mọi luồng |
| Session janitor | 5 phút | xóa phiên quá `SESSION_TTL_HOURS`, rồi `wal_checkpoint(TRUNCATE)` |

**Khởi động:** sau `initDb`, trước worker và HTTP server, `recoverInterruptedSagas` (`engine/saga-recovery.ts`) xử lý:

| Trạng thái gặp | Chiến lược |
| :--- | :--- |
| `EXECUTING_SAGA`, mọi bước của nhân viên đã `SUCCEEDED` (hoặc PB1 đã có Handoff) | `FINISH`: ghi trạng thái cuối của plan |
| `EXECUTING_SAGA`, có bước `FAILED`/`COMPENSATING`, plan có hoàn tác (PB1, PB4 Pha 1) | `COMPENSATE` từ bước đầu chưa xong → `ROLLED_BACK` + lượt chạy lại |
| `EXECUTING_SAGA`, dừng giữa chừng | `RESUME`: chạy lại Saga từ bằng chứng đã lưu; adapter idempotent nên hiệu ứng đã có chỉ được phát lại |
| `WAITING_CUSTOMER`, Handoff `VERIFIED` | `RESUME` bước 5–7 |
| `WAITING_CUSTOMER`, Handoff `EXPIRED`/`LOCKED_FRAUD`/`CANCELLED` | `COMPENSATE` từ bước 5 |

Mỗi run ghi `SAGA_RECOVERED` (hoặc `SAGA_RECOVERY_FAILED` và để lại cho lần khởi động sau).

`SIGTERM` → `createGracefulShutdown` (`shutdown.ts`): dừng worker, gửi `server.shutdown` rồi đóng mọi SSE, ghi các `ROLE_SWITCHED` đang chờ, `server.close()`,
**luôn** `closeDb()` (checkpoint WAL) rồi thoát mã 0. Container chạy `node --import tsx` trực tiếp với `init: true` để tín hiệu đến được Node.

### 5.7. Đổi persona

`POST /api/runs/:id/actor-switch {toPersonaId}` trả `202` và ghi `ROLE_SWITCHED`. Các lần đổi liên tiếp trong 5 giây gộp thành một dòng; đổi A → B → A không ghi gì.

---

## 6. Bảng tra: bước nào nằm ở tệp nào

| Bước | Tệp |
| :--- | :--- |
| Khởi động, worker, tắt máy | `src/server/index.ts`, `src/server/shutdown.ts`, `src/server/engine/worker.ts` |
| Thứ tự middleware, mount route | `src/server/app.ts`, `src/server/http/routes/index.ts` |
| Danh tính và phiên | `src/server/http/middleware/session-context.ts`, `src/shared/personas.ts`, `src/shared/permissions.ts` |
| Rate limit (AI, FinQL Console, Handoff, phiên mới), log, lỗi | `middleware/rate-limiter.ts`, `middleware/request-context.ts`, `middleware/error-handler.ts` |
| Tạo ticket, đọc run, duyệt, chuyển cấp, mở Pha 2, chạy lại bằng chứng | `src/server/http/routes/tickets.routes.ts`, `engine/rerun-service.ts` |
| Kiểm hash-chain audit | `routes/audit.routes.ts` (`GET /api/audit/verify`) |
| Lượt chạy lại sau rollback, recovery khi khởi động | `engine/retry-service.ts`, `engine/saga-recovery.ts`, `engine/task-runner.ts` |
| Customer Handoff (verify, khóa, reaper) | `engine/handoff-service.ts`, `routes/handoff.routes.ts` |
| Sao lưu SQLite, smoke test Live | `scripts/backup-db.mjs`, `scripts/smoke-live.mjs` |
| Kịch bản 1-click, reset | `routes/sandbox.routes.ts`, `src/server/adapter/sandbox/scenarios.ts`, `seed-data.ts` |
| Copilot Chat, FinQL Console | `routes/copilot.routes.ts` |
| OCR | `routes/vision.routes.ts`, `engine/vision-service.ts`, `vision-input.ts`, `vision-ocr.ts` |
| Link Handoff của khách | `routes/handoff.routes.ts` |
| Spec từ ngôn ngữ tự nhiên | `src/server/ai/spec-generator.ts`, `src/shared/finql/{spec,compiler}.ts` |
| FinQL: parse, validate, scope guard, thực thi | `src/server/finql/{lexer,parser,validator,scope-guard,executor,pii-masker}.ts` |
| Chuỗi AI | `src/server/ai/provider.ts`, `ai/providers/{bedrock,gemini,fallback}.provider.ts` |
| System prompt, chuẩn hóa output, phạm vi Copilot | `ai/system-prompts.ts`, `ai/output-format.ts`, `ai/copilot-scope.ts` |
| Decision Brief, Advisory | `engine/decision-brief.ts`, `engine/run-lifecycle.ts`, `ai/copilot-agent.ts` |
| Chính sách (Policy-as-Code) | `engine/policy-engine.ts`, `engine/run-context.ts` |
| Duyệt, idempotency, maker-checker | `engine/approval-service.ts` |
| Saga PB1 đến PB4, hoàn tác, outbox | `engine/saga-orchestrator.ts`, `engine/estate-documents.ts`, `db/repositories/outbox.repo.ts` |
| Chuyển cấp PB3, mở Pha 2 PB4 | `engine/escalation-service.ts`, `engine/estate-phase2-service.ts` |
| Đổi persona | `engine/actor-switch.ts`, `routes/actor.routes.ts` |
| SSE | `engine/sse-hub.ts`, `engine/run-events.ts` |
| Mask-on-Read, `PII_UNMASKED_VIEW` | `middleware/mask-serializer.ts`, `finql/pii-masker.ts` |
| Schema, phiên bản schema, audit | `db/schema.sql`, `db/client.ts`, `db/repositories/audit.repo.ts` |
| Hạ tầng | `Dockerfile`, `deploy/{Caddyfile,docker-compose.yml}`, `.github/workflows/ci-cd.yml`, `deploy/lambda-bedrock-proxy/` |

Đọc thêm: `docs/architecture.md` (thiết kế), `docs/vision-scope.md` (phạm vi và rủi ro), `docs/infrastructure.md` (triển khai), `LOCAL_DEV.md` (chạy máy).
