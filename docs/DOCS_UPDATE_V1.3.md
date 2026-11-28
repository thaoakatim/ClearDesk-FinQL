Dưới đây là bản **`DOCS_UPDATE_V1.3.md`** chuẩn hóa toàn bộ các cập nhật mới nhất về **Nghiệp vụ Pháp lý (Playbook 4 Thừa kế + 4 nhóm nghĩa vụ MoMo + Thông báo HTKH–Gia đình), Bảo mật (Nghị định 13/2023 Tiền kiểm chống Nội gián), Kiến trúc (`FinQL` + `estate_obligations`), Hạ tầng Thực tế (AWS Lightsail + Lambda Bedrock Proxy Nova Lite ~378ms + CI/CD đã xanh)** và **`AGENTS.md`**.

---

````markdown
# DOCS_UPDATE_V1.3.md — Consolidated Specification Delta (v1.2 → v1.3)

> **INSTRUCTIONS FOR KIRO AGENT:**
> Apply every update specified below across the 5 canonical project files:
>
> 1. `docs/vision-scope.md` (bump to **v1.3**)
> 2. `docs/architecture.md` (bump to **v1.3**)
> 3. `docs/infrastructure.md` (bump to **v1.3**)
> 4. `docs/task_list.md` (bump to **v1.3**)
> 5. `AGENTS.md` (keep aligned as Single Source of Truth)
>
> Preserve existing Vietnamese formatting, tables, and Mermaid diagrams. At the end, run the **Stale Reference Cleanup Checklist** (Section 6) to ensure zero obsolete KYB / static AWS key references remain.

---

## 1. Updates for `docs/vision-scope.md` (Business & Legal Scope — v1.2 → v1.3)

### 1.1. Strategic Positioning (Contest Track Alignment)

- Reinforce primary contest track framing: **Trợ lý AI (AI Assistant) + Security (An ninh mạng)** under theme _"Imagine the Future Workspace (Human Centered. AI Powered)"_.
- Emphasize AI as the **core value engine** (Amazon Bedrock Nova Lite Multimodal Vision + Vietnamese Grounded Copilot + Spec-to-FinQL), protected by fintech-grade security guardrails (Preventive NĐ 13/2023 Guard, Zero-PII-to-LLM, Mask-on-Read, Human-in-the-Loop Safe Saga).

### 1.2. REPLACE Playbook 4 (`FE-06` & `PP-04`) — From Counter KYB to **Legal-Compliant 2-Phase Digital Estate Settlement (Thừa kế Tài sản Ví điện tử)**

- **Replace Pain Point `PP-04`:**
  - _As-Is:_ Khi chủ ví qua đời đột ngột (tai nạn/bệnh nặng không kịp lập di chúc), tài sản nằm phân tán ở nhiều sản phẩm (_Ví chính, Túi Thần Tài_) đi kèm các nghĩa vụ tài chính và lệnh trích nợ tự động (_Ví Trả Sau, Vay Nhanh, Auto-Debit thẻ tín dụng, thu hộ định kỳ, giao dịch treo_). Hồ sơ giấy tờ phải chuyển tay qua nhiều khâu từ dưới lên trên (_Quầy/HTKH tuyến dưới → Pháp chế/Risk Ops Hội sở → Kế toán/Lõi ví_):
    - **Giai đoạn 1 (theo luật):** Bắt buộc niêm yết công khai tối thiểu **15 ngày** tại UBND cấp xã (**Điều 59 Luật Công chứng 2024**; tổng Giai đoạn 1 tối thiểu 15–20 ngày). Nguy cơ thực tế: nếu không nhanh chóng xác minh số dư/công nợ và tạm khóa/dừng Auto-Debit ngay khi gia đình báo, di sản dễ bị **rút trộm sau ngày mất** hoặc tiếp tục bị trừ tiền tự động trong 15 ngày chờ công chứng.
    - **Giai đoạn 2 (đối chiếu & chi trả):** Thông thường mất **1–3 ngày làm việc**, nhưng kéo dài **5–7 ngày làm việc** khi người mất có nhiều khoản tiền/nghĩa vụ nợ vay đối tác chưa tất toán cần rà soát thủ công.
  - _Important Accuracy Rule:_ **NEVER** cite "30–90 ngày" as a legal waiting time. State explicitly that AI **strictly respects the mandatory 15-day public notice period** under Vietnamese law, while compressing multi-system asset/debt verification & protection from **5–7 working days down to < 60 seconds** (allowing same-day settlement once HQ Legal approves).

