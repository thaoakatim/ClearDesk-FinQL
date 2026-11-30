# PROJECT TASK LIST & 2-MEMBER EXECUTION PLAN (72-HOUR KIRO BLITZ)

**Dự án:** ClearDesk FinQL — Trợ lý AI Đa tác nhân, `FinQL` Engine & Saga Orchestrator  
**Tham chiếu:** `vision-scope.md` (`v1.3`) · `architecture.md` (`v1.3`) · `infrastructure.md` (`v1.3`) · `AGENTS.md`  
**Phiên bản:** `1.4 (2-Member Optimized Sprint — Cập nhật: 30/11/2026)`  
**Khung thời gian:** Hạ tầng & CI/CD đã LIVE (`27/11`) · Tăng tốc Code & Đóng gói (`30/11` → Nộp sớm `20:00, 03/12/2026`, đóng băng đến `11/12/2026`)

> **Audit trạng thái codebase:** kiểm tra tại `HEAD f75f41d` trên branch `develop`. `npm run typecheck`, `npm run lint`, `npm test` (7 files / 45 tests) và `npm run build` đều xanh. `[x]` dưới đây chỉ áp dụng cho phần đã có trong code và được kiểm chứng cục bộ; các mục cần Live URL, tài liệu nộp bài, hoặc tính năng còn placeholder vẫn giữ `[ ]`.

---

## 1. Phân công 2 Thành viên Song song (0% Merge Conflict — $80 Kiro Strategy)

Để 2 người chạy song song tối đa mà **không đụng sửa chung file** và không bị chờ nhau:

| Ký hiệu Role | Thành viên phụ trách | Vùng sở hữu mã nguồn (Độc quyền — 0% Conflict) | Đầu ra trọng tâm |
| :--- | :--- | :--- | :--- |
| **`[BE]`** | **Backend, AI, FinQL & DevOps Lead** | `src/shared/*`, `src/server/*`, `tests/*`, `README.md`, `.github/workflows/*` | Contract Layer, SQLite WAL, `FinQL` + Tiền kiểm NĐ 13/2023, Lambda Bedrock Proxy + Fallback, Worker/Saga 4 Playbooks, Unit Tests, `.zip` sạch & `FREEZE_DEPLOY` |
| **`[FE-DOC]`** | **Frontend, UX & Pitch Lead** | `src/client/*`, `public/samples/*`, `index.html`, Slide/HDSD/Video | 4 ảnh mẫu 1-click, Giao diện 3 cột React 19 + Tailwind v4, Customer Handoff Modal, Guided Tour, **10 Slide PDF Chung kết**, **HDSD A4 PDF**, **Video Demo ≤ 2p45s** |

### Quy tắc Vận hành Kiro IDE ($40/người × 2 = $80 — Chống cháy credit & Chống bug)
1. **Batch vừa tay (~5–7 file / lần):** Không tách lẻ 25 task nhỏ (chậm), cũng không ném 1 Epic 20 file vào 1 chat (dễ lỗi & đốt credit). Chạy đúng **6 Batch** (chia UI thành **5A** và **5B**).
2. **Bắt buộc bấm `New Chat` sau mỗi Batch:** `AGENTS.md` đã tự nạp qua `.kiro/steering/agents-harness.md` nên chat mới vẫn nhớ đủ 100% luật mà tiết kiệm 3–4x token.
3. **Phân bổ Model thông minh (Tối ưu chất lượng / chi phí):**
   * **Opus** *(logic khó, dễ dính bug race-condition/SQLite)*: Chỉ dùng cho **Batch 1** (Schema/Contract/Sandbox), **Batch 2** (`FinQL` Compiler + NĐ 13 Guard), **Batch 4** (Worker + Saga Rollback/Outbox).
   * **Sonnet** *(nhanh, chuẩn, rẻ)*: Dùng cho **Batch 3** (AI Provider + Policy), **Batch 5A & 5B** (toàn bộ React 19 + Tailwind UI), **Batch 6** (Sample PNGs + Polish).
