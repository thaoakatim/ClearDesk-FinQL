# AGENTS.md — ClearDesk FinQL Engineering Harness

> **Read this file first before modifying any code.**
> This document defines the architectural invariants, directory boundaries, and deterministic verification loops for **ClearDesk FinQL** (MoMo Tech Contest 2026). Violating any Hard Invariant is a build-blocking defect.

---

## 1. Project Identity & Stack

- **Product:** ClearDesk FinQL — Multi-Agent Fintech Ops Workspace, Read-Only `FinQL` Engine, and 2-Phase Safe Saga Orchestrator (4 Playbooks: Account Consolidation + Customer Handoff, 3-Way Reconcile + Hybrid Fake Bill, Emergency Anti-Scam Money-Trail Freeze, Legal-Compliant 2-Phase Digital Estate Settlement (Thừa kế Tài sản Ví điện tử: BLDS 2015, Luật Công chứng 2024, TT 40/2024/TT-NHNN)).
- **Architecture:** Unified Single-Package Modular Monolith (`src/shared` · `src/server` · `src/client`), running in a single persistent Docker container on **AWS Lightsail (Ubuntu, `ap-southeast-1`, Port `3000`)** behind Caddy Auto-TLS (`deploy/`).
- **Stack:**
  - **Frontend:** React 19 + TypeScript + Tailwind CSS v4 (`@tailwindcss/vite`) + Vite SPA (`dist/client`).
  - **Backend:** Node.js >= 22 (Docker: `node:22-slim`, `tsx` runtime) + Express + TypeScript + Zod.
  - **Database:** SQLite WAL via `better-sqlite3` (`PRAGMA journal_mode=WAL; busy_timeout=5000; foreign_keys=ON;`).
  - **AI Layer:** `IAiProvider` abstraction — Primary: Amazon Bedrock Nova Lite via AWS Lambda Proxy (`hackathon-bedrock-lambda`, zero static AWS keys), Alt: Google Gemini (`@google/genai`), Mandatory: Deterministic Rule-Based Fallback (`aiMode: "fallback"`).
  - **Tests:** Vitest (`tests/`).

---

## 2. Repository Map & Strict Import Boundaries

```text
src/shared/          # Shared contract ONLY (types/, finql/spec+compiler, mocks/ui-fixtures)
src/server/          # Node/Express backend (index.ts, app.ts, config/, db/, adapter/, finql/, engine/, ai/, http/)
src/client/          # React 19 SPA (main.tsx, App.tsx, lib/, context/, components/)
tests/               # Vitest security, FinQL, isolation, and Saga unit/integration tests
deploy/              # AWS Lightsail docker-compose.yml & Caddyfile
public/samples/      # 1-click synthetic sample images (Fake Bill, NAPAS Timeout, Death Certificate, Notarized Estate) + public/robots.txt
docs/                # Full BA/Arch/Infra/WBS specs (read ONLY targeted sections when needed)
```

### Mandatory Import Rules (Enforced by `tsconfig.client.json`, `tsconfig.server.json` & `eslint.config.js`)

1. `src/client/*` **MAY ONLY** import from `@client/*` and `@shared/*`. **NEVER** import anything from `@server/*` or Node built-ins.
2. `src/server/*` **MAY ONLY** import from `@server/*` and `@shared/*`. **NEVER** import React/DOM or `@client/*`.
3. `src/shared/*` **MUST** stay pure and **NEVER** import from `@server/*` or `@client/*`.
4. **Zero-Invasion Rule:** Business logic (`finql/`, `engine/`, `ai/`, `http/`) **MUST NEVER** query Sandbox tables directly — ALL Core Fintech reads/writes **MUST** go through `createFintechAdapter(db, sessionId): IFintechCoreAdapter`.
5. **Schema Single Source of Truth:** Put all SQL DDL in `src/server/db/schema.sql`. Do not scatter raw `CREATE TABLE` strings across `.ts` files.
6. **Contract Discipline:** Treat `src/shared/types/*` as a frozen contract once Day 1 noon passes. If a breaking change is unavoidable, update `src/shared/mocks/ui-fixtures.ts` and all callers in the same task.