- **Replace Feature `FE-06` (Playbook 4 — Bottom-Up Multi-Stage Workflow):**
  - **Legal Framework Embedded as Policy-as-Code:**
    1. **Bộ luật Dân sự 2015 (Điều 650, 651):** Thừa kế theo pháp luật, hàng thừa kế thứ nhất; tài sản chung vợ/chồng chia đôi trước khi chia thừa kế.
    2. **Bộ luật Dân sự 2015 (Điều 615 & 658):** Thực hiện nghĩa vụ tài sản do người chết để lại **tối đa trong phạm vi di sản** (không thu vượt di sản từ người thừa kế).
    3. **Luật Công chứng 2024 (Điều 59):** Bắt buộc niêm yết công khai tối thiểu **15 ngày** tại UBND cấp xã trước khi ký chứng nhận văn bản khai nhận/phân chia di sản.
    4. **Thông tư 48/2018/TT-NHNN, Thông tư 17/2024/TT-NHNN & Thông tư 40/2024/TT-NHNN:** Quy trình xác nhận số dư, phong tỏa bảo vệ và chi trả số dư tài khoản/ví điện tử (Trung gian thanh toán).
    5. **Nghị định 13/2023/NĐ-CP & Điều 288 BLHS:** Nguyên tắc _Need-to-Know_ (HTKH tuyến dưới chỉ thấy PII đã che, không thấy IP/thiết bị/luồng tiền sâu), ghi Audit Log 100%, và **Tiền kiểm chống Nội gián (Preventive Insider Threat Guard)**.
  - **4 Explicit MoMo Estate Obligation Categories (Zero Ambiguity):**
    1. **`PARTNER_LOAN`** _(Ví Trả Sau, Vay Nhanh EVNFinance / VietCredit / MCredit / Shinhan Finance, Trả góp sản phẩm/Apple Store)_: Có điều khoản hợp đồng tín dụng điện tử ủy quyền trích nợ tự động từ Ví / Túi Thần Tài → Pha 1 chốt số liệu & tạm giữ đối chiếu; Pha 2 khấu trừ `min(dư_nợ_có_ủy_quyền, tổng_di_sản)` theo Điều 615 BLDS 2015.
    2. **`AUTO_DEBIT_BANK`** _(Thanh toán tự động thẻ tín dụng / khoản vay ngân hàng TPBank, VIB, VPBank, Sacombank...)_: Pha 1 **Tạm dừng (`SUSPENDED_ESTATE`)** để ngăn tự trừ tiền trong 15 ngày niêm yết; Pha 2 **Hủy vĩnh viễn (`CANCELLED`)**.
    3. **`RECURRING_SUBSCRIPTION`** _(Thu hộ điện, nước, internet, cước trả sau, bảo hiểm định kỳ, Google Play, App Store, iCloud, Netflix)_: Pha 1 **Tạm dừng (`SUSPENDED_ESTATE`)**; Pha 2 **Hủy vĩnh viễn (`CANCELLED`)**.
    4. **`PENDING_DISPUTE_FEE`** _(Phí dịch vụ biểu phí MoMo & Giao dịch đang treo / tranh chấp / hoàn tiền chưa hoàn tất)_: Pha 1 tạm giữ đúng phần tranh chấp (`HELD_FOR_DISPUTE`); Pha 2 đối soát xong mới chốt phần đang tranh chấp (`ERR_PENDING_DISPUTE_HOLD` nếu vẫn mở).
  - **HTKH Advisory & Family Communication Brief (`HTKH Advisory`):**
    - Sau khi AI + `FinQL` điều tra xong (Read-Only), hiển thị **3 khối thông tin cho HTKH**:
      1. _Cảnh báo Tác nghiệp Khẩn nội bộ HTKH_ (nhấn mạnh số lượng Auto-Debit sắp trừ tiền & giao dịch treo).
      2. _Bảng kê Minh bạch Tài sản – 4 Nhóm Nghĩa vụ – Di sản Ròng Dự kiến_.
      3. _Bản nháp Thông báo Chia buồn & Hướng dẫn Gia đình_ (giọng văn nhân văn, chuẩn mực, sinh qua `Zero-PII-to-LLM`, nhắc gia đình thủ tục 15 ngày công chứng và chủ động đóng dịch vụ tại đối tác ngân hàng/Apple/Google nếu cần).
  - **Strict Human-in-the-Loop & Transactional Outbox Rule:**
    - **NEVER** allow AI Agent to auto-freeze accounts or suspend auto-debits without 1-Click Human Approval (prevents fake death certificate swatting causing CIC bad debt / insurance policy lapse, OCR 1-digit error civil liability under TT 17/2024 & TT 40/2024/TT-NHNN, Visual Prompt Injection, and Accountability Gap).
    - **Order of Execution:** 1-Click Human Approval → Agent 2 runs Saga Steps 1–3 automatically (no manual clicking per service!) → **ONLY AFTER** Steps 1–3 `SUCCEEDED` 100% does Step 4 release the official Balance Confirmation & Family Notification (_Transactional Outbox_).
    - **Reversibility Distinction:** Phase 1 uses reversible **`SUSPENDED_ESTATE`** (can rollback safely if document fraud/error detected); Phase 2 (after ≥ 15 days + HQ Legal approval) executes irreversible **`CANCELLED` / `REVOKED`** and **`CLOSED_ESTATE_SETTLED`**.