4. **Cổng kiểm chứng sau mỗi Batch:** Luôn chạy `npm run typecheck && npm run lint && npm test` xanh 100% → `git commit && git push origin main` để CI/CD tự đẩy lên **`https://cleardesk-finql.duckdns.org`**.
5. **MoSCoW Guardrail (Bảo vệ chất lượng Chung kết):** Toàn bộ 4 Playbooks (PB1→PB3 ATO + Handoff/Rollback, PB2 Hybrid Fake Bill, PB4 Digital Estate 2 Pha chuẩn BLDS 2015 / Luật Công chứng 2024 + 4 nhóm nghĩa vụ MoMo + HTKH Brief) và Tiền kiểm NĐ 13/2023 (`ACC-VIP-999`) phải **Feature Freeze vào tối `01/12`** để giữ nguyên 2 ngày `02–03/12` cho QA, 10 Slide khóa cứng và Video!

---

## 2. Trạng thái Công việc Theo 6 Batch Thực thi (WBS)

### ✅ Đã Hoàn thành (26/11 – 29/11/2026)
- [x] **T0.1 & T0.2 `[ALL]`** Hoàn tất đăng ký đội thi & rà soát đề MoMo Tech Contest 2026.
- [x] **T0.3 `[BE]`** Khởi tạo Monorepo Walking Skeleton (`package.json` giữ `tsx` trong `dependencies`, tách `tsconfig.client.json` / `tsconfig.server.json`, `vite.config.ts`, `vitest.config.ts`, `eslint.config.js`, `src/server/{index,app}.ts` có Graceful `SIGTERM` WAL flush).
- [x] **T0.5 `[ALL]`** Kích hoạt Kiro IAM Identity Center, chốt `AGENTS.md` + `.kiro/steering/agents-harness.md`, chốt **4 file Docs `v1.3`** và kiểm chứng **Amazon Bedrock Nova Lite (`apac.amazon.nova-lite-v1:0`) qua AWS Lambda Proxy (`cleardesk-bedrock-proxy`, role `hackathon-bedrock-lambda`, ~378ms, zero static AWS keys)**.
- [x] **T4.3 `[BE]`** Hoàn thiện `GET /api/health` (DB + Worker Heartbeat `< 5000ms`), `/robots.txt` và `tests/health.test.ts` xanh.
- [x] **T6.0a & T6.0b `[BE]`** **LIVE & GREEN** tại **`https://cleardesk-finql.duckdns.org`** (AWS Lightsail Ubuntu 24.04 `ap-southeast-1` + `1GB Swapfile` + Caddy Auto TLS 1.3 + 3-stage `Dockerfile` + GHCR `ghcr.io/thaoakatim/cleardesk-finql` + GitHub Actions CI/CD Auto-Rollback & `FREEZE_DEPLOY`).

---