---

## 3. Hard Architectural Invariants (NEVER VIOLATE)

### A. Multi-Judge Session Isolation (`session_id`)

- **7 judges test concurrently on 1 Live URL.** Every Workflow table and every Sandbox table **MUST** be scoped by `session_id` (header `X-Demo-Session`, or query `?session=` for SSE).
- **Handoff Exception:** `/api/handoff/:token/*` routes **MUST** resolve `session_id` directly from `customer_handoffs` via `SHA-256(token)` — do NOT require `X-Demo-Session` header so links work in separate tabs/mobile.
- **SQLite Composite Foreign Keys:** All Sandbox tables use composite PK `(session_id, id)`. Because `PRAGMA foreign_keys = ON` is enabled, **EVERY** Sandbox foreign key **MUST** be composite:
  ```sql
  FOREIGN KEY (session_id, cif_id) REFERENCES master_cifs(session_id, cif_id) ON DELETE CASCADE
  ```
- `POST /api/sandbox/reset` **MUST ONLY** reset rows belonging to the caller's `session_id`.


### B. Security: Read-Only `FinQL`, Preventive NĐ 13/2023 Guard, Mask-on-Read & Zero-PII-to-LLM

- **Read-Only `FinQL`:** Support ONLY the 4 declarative verbs (`FIND IDENTITY_CLUSTER`, `RECONCILE TXN`, `TRACE MONEY_TRAIL`, `AUDIT ESTATE_CLAIM`) with **flat `AND`-only `WHERE` predicates** (no nested parentheses). Lexer & AST Validator **MUST** reject `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `EXEC`, `;` with `ERR_FINQL_MUTATION_FORBIDDEN` (`status = FAILED_VALIDATION`) and cap `DEPTH <= 4 HOPS`.
- **Preventive NĐ 13/2023 Insider Threat Guard:** Every `FinQL` query **MUST** be scoped to the active `ticket_id`'s authorized target; querying outside scope (especially `is_sensitive_flagged = 1` accounts like `ACC-VIP-999`) **MUST** be rejected BEFORE DB return with `ERR_FINQL_OUT_OF_TICKET_SCOPE` (`status = FAILED_VALIDATION`) and immediately log `SOC_INSIDER_THREAT_ALERT` to `audit_logs`.
- **RBAC Actor Consolidation:** Consolidate actors to 2 staff tiers — `CSKH_TIER1` (HTKH / Quầy Tuyến dưới, Masked Need-to-Know) and `RISK_OPS_TIER2` (Hội sở: Risk Ops & Pháp chế, Audited Unmasked View) — plus `CUSTOMER_HANDOFF` (PB1 Phase 2 portal).
- **Mask-on-Read (NEVER Mask-on-Write):** Store raw internal query results in `tasks.result_payload` along with `sensitivity_level`. Apply `applyRbacPiiMask(payload, req.actor.role)` at **API & SSE response serializers** based on the **viewer's current role** (`X-Actor-Role` / SSE `?role=`).
- **Audited Unmasking:** Whenever `RISK_OPS_TIER2` views `PII_SENSITIVE` or `HIGH_RISK_ATO` data unmasked, automatically write `PII_UNMASKED_VIEW` to `audit_logs`.
- **Zero-PII-to-LLM (CRITICAL):** Before sending ANY `result_payload` to `IAiProvider` to generate `tickets.decision_brief_json` or `Copilot Chat` prose, **ALWAYS** run `applyRbacPiiMask(raw, 'CSKH_TIER1')` (`sanitizePayloadForLlm`). Raw CCCD/phone numbers must NEVER enter LLM prompts or free-text prose.

### C. Durable Async Worker, Sequential Saga & Hash-Chain Audit

- **Sequential Saga Chaining:** **NEVER** enqueue multiple Saga steps concurrently into `tasks`. Persist ordered steps in `saga_steps(step_index)` and chain sequentially (`Step k SUCCEEDED -> enqueue Step k+1`). On fatal error or TTL expiration, run compensating rollback strictly in reverse (`k-1 -> 1`).
- **Idempotency Everywhere:** Every write method on `IFintechCoreAdapter`, plus `tasks`, `saga_steps`, and `approvals`, **MUST** enforce `UNIQUE(session_id, idempotency_key)`.
- **Atomic Audit Hash-Chain:** Wrap `appendAuditLog()` inside a single `db.transaction().immediate()` scoped per `session_id` to prevent `prev_hash` forks under parallel tasks (e.g., Playbook 2 Vision + FinQL).
- **Worker Resilience & Liveness:** Wrap the 300ms poll loop, 5s TTL Reaper (`customer_handoffs`), and 5m Session Janitor (>24h idle) in strict `try/catch` blocks. Update `lastWorkerHeartbeatAt` every tick. `GET /api/health` **MUST** return HTTP `503` if `Date.now() - lastWorkerHeartbeatAt >= 5000`.
- **Handoff Demo Usability:** Store `token_hash` (SHA-256) for verification AND `demo_handoff_token` (Sandbox demo only) so the Ops UI `[Mở màn hình Khách hàng]` button can launch `CustomerHandoffModal`. Always expose `POST /api/handoff/:token/expire-now` to demo TTL rollback in 1 click.
- **Playbook 4 Human-in-the-Loop & Outbox Rule:** **NEVER** auto-freeze accounts or auto-suspend auto-debits without 1-Click Human Approval. Release official Balance Confirmation & Family Notification **ONLY** in Saga Step 4 after Steps 1–3 `SUCCEEDED`. Enforce Điều 59 Luật Công chứng 2024 (`>= 15 days`), Điều 615 BLDS 2015 (`deducted <= total_estate_assets`), and reversible `SUSPENDED_ESTATE` (Phase 1) vs irreversible `CANCELLED` / `REVOKED` & `CLOSED_ESTATE_SETTLED` (Phase 2).

### D. AI Provider, Hybrid Forensics & Resilience

- **Provider Abstraction:** Route all AI calls through `src/server/ai/provider.ts` (`IAiProvider`) with a hard `15s` server timeout.
- **Bedrock Proxy Mode (Zero Static AWS Keys):** `bedrock.provider.ts` MUST invoke Amazon Bedrock via `POST process.env.BEDROCK_PROXY_URL` with header `X-Proxy-Secret: process.env.BEDROCK_PROXY_SECRET` (default `modelId: process.env.BEDROCK_MODEL_ID || 'apac.amazon.nova-lite-v1:0'`). Send Converse API JSON `{ modelId, messages, system, inferenceConfig, toolConfig }` — for Vision images, pass `{ image: { format: 'png' | 'jpeg' | 'webp', source: { bytesBase64 } } }` so the Lambda Proxy (`hackathon-bedrock-lambda`) hydrates bytes cleanly. Do **NOT** require `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` on Lightsail.
- **Universal Graceful Fallback:** On `429`, `5xx`, missing key, or timeout `> 15s`, EVERY AI route (Spec Generator, Vision, Copilot Chat) **MUST** fall back cleanly to deterministic logic returning `aiMode: "fallback"` — **NEVER** crash the UI.
- **Hybrid Fake Bill Truth (Playbook 2):** If `adapter.getTransaction3Way(txnId)` returns `null`, map it to canonical status `NOT_FOUND_IN_LEDGER` (HTTP `200` inside task result, NEVER HTTP `404`).
- **Non-Blocking Copilot Chat:** `POST /api/copilot/chat` **MUST** return `202 Accepted` (`< 200ms`) with `{ runId, taskId, status: 'QUEUED' }` and stream step updates over SSE.
- **2-Tier Rate Limiting:** Enforce `40 AI req / 10 min / session_id` AND `250 AI req / 10 min / IP` (protects against corporate NAT Wi-Fi blocking 7 judges sharing 1 IP).

### E. Runtime, Docker & Contest Compliance

- **Docker Base (3-Stage `node:22-slim`):** ALWAYS use `node:22-slim` (NEVER Alpine — avoids `better-sqlite3` C++ build failures): Stage `build-base` (`python3 make g++` for compiling `better-sqlite3`), `builder` (Vite SPA `dist/client`), `prod-deps` (`tsx` in `dependencies`), and clean `runner` (`node:22-slim` + `curl` + `tsconfig*.json`, zero C++ toolchain). Ensure `fs.mkdirSync(path.dirname(dbPath), { recursive: true })` runs before opening SQLite.
- **Graceful `SIGTERM` / `SIGINT`:** On shutdown, stop worker intervals, close HTTP server, run `db.pragma('wal_checkpoint(TRUNCATE)')`, and call `db.close()` via `closeDb()`.
- **Secrets & Freeze:** **NEVER** commit `.env`, `.env.prod`, `*.db*`, `AIza...`, or `AKIA...`. **NEVER** bypass or remove the `FREEZE_DEPLOY` Kill-Switch in `.github/workflows/ci-cd.yml`. All sandbox data MUST be 100% synthetic.

---

## 4. Harness Engineering Loop (Mandatory Agent Workflow)

Follow this exact 4-step loop for every task:

1. **Scope & Read Minimally (Save Tokens):**
   - Check relevant types in `src/shared/types/*` and the target module only. Do NOT read all `docs/*.md` files unless explicitly asked or resolving a spec ambiguity.
2. **Implement Cleanly within Boundaries:**
   - Keep files small and cohesive. Follow TypeScript `strict: true` — **no `any`**, no silent `catch {}`, no hardcoded secrets.
   - Use Vietnamese for user-facing Fintech UI copy/briefs (matching domain terms: _Ví Trả Sau_, _Túi Thần Tài_, _Thừa kế Tài sản Ví_, _Di sản Ròng_) and English for code identifiers, logs, error codes, and SQL.
3. **Run Deterministic Verification Gates (Do NOT guess — execute):**

   ```bash
   # Fast inner loop (run after every focused edit)
   npx vitest run tests/<relevant>.test.ts
   npm run typecheck

   # Full pre-completion gate (MUST pass before reporting done)
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```

   - Whenever touching `src/server/finql/*`, MUST pass `tests/finql-security.test.ts`.
   - Whenever touching `pii-masker.ts`, `mask-serializer.ts`, or `copilot-agent.ts`, MUST pass `tests/pii-and-zero-llm.test.ts`.
   - Whenever touching `schema.sql`, `db/*`, or `sandbox-adapter.ts`, MUST pass `tests/sqlite-isolation-audit.test.ts`.
   - Whenever touching `saga-orchestrator.ts` or `worker.ts`, MUST pass `tests/saga-rollback-ttl.test.ts`.

4. **Report Concisely:**
   - Summarize files changed, invariants verified, exact commands run with pass/fail output, and any remaining follow-up.

---

## 5. Parallel Team Lanes & Scope Guardrail (MoSCoW)

- **`[CORE]` lane:** `src/shared/*`, `src/server/db/*`, `src/server/adapter/interface.ts`, `src/server/adapter/sandbox/sandbox-adapter.ts`, `src/server/finql/*`, `src/server/engine/{worker,saga-orchestrator,sse-hub}.ts`, `tests/*`.
- **`[AI-API]` lane:** `src/server/ai/*`, `src/server/engine/policy-engine.ts`, `src/server/http/*`, `src/server/adapter/sandbox/{seed-data,scenarios}.ts`, `deploy/*`, `Dockerfile`, `.github/workflows/*`.
- **`[UI-DOC]` lane:** `src/client/*`, `public/samples/*`, `docs/*`, `README.md`.
- **MoSCoW Priority:** `FinQL` Core + Preventive NĐ 13/2023 Guard + Playbook 1→3 (Consolidation/Handoff/Rollback/ATO Freeze) + Playbook 2 (Hybrid Fake Bill/3-Way) + Playbook 4 (2-Phase Digital Estate Settlement) are scoped cleanly across the 3 lanes.