### 1.3. Update Stakeholders / RBAC Matrix (Section 3.1) & `task_type` (Section 3.4)

- Consolidate workspace roles cleanly into **2 Staff Tiers + 1 Customer Actor**:
  1. **`CSKH_TIER1` (HTKH / Quầy Tuyến dưới):** Tiếp nhận sự cố & hồ sơ giấy tờ (PB1, PB2, PB4 Pha 1 & trình cấp trên), PII **Masked** theo _Need-to-Know_ (NĐ 13/2023), không xem IP/thiết bị/luồng tiền sâu.
  2. **`RISK_OPS_TIER2` (Hội sở — Risk Ops & Pháp chế):** Toàn quyền `FinQL Console`, duyệt phong tỏa PB3, duyệt giải ngân thừa kế PB4 Pha 2 & xử lý leo thang từ Tier 1; **Audited Unmasked View** (Mask-on-Read tự ghi `PII_UNMASKED_VIEW`).
  3. **`CUSTOMER_HANDOFF` (Khách hàng — Cổng bàn giao 1 lần):** Chỉ phục vụ Pha 2 gắn SĐT mới ở PB1.
- Add `COPILOT_SYNTHESIS` to the `task_type` list in Section 3.4.
- Update Sample Assets mentions: `public/samples/` now includes synthetic **Fake Bill**, **NAPAS Timeout Bill**, **Giấy chứng tử giả lập**, and **Văn bản phân chia di sản đã công chứng giả lập** (replacing KYB storefront/business license images).

---

## 2. Updates for `docs/architecture.md` (System, Security, FinQL & Schema — v1.2 → v1.3)

### 2.1. Fix Leftover "Gemini" References & Update `IAiProvider` Bedrock Mode (Section 3.2 & 6.3)

- In Section 3.2, replace remaining mentions of `"Gemini"` / `"Gemini Structured Output"` with **`IAiProvider` (Amazon Bedrock Nova Lite / Gemini)**.
- Update Section 6.3 (`IAiProvider` — Zero Static AWS Keys via Lambda Proxy):
  - Because BTC's AWS Sandbox policy prohibits static IAM Access Keys (`iam:*` blocked on `Hackathon-060`), BTC provided IAM Role **`hackathon-bedrock-lambda`** (and `hackathon-bedrock-ec2` / `hackathon-bedrock-agentcore`) with permissions for **Amazon Nova** and **Titan Embeddings** (`us-east-1`, `ap-southeast-1`).
  - `src/server/ai/providers/bedrock.provider.ts` invokes Amazon Bedrock **without static AWS keys** via HTTPS `POST process.env.BEDROCK_PROXY_URL` with header `X-Proxy-Secret: process.env.BEDROCK_PROXY_SECRET` → AWS Lambda `cleardesk-bedrock-proxy` (Node.js 22.x, `ap-southeast-1`, Execution Role: `hackathon-bedrock-lambda`, Timeout `30s`) calling `ConverseCommand` with `modelId: apac.amazon.nova-lite-v1:0` (verified live latency ~378ms).
  - For Vision images (PB2 & PB4), `bedrock.provider.ts` sends `{ image: { format: 'png' | 'jpeg' | 'webp', source: { bytesBase64 } } }` so the Lambda Proxy hydrates `Buffer` bytes cleanly for `ConverseCommand`.