### 🔥 Batch 1 — Contract Layer, SQLite WAL & 8 Scenarios Sandbox (`[BE]` — Kiro **Opus** — 45 phút, Sáng `30/11`)
*Mục tiêu: Khóa hợp đồng chung & đẩy lên `main` trước 12:00 để `[FE-DOC]` kéo về code song song ngay đầu giờ chiều.*
- [x] **B1.1 (`T0.4`)** Xây dựng `src/shared/types/{rbac,workflow,fintech,api,index}.ts` (3 actors: `CSKH_TIER1`, `RISK_OPS_TIER2`, `CUSTOMER_HANDOFF`; Workflow & Sandbox types; `HtkhEstateAdvisory` 3 khối; `NOT_FOUND_IN_LEDGER`) + `src/shared/finql/{spec,compiler}.ts` (4 intent gồm `AUDIT_ESTATE_CLAIM`) + `src/shared/mocks/ui-fixtures.ts`.
- [x] **B1.2 (`T1.1`, `T1.5`)** Xây dựng `src/server/db/schema.sql` (SQLite WAL, mọi bảng gắn `session_id`, **khóa ngoại phức hợp `(session_id, id)`**, thêm `estate_obligations`, `merchants`, `is_sensitive_flagged`, `demo_handoff_token`), `client.ts` và `repositories/{session,workflow,audit}.repo.ts` (`appendAuditLog()` bọc `BEGIN IMMEDIATE` chống rẽ nhánh hash-chain).
- [x] **B1.3 (`T1.2`, `T1.3`, `T1.4`)** Xây dựng `src/server/adapter/interface.ts` (`IFintechCoreAdapter` tách rõ Read-Only / Governed Write) và `sandbox/{sandbox-adapter,seed-data,scenarios}.ts` mô phỏng 5 services, tài khoản VIP **`ACC-VIP-999` (`is_sensitive_flagged = 1`)** và đủ **8 kịch bản 1-click**:
  1. `duplicate-clean` (CMND 9 số + SIM mất ↔ CCCD 12 số + SĐT tạm → Handoff gắn SĐT mới)
  2. `duplicate-paylater-blocker` (Nợ Ví Trả Sau 1.250.000đ → `BLOCKED_POLICY`)
  3. `duplicate-ato-scam` (ATO 94% → tự leo thang PB3)
  4. `saga-rollback-fault` (Lỗi timeout Step 3 → tự Rollback ngược `k-1 → 1`)
  5. `fake-bill-napas-timeout` (Ca kẹt `TIMEOUT_68` + Ca Fake Bill `NOT_FOUND_IN_LEDGER`)
  6. `scam-3hop` (45.000.000đ tẩu tán 3 tầng ví trong 8 phút → Money-Trail Graph & Freeze)
  7. `estate-phase1-postmortem-fraud` (Giấy chứng tử `18/11` + rút trộm `15.000.000đ` ngày `20/11` → `POST_MORTEM_DRAINING_ALERT` mở PB3 + 4 nhóm nghĩa vụ MoMo + HTKH Advisory)
  8. `estate-phase2-notarized-settle` (Văn bản công chứng đủ 15 ngày niêm yết + case `< 15 ngày` chặn theo Điều 59 Luật Công chứng 2024 + cấn trừ `PARTNER_LOAN` theo Điều 615 BLDS 2015)
- [x] **B1.4** Viết `tests/sqlite-isolation-audit.test.ts` (Composite FK, 2 session Reset độc lập, Hash-chain tuần tự) → `npm run typecheck && npm test` xanh → **`git push origin main`**. *(Đã kiểm thử cục bộ; repository hiện đang ở `develop`, chưa xác nhận push `main`.)*

---

### 🔥 Batch 2 — Lõi `FinQL`, Tiền kiểm NĐ 13/2023 & Mask-on-Read (`[BE]` — Kiro **Opus**)
- [x] **B2.1 (`T2.1`, `T2.2`)** Viết `src/server/finql/{lexer,parser}.ts` theo ngữ pháp EBNF phẳng (4 động từ gồm `AUDIT ESTATE_CLAIM`, chặn mutation `ERR_FINQL_MUTATION_FORBIDDEN`).
- [x] **B2.2 (`T2.3`)** Viết thật trong `validator.ts`: (a) chặn chuỗi ID rỗng `""` (`ERR_FINQL_EMPTY_IDENTIFIER`); (b) **Tiền kiểm Nghị định 13/2023/NĐ-CP Ticket-Bound Scope Guard** chặn TRƯỚC khi đọc DB nếu soi tài khoản ngoài phạm vi ticket (nhất là `ACC-VIP-999`) → trả `ERR_FINQL_OUT_OF_TICKET_SCOPE` (`FAILED_VALIDATION`) + ghi `SOC_INSIDER_THREAT_ALERT` vào `audit_logs`. *(Đã xong: `scope-guard.ts` kiểm tra 2 lớp `PRE_READ` + `POST_READ`, phạm vi = khách hàng của `subject_ref_id` + luật PB2 (tra TXN không nhạy cảm) + PB3 (≤ 4 hops money-trail); đúng 1 `SOC_INSIDER_THREAT_ALERT`/task, che SĐT/CCCD trong `attempted_target` & `compiled_finql`.)*
- [x] **B2.3 (`T2.4`, `T2.5`)** Viết `pii-masker.ts` (`CSKH_TIER1`, `RISK_OPS_TIER2`, `CUSTOMER_HANDOFF`) và `executor.ts` (`NOT_FOUND_IN_LEDGER`, lưu raw + `sensitivity_level`).
- [x] **B2.4 (`T2.7`)** Bổ sung test trong `tests/finql-security.test.ts` chứng minh `ACC-VIP-999` bị chặn trước khi đọc DB + ghi `SOC_INSIDER_THREAT_ALERT` và test chặn ID rỗng `""` ở `validator.ts`.

---

### 🔥 Batch 3 — `IAiProvider` Lambda Bedrock Proxy, Vision & Legal Policy Engine (`[BE]` — Kiro **Sonnet** — 60 phút, Chiều `30/11`)
- [x] **B3.1 (`T3.1`, `T3.6`)** Viết `src/server/ai/provider.ts` (Router timeout `15s` + auto fallback `aiMode: "fallback"`), `providers/bedrock.provider.ts` (gọi `POST process.env.BEDROCK_PROXY_URL` + header `X-Proxy-Secret` + Vision `bytesBase64`, zero static AWS keys), `providers/gemini.provider.ts` (alt), `providers/fallback.provider.ts` (deterministic Vietnamese fallback cho 4 Playbooks, Copilot & Sample Vision).
- [x] **B3.2 (`T3.2`, `T3.3`, `T3.5`)** Viết `spec-generator.ts`, `vision-analyzer.ts` (PB2 Fake Bill OCR + PB4 Giấy chứng tử & Văn bản công chứng OCR) và `copilot-agent.ts` (**bắt buộc Zero-PII-to-LLM:** luôn `applyRbacPiiMask(raw, 'CSKH_TIER1')` trước khi gọi AI viết `Decision Brief`, `Bản nháp Thông báo Gia đình` và `Copilot Chat`).
- [x] **B3.3 (`T3.4`)** `policy-engine.ts` đã có luật PB4 thật (`tests/policy-engine-estate.test.ts`): Pha 1 phát hiện `POST_MORTEM_DRAINING_ALERT` (`postDateTransactions.length > 0` → khuyến nghị Run con PB3 qua `escalation`), tách 4 nhóm nghĩa vụ + `HtkhEstateAdvisory` 3 khối (khối 3 qua Zero-PII-to-LLM); Pha 2 chặn cứng `ERR_LEGAL_NOTICE_UNDER_15D` (Điều 59 Luật Công chứng 2024), `ERR_LEGAL_SHARE_MISMATCH` (Điều 650–651 BLDS 2015), áp `CAP_DEBT_TO_ESTATE = min(nợ có ủy quyền, tổng di sản)` (Điều 615 BLDS 2015) và cảnh báo (không chặn) `ERR_PENDING_DISPUTE_HOLD` với phần giữ trong `hold_vnd`. *(Việc tạo Run con PB3 và truyền `estateSettlement` từ OCR vào route do Batch 4 nối; xem B4.2.)*

---