### 2.2. Update `FinQL` EBNF & `FinQLQuerySpec` (Section 3.1 & 3.2)

- **Replace Statement #4 (`VerifyKybQuery`)** with **`AuditEstateQuery`** (still strictly Read-Only & flat):

  ```ebnf
  FinQLStatement   ::= IdentityQuery
                     | ReconcileQuery
                     | TraceTrailQuery
                     | AuditEstateQuery ;

  (* 4. Playbook 4: Kiểm tra di sản, 4 nhóm nghĩa vụ MoMo & giao dịch sau ngày mất *)
  AuditEstateQuery ::= "AUDIT" "ESTATE_CLAIM" "FOR" StringLiteral
                       "EFFECTIVE_DATE" StringLiteral
                       ["INCLUDE" "(" EstateFieldList ")"] ;

  EstateFieldList  ::= EstateField ( "," EstateField )* ;
  EstateField      ::= "WALLET.balance"
                     | "SAVINGS.balance"
                     | "PARTNER_LOANS.debt"
                     | "AUTO_DEBITS.active"
                     | "RECURRING_BILLS.active"
                     | "PENDING_DISPUTES.hold"
                     | "POST_DATE_TXN.list" ;
  ```
````

- **Update `FinQLQuerySpec` union:** Replace `{ kind: 'VERIFY_MERCHANT_KYB'; ... }` with:
  ```typescript
  | {
      kind: 'AUDIT_ESTATE_CLAIM';
      nationalIdOrCif: string;
      effectiveDate: string; // YYYY-MM-DD (death_date from Death Certificate)
      includeFields: Array<
        | 'WALLET.balance'
        | 'SAVINGS.balance'
        | 'PARTNER_LOANS.debt'
        | 'AUTO_DEBITS.active'
        | 'RECURRING_BILLS.active'
        | 'PENDING_DISPUTES.hold'
        | 'POST_DATE_TXN.list'
      >;
    }
  ```

### 2.3. Add Preventive Insider Threat Guard — Nghị định 13/2023/NĐ-CP (Section 3.3 & Section 7)

- Upgrade `FinQL AST Validator` (`src/server/finql/validator.ts`) from purely Read-Only to **Read-Only + Preventive Purpose Limitation (Nghị định 13/2023/NĐ-CP & Điều 288 BLHS)**:
  - Every `FinQL` query runs inside an active `ticket_id` context with an authorized target scope (`ticket.subject_ref_id` and its linked cluster).
  - If a staff member modifies a `FinQL` query in `FinQL Console` to snoop on an account outside the active ticket's scope — especially an account flagged **`is_sensitive_flagged = 1`** (`VIP` or `UNDER_INVESTIGATION`, e.g., `ACC-VIP-999`):
    1. **PREVENTIVE BLOCK:** Reject BEFORE querying/returning 1 byte of data with error code **`ERR_FINQL_OUT_OF_TICKET_SCOPE`** (`status = FAILED_VALIDATION`).
    2. **IMMEDIATE SOC ALERT:** Write a red-alert entry **`SOC_INSIDER_THREAT_ALERT`** into `audit_logs` (with `actor_id`, `actor_role`, `ticket_id`, `attempted_target`, `compiled_finql`, `entry_hash`).
  - Document the architectural advantage over legacy banking systems: Legacy banks are **Detective** (SOC alerted _after_ employee already viewed/screenshotted PII); ClearDesk FinQL is **Preventive** (blocks _before_ exposure + SOC alert).

### 2.4. Database Schema & ERD Updates (Section 4.1, 4.2, 4.4)

- **Workflow Plane (`customer_handoffs`):** Ensure Mermaid ERD in Section 4.4.A includes `string demo_handoff_token "Sandbox Demo Only"` (matching SQL DDL).
- **Sandbox Plane (`wallet_accounts`):**
  - Add statuses: `FROZEN_ESTATE_HOLD`, `CLOSED_ESTATE_SETTLED`.
  - Add columns: `is_sensitive_flagged INTEGER NOT NULL DEFAULT 0`, `sensitive_flag_reason TEXT` (`'VIP' | 'UNDER_INVESTIGATION' | NULL`).
- **Sandbox Plane — Replace `merchants_kyb` with `estate_obligations` (+ minimal `merchants` lookup for PB2):**

  ```sql
  CREATE TABLE merchants (
    session_id    TEXT NOT NULL,
    merchant_id   TEXT NOT NULL,
    business_name TEXT NOT NULL,
    PRIMARY KEY (session_id, merchant_id)
  );

  CREATE TABLE estate_obligations (
    session_id              TEXT NOT NULL,
    obligation_id           TEXT NOT NULL,
    account_id              TEXT NOT NULL,
    category                TEXT NOT NULL, -- PARTNER_LOAN | AUTO_DEBIT_BANK | RECURRING_SUBSCRIPTION | PENDING_DISPUTE_FEE
    provider_name           TEXT NOT NULL, -- e.g., "Ví Trả Sau", "Vay Nhanh - VietCredit", "Auto-Debit Thẻ TPBank", "iCloud / Điện lực EVN", "Tra soát #TXN-882"
    amount_vnd              INTEGER NOT NULL DEFAULT 0,
    has_debit_authorization INTEGER NOT NULL DEFAULT 0, -- 1 for authorized PARTNER_LOAN
    status                  TEXT NOT NULL, -- ACTIVE | SUSPENDED_ESTATE | HELD_FOR_DISPUTE | DEDUCTED | CANCELLED
    note                    TEXT,
    PRIMARY KEY (session_id, obligation_id),
    FOREIGN KEY (session_id, account_id) REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE
  );
  ```

- **Update `IFintechCoreAdapter` (Section 6.2):**
  - Replace `getMerchantKybRecord()` & `provisionMerchantAndDevices()` with:
    - **Read-Only:** `auditEstateClaim(nationalIdOrCif: string, effectiveDate: string): Promise<EstateAuditResult>` (returns balances, savings, 4-category `estate_obligations`, and `postDateTransactions[]`).
    - **Governed Write (with `idempotencyKey`):**
      - `freezeEstateHoldAndSuspendAutoDebits(accountId: string, idempotencyKey: string): Promise<{ suspendedCount: number; heldObligationsCount: number }>` _(Phase 1 — reversible!)_
      - `revertEstateHoldAndRestoreAutoDebits(accountId: string, idempotencyKey: string): Promise<void>` _(Phase 1 compensate)_
      - `settleEstateAndSoftClose(payload: EstateSettlementPayload, idempotencyKey: string): Promise<{ netPayoutVnd: number; deductedDebtVnd: number; cancelledLinksCount: number }>` _(Phase 2 — liquidates Savings, deducts capped `PARTNER_LOAN` per Điều 615 BLDS 2015, cancels Auto-Debits/Tokens, pays net estate, soft-closes `CLOSED_ESTATE_SETTLED`)_

### 2.5. Update Playbook 4 End-to-End Flow (Section 5.4) & Policy-as-Code Rules

- Replace Section 5.4 with the **2-Phase Digital Estate Workflow (Bottom-Up: HTKH Tier 1 → HQ Risk/Legal Tier 2 → Safe Saga)**:
  - **Phase 1 (Death Certificate Intake):** Upload/1-Click Sample Death Certificate → Nova Vision OCR (`death_date`, CCCD) + `AUDIT ESTATE_CLAIM` → Detect `POST_MORTEM_DRAINING_ALERT` (if `postDateTransactions.length > 0` → auto-escalate child run to PB3!) + Display **HTKH Advisory & Family Brief** → 1-Click Human Approval → Saga Phase 1 (`FROZEN_ESTATE_HOLD` → `SUSPENDED_ESTATE` for Groups 2 & 3 → Hold flags for Groups 1 & 4 → Step 4: Officially release Balance Confirmation & Family Notification).
  - **Phase 2 (Post-15-Day Notarized Settlement):** Upload/1-Click Sample Notarized Estate Agreement → Nova Vision OCR (`notice_start_date`, `notarized_date`, heirs & share percentages) → Policy-as-Code validates:
    - `ERR_LEGAL_NOTICE_UNDER_15D` (Điều 59 Luật Công chứng 2024: `notarized_date - notice_start_date >= 15 days`)
    - `ERR_LEGAL_SHARE_MISMATCH` (Điều 650–651 BLDS 2015: total beneficiary share === 100%)
    - `ERR_PENDING_DISPUTE_HOLD` (Group 4 pending dispute warning/hold)
    - `CAP_DEBT_TO_ESTATE` (Điều 615 & 658 BLDS 2015: `deducted = min(authorized_partner_loans, total_estate_assets)`)
  - HTKH Tier 1 clicks **`[Xác nhận đủ chứng từ & Trình Hội sở]`** → Switch Role to `RISK_OPS_TIER2` (Hội sở) → Reviews unmasked PII (`PII_UNMASKED_VIEW`) & signs **`[Ký duyệt Giải ngân]`** → Saga Phase 2 runs Steps 1–4 & releases Final Settlement Notice.