### 🔥 Batch 4 — Worker, Safe Saga Orchestrator & REST/SSE APIs (`[BE]` — Kiro **Opus** — 90 phút, Tối `30/11`)
- [x] **B4.1 (`T2.6`, `T2.8`)** Viết `src/server/engine/sse-hub.ts` (Mask-on-Read theo `subscriber.role`, heartbeat 20s) và `worker.ts` (poll 300ms bọc `try/catch`, `lastWorkerHeartbeatAt`, lease recovery, exponential retry, TTL Reaper 5–10s, Session Janitor 5m).
- [ ] **B4.2 (`T4.1`)** **Đang hoàn thiện:** Saga PB1 Phase 1/2 và rollback Step 3 đã có; PB2/PB3 còn tối giản và PB4 hiện mới là plan Phase 1 shim, chưa đủ 2 pha HITL + Transactional Outbox.
  - PB1: 2-Phase Consolidation + `demo_handoff_token` + Fault Step 3 Rollback + Resume Pha 2.
  - PB2 & PB3: Refund/Retry idempotent & `EMERGENCY_FREEZE` (liên thông từ PB1 & PB4).
  - PB4 (**Strict HITL & Transactional Outbox**): Pha 1 đảo ngược được (`FROZEN_ESTATE_HOLD` → `SUSPENDED_ESTATE` Nhóm 2 & 3 → Hold Nhóm 1 & 4 → Step 4 mới phát hành Giấy xác nhận & Thông báo Gia đình); Pha 2 (`HTKH Tier 1 trình` → `Hội sở Tier 2 ký duyệt` → tất toán Túi Thần Tài, khấu trừ `PARTNER_LOAN` tối đa trong di sản, hủy vĩnh viễn `CANCELLED`/`REVOKED`, chi trả ròng & `CLOSED_ESTATE_SETTLED`).
- [x] **B4.3 (`T4.2`)** Viết `src/server/http/middleware/{session-context,rate-limiter,mask-serializer,error-handler}.ts` (**Rate Limit 2 tầng: `40/10m/session_id` + `250/10m/IP`**; Mask-on-Read ghi `PII_UNMASKED_VIEW`) và `routes/{index,health,tickets,copilot,handoff,sandbox}.routes.ts` (`/api/handoff/:token/*` tự tra `session_id` qua `token_hash` + `/expire-now`; `/api/copilot/chat` trả `202 Accepted`; cập nhật `src/server/index.ts` kiểm tra `BEDROCK_PROXY_URL && BEDROCK_PROXY_SECRET`).
- [ ] **B4.4** Có test rollback/TTL/idempotency cơ bản và quality gates xanh, nhưng chưa đủ bằng chứng cho toàn bộ yêu cầu PB4 Transactional Outbox order; chưa xác nhận `git push origin main`.

---

### 🎨 Batch 5A & 5B — Giao diện MoMo 2.0 Light-Mode, Customer Handoff & 4 Playbooks UI (`[FE-DOC]` — Kiro **Sonnet**)
- [ ] **B5.0 (`T1.6`) — CHƯA XONG:** Xóa sạch các ảnh cũ `public/samples/kyb-*.png`; tạo 2 ảnh mẫu PB4 còn thiếu (`public/samples/death-certificate-sample.png`, `public/samples/notarized-estate-sample.png`) có watermark `"DỮ LIỆU GIẢ LẬP DEMO"`.
- [ ] **Batch 5A — CẦN NÂNG CẤP V1.3 & MOMO 2.0 UI (Hiện mới là khung v1.2 cũ):**
  - Áp dụng **MoMo 2.0 Light-Mode Design System** (`.kiro/steering/ui-design-system.md`: `#A50064`, `#FFFFFF`, `#F4F5F7`, `1px solid #EBECEF`, `Be Vietnam Pro` + `JetBrains Mono`, sửa `index.html` bỏ dark mode).
  - `ScenarioSimulatorBar.tsx`: Bổ sung nút #8 **`estate-phase2-notarized-settle`** (hiện mới có 7 nút!).
  - `FinqlConsoleTab.tsx`: Đảm bảo có đủ 2 nút test nhanh **`Test chặn DELETE`** và **`Test NĐ 13 (ACC-VIP-999)`**; `GuidedTourBanner.tsx` cập nhật đủ 5 bước v1.3.
  - `WorkspaceShell.tsx` (Role Switcher 2 cấp `CSKH_TIER1` ↔ `RISK_OPS_TIER2` + Persona name) & `CustomerHandoffModal.tsx` chuẩn kích cỡ MoMo 2.0 (`440px` modal / bottom sheet mobile).
- [ ] **Batch 5B — CHƯA XONG (`EstateSettlementView.tsx` hiện chỉ là placeholder 5 dòng!):**
  - Code hoàn chỉnh **`EstateSettlementView.tsx`**: 2 nút ảnh mẫu 1-click Giấy chứng tử & Văn bản công chứng + Lightbox + công tắc test `< 15 ngày` Điều 59, banner `POST_MORTEM_DRAINING_ALERT`, bảng **4 Nhóm Nghĩa vụ MoMo**, **Thẻ HTKH Advisory & Family Brief 3 khối** (nút Copy 1 chạm chỉ chuyển `"Đã phát hành"` sau Saga Step 4), luồng duyệt dọc `HTKH Tier 1 trình → Hội sở Tier 2 ký duyệt`.
  - Đồng bộ giao diện **MoMo 2.0 Light-Mode** cho `CaseDetailPane`, `ApprovalBar`, `SagaProgressCard`, `ConsolidationView`, `ReconcileFakeBillView`, `MoneyTrailGraphView` (SVG) → `npm run typecheck && npm run lint && npm run build` xanh.
---

### 🛡️ Batch 6 — Tích hợp Live, Kiểm thử 8 Ca Biên & Đóng gói Hồ sơ Thi (`01/12 – 03/12`)
> **Trạng thái audit:** chưa có bằng chứng trong repository cho kiểm thử Live URL, 4K screenshots, HDSD/10-slide PDF, source ZIP, video MP4, UptimeRobot, ngân sách AWS hoặc `FREEZE_DEPLOY`; các mục B6 vẫn giữ `[ ]`.
- [ ] **B6.1 (`T6.1`, `T6.2` — Chiều & Tối `01/12` — `[ALL]`):** Chạy kiểm thử toàn diện trực tiếp trên **`https://cleardesk-finql.duckdns.org`**:
  1. Gõ `DELETE` → `ERR_FINQL_MUTATION_FORBIDDEN`; gõ tra `ACC-VIP-999` → Tiền kiểm NĐ 13/2023 chặn `ERR_FINQL_OUT_OF_TICKET_SCOPE` + `SOC_INSIDER_THREAT_ALERT`.
  2. Role Switcher `CSKH_TIER1` ↔ `RISK_OPS_TIER2` → Mask-on-Read đổi tức thì + `PII_UNMASKED_VIEW` + kiểm tra **Zero-PII-to-LLM** trên Brief/Chat.
  3. Mở **2 tab ẩn danh song song** → Tab 1 bấm `Reset Sandbox` không ảnh hưởng Tab 2; mở link Handoff ở tab mới không cần header `X-Demo-Session`.
  4. Kiểm tra Rate Limit 2 tầng (`40/10m/session`, `250/10m/IP`) & `/robots.txt`.
  5. Double-click nút Duyệt bị chặn bởi `idempotency_key`; test `saga-rollback-fault` & `Expire Now` hoàn nguyên số dư 100%.
  6. Test `duplicate-ato-scam` & `estate-phase1-postmortem-fraud` tự liên thông tạo `run_id` con sang PB3.
  7. Stress test Fallback (tạm đổi sai `BEDROCK_PROXY_SECRET` → `aiMode: "fallback"` mượt) & restart container kiểm tra `SIGTERM` chốt SQLite WAL sạch.
  8. Test 4 ảnh mẫu 1-click & upload ảnh thật ở PB2 (`NOT_FOUND_IN_LEDGER`) và PB4 (`< 15 ngày` bị chặn vs `>= 15 ngày` tất toán); bật **UptimeRobot** ping 5 phút/lần + kiểm tra ngân sách AWS trong `$20` + đổi `PROXY_SECRET` mới trên Lambda & `.env.prod`.
  - **🔒 FEATURE FREEZE TỐI `01/12/2026`!**