### 2.6. Update Codebase Structure (Section 8)

- Align with finalized **Unified Single-Package Modular Monolith**:
  - Entry: `src/server/index.ts` & `src/server/app.ts` (replacing root `server.ts`).
  - Split TSConfig: `tsconfig.json`, `tsconfig.client.json`, `tsconfig.server.json`.
  - Pure SQL schema: `src/server/db/schema.sql` + `src/server/db/repositories/{session,workflow,audit}.repo.ts`.
  - Split routes: `src/server/http/routes/{index,health,tickets,copilot,handoff,sandbox}.routes.ts`.
  - Split AI providers: `src/server/ai/provider.ts` + `src/server/ai/providers/{bedrock,gemini,fallback}.provider.ts`.
  - Frontend PB4 view: `src/client/components/case/playbooks/EstateSettlementView.tsx` (replacing `CounterKybView.tsx`) including the **HTKH Advisory & Family Notification Card**.
  - Root `AGENTS.md` + `.kiro/steering/agents-harness.md` (`#[[file:../../AGENTS.md]]`), `deploy/{docker-compose.yml,Caddyfile}`, `docs/*`, `tests/*`.

---

## 3. Updates for `docs/infrastructure.md` (Live AWS Setup — v1.2 → v1.3)

### 3.1. Record Verified Production Infrastructure (LIVE as of 27/11/2026)