- [ ] **B6.2 (`T7.1`, `T7.2` — `02/12` — `[FE-DOC]`):** Chụp screenshot 4K từ Live URL hoàn thiện **10 Slide PDF (BẢN CHUẨN CHUNG KẾT — KHÓA CỨNG)** và **File HDSD 1 trang A4 PDF** (khớp 1-1 với Guided Tour).
  - *Cấu trúc 10 Slide chuẩn "Trợ lý AI + Security":* (1) Thông điệp *"Human Centered. AI Powered"*; (2) 5 Nỗi đau Fintech & Pháp lý VN; (3) ClearDesk FinQL (1 Lõi AI — 4 Playbooks); (4) Kiến trúc Zero-Invasion Overlay + `IFintechCoreAdapter`; (5) `FinQL` Spec Compiler + Worker + **Tiền kiểm NĐ 13/2023 (`ACC-VIP-999`)**; (6) Safe Saga 2 Pha (Soft-Consolidation + Customer Handoff + Transactional Outbox); (7) Screenshot PB1→PB3 ATO & PB2 Hybrid Fake Bill; (8) **Cú WOW PB4 Digital Estate (BLDS 2015, Luật Công chứng 2024, 4 nhóm nghĩa vụ MoMo, HTKH Brief)**; (9) Bảo mật 4 lớp (**Zero-PII-to-LLM**, Mask-on-Read, Hash-Chain, Zero Static AWS Keys Lambda Proxy); (10) Tác động AHT & Lộ trình tích hợp MoMo Production (Kubernetes/Kafka/Temporal).
- [ ] **B6.3 (`T7.4` — `02/12` — `[BE]`):** Review sạch codebase, hoàn thiện **`README.md`** (khai báo đầy đủ: cách chạy, kiến trúc, dữ liệu 100% synthetic, thư viện OSS, **`Kiro IDE (AWS)`**, **`AWS Lightsail / Amazon Bedrock` — tài trợ bởi AWS & G-AsiaPacific Vietnam**, tài sản có sẵn), chạy workflow `build-submission-zip.yml` xuất `ClearDesk-FinQL-Source.zip` và **test giải nén + chạy `npm install && npm run build && npm start` thành công trên thư mục trắng**.
- [ ] **B6.4 (`T7.3` — Tối `02/12` → Sáng `03/12` — `[FE-DOC]` + `[BE]`):** Quay **Video Demo chạy thật ≤ 2 phút 45 giây (MP4)**: Mở bài (0:20) → PB1 + Customer Handoff (0:45) → PB1→PB3 ATO + Chặn `DELETE` + Tiền kiểm NĐ 13/2023 `ACC-VIP-999` (0:40) → PB2 Hybrid Fake Bill + PB4 Digital Estate (Luật VN + Rút trộm sau ngày mất + 4 nhóm nghĩa vụ + HTKH Brief) (0:45) → Chốt tác động (0:15).
- [ ] **B6.5 (`T7.5`, `T7.6` — TRƯỚC `20:00, 03/12/2026` — `[ALL]`):** Nộp đủ 4 hồ sơ (HDSD A4 PDF, Source `.zip`, 10 Slide PDF, Video MP4) → Vào GitHub Settings → Variables bật **`FREEZE_DEPLOY = true`** → **ĐÓNG BĂNG TUYỆT ĐỐI đến hết Chung kết `11/12/2026`!**

---

## 3. Lịch trình Nước rút 3,5 Ngày cho 2 Thành viên (`30/11` → `03/12/2026`)