- **Live URL:** **`https://cleardesk-finql.duckdns.org`** (DuckDNS A-record → AWS Lightsail Static IP, Caddy Auto Let's Encrypt TLS 1.3 verified live!).
- **Compute:** **AWS Lightsail Ubuntu 24.04 (`ap-southeast-1`)** with `1GB Swapfile`, Docker Engine + Compose, ports `22`, `80`, `443` (`0.0.0.0/0` for `80`/`443`; port `3000` kept strictly private).
- **Container Registry & CI/CD:** GitHub Container Registry **`ghcr.io/thaoakatim/cleardesk-finql:latest`** + `.github/workflows/ci-cd.yml` (verified GREEN with SSH Ed25519 deploy key, Auto-Rollback `:rollback` tag, `/api/health` Smoke Test, and `FREEZE_DEPLOY` variable).
- **3-Stage `Dockerfile` (`node:22-slim`):** Stage `build-base` installs `python3 make g++` for compiling `better-sqlite3`, Stage `builder` builds Vite SPA (`dist/client`) and `mkdir -p public`, Stage `prod-deps` compiles prod `node_modules` (`tsx` kept in `dependencies`), Stage `runner` stays lean (`node:22-slim` + `curl` + `tsconfig*.json`, zero C++ toolchain).

### 3.2. Update AI Inference Architecture — AWS Lambda Bedrock Proxy (Zero Static Keys!)

- **Sandbox Policy Constraint:** BTC's AWS Sandbox IAM user (`Hackathon-060`) blocks all `iam:*` actions and prohibits static Access Keys.
- **Verified Production Solution:**
  - Deployed AWS Lambda **`cleardesk-bedrock-proxy`** (`Node.js 22.x`, Region `ap-southeast-1`, Timeout `30s`, Execution Role: **`hackathon-bedrock-lambda`**) with Function URL protected by constant-time `X-Proxy-Secret` header.
  - Invokes **`apac.amazon.nova-lite-v1:0`** via built-in `@aws-sdk/client-bedrock-runtime` (`ConverseCommand`), verified end-to-end from Lightsail at **~378ms latency** (`HTTP 200 OK`).
  - **Zero Static AWS Credentials** exist in `.env.prod`, Docker, or GitHub!
- **Update `.env.example` & VPS `/opt/cleardesk/.env` + `.env.prod`:**
  - Replace `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` with **`BEDROCK_PROXY_URL`**, **`BEDROCK_PROXY_SECRET`**, **`BEDROCK_MODEL_ID=apac.amazon.nova-lite-v1:0`** (plus optional `GEMINI_API_KEY` alt).
  - Document the two separate VPS env files in `/opt/cleardesk/`: `.env` (for Docker Compose interpolation `GITHUB_REPO_LOWER` & `APP_DOMAIN`) and `.env.prod` (`chmod 600`, app runtime env vars).

---

## 4. Updates for `docs/task_list.md` (Progress & WBS Sync — v1.2 → v1.3)

### 4.1. Mark Completed Tasks (DONE on 27/11/2026!)

- Mark `[x]` on:
  - **`T0.3`** (Skeleton `package.json`, `tsconfig*`, `vite.config.ts`, `src/server/{index,app}.ts`, Graceful `SIGTERM` WAL checkpoint)
  - **`T0.5`** (Kiro IAM Identity Center activated, `AGENTS.md` harness ready, Bedrock Nova Lite tested & locked via Lambda Proxy `hackathon-bedrock-lambda`)
  - **`T4.3 [AI-API]`** (Fix Epic 4 role tag from `[CORE]` to `[AI-API]`; `/api/health` Heartbeat + `/robots.txt` + `tests/health.test.ts` DONE!)
  - **`T6.0a` & `T6.0b`** (AWS Lightsail + DuckDNS + Caddy TLS 1.3 + 3-stage `Dockerfile` + GitHub Actions CI/CD + GHCR Auto-Rollback **LIVE & GREEN** at `https://cleardesk-finql.duckdns.org`!)
- Update `src/server/index.ts` mini-fix: make `aiProviderConfigured` check `BEDROCK_PROXY_URL && BEDROCK_PROXY_SECRET` (not `AWS_ACCESS_KEY_ID`).

### 4.2. Update Playbook 4 & Security Tasks

- **Update `T1.3` & `T1.4`:**
  - Replace `MerchantKybService` & `kyb-ghost-merchant` with `estate_obligations` (4 MoMo obligation categories), `ACC-VIP-999` (`is_sensitive_flagged = 1` for NĐ 13/2023 demo), and 2 Estate scenarios:
    - `estate-phase1-postmortem-fraud` (Giấy chứng tử `18/11` + phát hiện rút trộm `15.000.000đ` ngày `20/11` + 4 nhóm nghĩa vụ + HTKH Advisory Card)
    - `estate-phase2-notarized-settle` (Văn bản công chứng đủ 15 ngày niêm yết → HTKH trình Hội sở → cấn trừ `PARTNER_LOAN` theo Điều 615 BLDS 2015 → hủy vĩnh viễn Auto-Debit → chi trả ròng; kèm case test `< 15 ngày` bị chặn theo Điều 59 Luật Công chứng 2024)
- **Update `T1.6`:** Synthetic sample assets in `public/samples/` = Fake Bill, NAPAS Timeout Bill, Giấy chứng tử giả lập, Văn bản phân chia di sản đã công chứng giả lập.
- **Update `T2.3` & `T2.7`:** Add Preventive NĐ 13/2023 Ticket-Bound Scope Guard (`ERR_FINQL_OUT_OF_TICKET_SCOPE` + `SOC_INSIDER_THREAT_ALERT` when querying `ACC-VIP-999` outside ticket scope) + unit tests.
- **Update `T3.1`, `T3.3`, `T3.4`, `T4.1`, `T5.3`:**
  - `T3.1`: `bedrock.provider.ts` uses `fetch(BEDROCK_PROXY_URL)` + `X-Proxy-Secret` + `bytesBase64` Vision support.
  - `T3.3`: Vision OCR for PB2 (Fake Bill) + PB4 (Death Certificate & Notarized Estate Agreement).
  - `T3.4`: Policy Engine enforces Điều 59 Luật Công chứng 2024 (`>= 15 days`), Điều 615/650/651 BLDS 2015 (`min(debt, estate)`, share `=== 100%`), and Group 4 pending dispute hold.
  - `T4.1`: PB4 2-Phase Estate Saga (Phase 1 reversible `FROZEN_ESTATE_HOLD` + `SUSPENDED_ESTATE` → Step 4 releases Balance Confirmation & Family Brief; Phase 2 permanent `CANCELLED`/`REVOKED` + capped debt deduction + net payout + `CLOSED_ESTATE_SETTLED`).
  - `T5.3`: Replace KYB UI with `EstateSettlementView.tsx` featuring the **HTKH Advisory & Family Brief Card** (3 sections + Copy 1-click) and 2-tier Bottom-Up Escalation (`HTKH Tier 1 trình → Hội sở Tier 2 ký duyệt`).
- **Update `T5.6` (Guided Tour) & `T7.1`–`T7.3` (HDSD, 10 Slides, 3-Min Video):** Highlight PB4 Digital Estate (Legal VN Compliance + Post-Mortem Fraud + 4 MoMo Obligation Categories + HTKH Brief) and NĐ 13/2023 Preventive Guard (`ACC-VIP-999` blocked).

---

## 5. Updates for `AGENTS.md` (Harness Single Source of Truth)

Apply these exact patches to `AGENTS.md`:

1. **Section 1 (Product):** Replace `"Counter KYB"` with `"Legal-Compliant 2-Phase Digital Estate Settlement (Thừa kế Tài sản Ví điện tử: BLDS 2015, Luật Công chứng 2024, TT 40/2024/TT-NHNN)"`. Update AI layer note to `"Amazon Bedrock Nova Lite via AWS Lambda Proxy (hackathon-bedrock-lambda, zero static AWS keys)"`.
2. **Section 3.B (Security):**
   - Replace `VERIFY MERCHANT_KYB` with `AUDIT ESTATE_CLAIM`.
   - Add **Preventive NĐ 13/2023 Insider Threat Guard:** `FinQL` queries MUST be scoped to the active `ticket_id`'s authorized target; querying outside scope (especially `is_sensitive_flagged = 1` accounts like `ACC-VIP-999`) MUST be rejected BEFORE DB return with `ERR_FINQL_OUT_OF_TICKET_SCOPE` (`FAILED_VALIDATION`) and log `SOC_INSIDER_THREAT_ALERT` to `audit_logs`.
   - Consolidate staff roles to `CSKH_TIER1` (HTKH / Quầy Tuyến dưới) and `RISK_OPS_TIER2` (Hội sở: Risk Ops & Pháp chế) + `CUSTOMER_HANDOFF`.
3. **Section 3.C (Saga & Transactional Outbox):**
   - Add **Playbook 4 Human-in-the-Loop & Outbox Rule:** NEVER auto-freeze or auto-suspend auto-debits without 1-Click Human Approval. Release official Balance Confirmation & Family Notification ONLY in Saga Step 4 after Steps 1–3 `SUCCEEDED`. Enforce Điều 59 Luật Công chứng 2024 (`>= 15 days`), Điều 615 BLDS 2015 (`deducted <= total_estate_assets`), and reversible `SUSPENDED_ESTATE` (Phase 1) vs irreversible `CANCELLED` (Phase 2).
4. **Section 3.D (Bedrock Proxy Mode):**
   - `bedrock.provider.ts` MUST call `POST process.env.BEDROCK_PROXY_URL` with header `X-Proxy-Secret: process.env.BEDROCK_PROXY_SECRET` (`modelId: process.env.BEDROCK_MODEL_ID || 'apac.amazon.nova-lite-v1:0'`). Pass Vision images as `{ image: { format, source: { bytesBase64 } } }`. Do NOT require `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` on Lightsail.
5. **Section 3.E (Docker):** Update note to match 3-stage `node:22-slim` Dockerfile (`build-base` with `python3 make g++` for `better-sqlite3`, clean `runner` with `curl` + `tsconfig*.json`).

---

## 6. Stale Reference Cleanup Checklist (Verify After Updating All 5 Files)

Search across `docs/*.md` and `AGENTS.md` to confirm **0 remaining stale occurrences** of:

- [ ] `VERIFY MERCHANT_KYB` / `VERIFY_MERCHANT_KYB` / `MerchantKybService` / `merchants_kyb` / `kyb-ghost-merchant` / `Soundbox` / `CounterKybView` / `COUNTER_KYB`
- [ ] `30–90 ngày` (must use accurate Vietnamese statutory timelines: ≥ 15 days public notice per Điều 59 Luật Công chứng 2024; 1–3 or 5–7 working days financial settlement compressed to < 60s)
- [ ] `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` required on Lightsail (replaced by `BEDROCK_PROXY_URL` + `BEDROCK_PROXY_SECRET` via `hackathon-bedrock-lambda` IAM Role)
- [ ] Root `server.ts` (replaced by `src/server/index.ts` & `src/server/app.ts`)
- [ ] Leftover `"Gemini Structured Output"` in `architecture.md` Section 3.2 (must be `IAiProvider`)

```

---
```