| Thời điểm | `[BE]` (Backend · `FinQL` · AI · Saga · QA) | `[FE-DOC]` (Frontend · Samples · Slide · Video) | Mốc Kiểm chứng (Gate) |
| :--- | :--- | :--- | :--- |
| **Thứ 2 (`30/11`) Sáng** | Chạy **Batch 1 (Opus)**: `src/shared/*` + `schema.sql` + `repositories` + `SandboxAdapter` (8 kịch bản + `ACC-VIP-999`) + test → `push main` | Cài `lucide-react` + tạo **4 ảnh mẫu `public/samples/*` (`B5.0`)** + dựng khung 10 Slide từ 5 sơ đồ Mermaid | Hợp đồng chung khóa xong trước `12:00`; 2 người tách luồng 0% conflict |
| **Thứ 2 (`30/11`) Chiều** | **Batch 2 (Opus)**: `FinQL` Engine + Tiền kiểm NĐ 13/2023 + `pii-masker` + tests → **New Chat** → **Batch 3 (Sonnet)**: `IAiProvider` Bedrock Proxy/Fallback + Vision + Policy Engine | `git pull` → Chạy **Batch 5A (Sonnet)**: API/SSE hook, `WorkspaceShell` + Role Switcher, Guided Tour, Cột trái (8 kịch bản), Cột phải (3 tab), `CustomerHandoffModal` | `FinQL` chặn `DELETE` & `ACC-VIP-999` xanh test; khung UI 3 cột dựng xong |
| **Thứ 2 (`30/11`) Tối** | **Batch 4 (Opus)**: `sse-hub`, `worker.ts` (TTL Reaper/Janitor), `saga-orchestrator.ts` (PB1–PB4 + Outbox), REST/SSE Routes + Rate Limit 2 tầng + tests → `push main` | Chạy **Batch 5B (Sonnet)**: Cột giữa 4 Playbooks (`Consolidation`, `ReconcileFakeBill`, `MoneyTrailGraph` SVG, `EstateSettlementView` + HTKH Brief) | Toàn bộ Backend API + Worker + Saga xanh CI/CD trên Live URL |
| **Thứ 3 (`01/12`) Sáng** | Hỗ trợ nối API/SSE với Frontend, fix bug edge-case phát sinh khi ghép luồng | Nối UI ↔ API/SSE thật cho cả 4 Playbooks & 4 ảnh mẫu 1-click, polish giao diện Fintech sắc nét → `push main` | Chạy thông End-to-End cả 8 kịch bản trên `https://cleardesk-finql.duckdns.org` |
| **Thứ 3 (`01/12`) Chiều–Tối** | Chạy kiểm thử toàn bộ **8 ca biên (`B6.1`)** trên Live URL, bật **UptimeRobot**, xoay `PROXY_SECRET` mới trên Lambda & `.env.prod` | Cùng kiểm thử 2 tab ẩn danh, kiểm tra UX 2-minute Guided Tour, fix lỗi hiển thị cuối cùng | **🔒 FEATURE FREEZE TỐI `01/12`** — Live URL ổn định 100%, 0 lỗi console |
| **Thứ 4 (`02/12`) Cả ngày** | Dọn code sạch, viết **`README.md`** chuẩn Điều 12 Thể lệ, chạy `build-submission-zip.yml` & test giải nén `.zip` trên thư mục trắng (`B6.3`) | Chụp screenshot thật hoàn thiện **10 Slide PDF (bản Chung kết)** + **HDSD A4 PDF** (`B6.2`) + quay nháp Video Demo (`B6.4`) | Xong toàn bộ Slide PDF, HDSD A4 & Source `.zip` sạch |
| **Thứ 5 (`03/12`) Sáng–Chiều** | Smoke test cuối trên Live URL + kiểm tra tổng chi phí AWS trong `$20` + sẵn sàng bật `FREEZE_DEPLOY = true` | Chốt dựng **Video Demo MP4 ≤ 2p45s** sắc nét, rà lỗi chính tả Slide/HDSD → **Nộp đủ 4 hồ sơ trước `20:00`** (`B6.5`) | **✅ NỘP BÀI & BẬT `FREEZE_DEPLOY = true` ĐẾN `11/12/2026`** |