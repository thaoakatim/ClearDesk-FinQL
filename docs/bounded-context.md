# Bounded Contexts — ClearDesk FinQL

Domain map of the codebase as of commit `ad45012`. It complements `docs/architecture.md` (§2, §4.4) and `AGENTS.md` (§2, §3). Where they disagree with the code, the code and `src/server/db/schema.sql` win.

ClearDesk FinQL is a single-package modular monolith. The bounded contexts below are logical boundaries inside one Node process and one SQLite file. They are enforced by import rules (`tsconfig.*.json`, `eslint.config.js`) and by the `IFintechCoreAdapter` interface, not by separate deployables.

## 1. Context overview

| # | Context | Type | Responsibility | Code location |
|---|---------|------|----------------|---------------|
| 1 | Access & Session | Supporting | Resolve `session_id` and actor role, rate-limit, mask PII on read | `http/middleware/*`, `db/repositories/session.repo.ts`, `shared/permissions.ts`, `shared/personas.ts`, `shared/types/rbac.ts` |
| 2 | Case & Workflow | **Core** | Tickets, runs, the async task queue, the state machines, run events | `engine/run-*.ts`, `engine/worker.ts`, `engine/escalation-service.ts`, `engine/actor-switch.ts`, `db/repositories/workflow.repo.ts` |
| 3 | Safe Saga & Approval | **Core** | Human approval, sequential saga, compensation, outbox, PB4 Phase 2 | `engine/approval-service.ts`, `engine/saga-orchestrator.ts`, `engine/estate-*.ts`, `db/repositories/outbox.repo.ts` |
| 4 | Policy & Decision Support | **Core** | Policy-as-Code evaluation, decision brief | `engine/policy-engine.ts`, `engine/decision-brief.ts` |
| 5 | FinQL Investigation | **Core** | Read-only query language, AST validation, insider-threat scope guard | `finql/*`, `shared/finql/*` |
| 6 | Audit | Supporting | Per-session hash-chained audit log | `db/repositories/audit.repo.ts` |
| 7 | Document Forensics (Vision/OCR) | Supporting | Bill, death certificate and notarized agreement analysis with human confirmation | `engine/vision-*.ts`, `ai/vision-analyzer.ts`, `ai/sample-registry.ts`, `http/routes/vision.routes.ts` |
| 8 | AI Assistance | Supporting | Provider abstraction, spec-to-FinQL, copilot chat, deterministic fallback | `ai/*` |
| 9 | Customer Handoff | Supporting | Token-addressed portal for PB1 phone binding (OTP, biometric, TTL) | `http/routes/handoff.routes.ts`, `client/components/handoff/*`, table `customer_handoffs` |
| 10 | Fintech Core Sandbox | External (simulated) | Wallet, ledger, identity, fraud graph, estate obligations | `adapter/*`, tables of Context B in `schema.sql` |
| 11 | Ops Workspace UI | Presentation | 3-pane workspace, persona switcher, SSE-driven views | `src/client/*` |
| K | Shared Kernel | Kernel | Types, FinQL spec and compiler, permissions, personas, UI fixtures | `src/shared/*` |

"Core" means the logic that makes this product different: a read-only FinQL engine in front of a two-phase saga with human approval. "Supporting" contexts exist to serve those.

## 2. Context map

```mermaid
flowchart LR
    subgraph UI["11 Ops Workspace UI"]
        WS["Workspace SPA"]
        HP["Customer Handoff Portal"]
    end

    subgraph ACC["1 Access and Session"]
        SES["Session context"]
        RL["Rate limiter"]
        MSK["Mask-on-Read serializer"]
    end

    subgraph CORE["Core domain"]
        CASE["2 Case and Workflow"]
        SAGA["3 Safe Saga and Approval"]
        POL["4 Policy and Decision Support"]
        FQL["5 FinQL Investigation"]
    end

    subgraph SUP["Supporting"]
        AUD["6 Audit"]
        VIS["7 Document Forensics"]
        AI["8 AI Assistance"]
        HOF["9 Customer Handoff"]
    end

    subgraph EXT["10 Fintech Core Sandbox"]
        ACL["IFintechCoreAdapter"]
        SBX["Sandbox tables"]
    end

    KERNEL[("K Shared Kernel")]

    WS -->|"REST + SSE"| ACC
    HP -->|"REST by token"| HOF
    ACC --> CASE
    ACC --> VIS
    CASE --> FQL
    CASE --> SAGA
    CASE --> POL
    POL --> SAGA
    VIS -->|"confirmed OCR facts"| POL
    FQL -->|"scope violation"| AUD
    SAGA --> AUD
    CASE --> AUD
    VIS --> AI
    POL --> AI
    CASE --> AI
    AI -->|"masked payloads only"| AI
    HOF --> SAGA
    FQL -->|"read"| ACL
    SAGA -->|"idempotent write"| ACL
    HOF -->|"phone check, bind"| ACL
    ACL --> SBX
    KERNEL -.-> UI
    KERNEL -.-> CORE
    KERNEL -.-> SUP
```

Notes on the map:

- Every arrow into Context 10 passes through `createFintechAdapter(db, sessionId)`. No other module may read the sandbox tables (Zero-Invasion rule, `AGENTS.md` §2.4).
- `AI -> AI` stands for the Zero-PII-to-LLM step: any `result_payload` is run through `sanitizePayloadForLlm` (`applyRbacPiiMask(raw, 'CSKH_TIER1')`) before it reaches `IAiProvider`.
- `HOF -> SAGA`: the handoff portal resumes a saga that is parked in `WAITING_CUSTOMER`. It does not write to the core on its own except through the adapter calls for phone check and bind.

## 3. Context descriptions

### 1. Access & Session

- **Owns:** the `X-Demo-Session` header (`?session=` for SSE), `X-Actor-Role` (`?role=` for SSE), the two-tier AI rate limit, mask-on-read.
- **Roles:** `CSKH_TIER1` (masked, need-to-know), `RISK_OPS_TIER2` (audited unmasked), `CUSTOMER_HANDOFF` (portal only). Personas are fixed demo data in `shared/personas.ts`; there is no `users` table.
- **Rules:** 40 AI requests per 10 minutes per session and 250 per 10 minutes per IP. `/api/health` and `/api/handoff/*` skip the session header; handoff resolves the session from `SHA-256(token)` in `customer_handoffs`.
- **Exposes:** `req.actor`, `req.sessionId`, `applyRbacPiiMask`-based response serializers.

### 2. Case & Workflow

- **Aggregates:** `Ticket` (one customer or system problem), `Run` (one playbook execution for a ticket, optionally a child of another run), `Task` (one unit of async work).
- **State machines:** `TicketStatus`, `RunStatus`, `TaskStatus` in `shared/types/workflow.ts`.
- **Task types in use:** `FINQL_QUERY` and `COPILOT_SYNTHESIS` are queued and claimed by the worker. `VISION_FORENSICS` is written and finished inside its HTTP request.
- **Runtime:** one worker loop with a 300 ms poll, a lease of 30 s (120 s for synthesis tasks), a TTL reaper, a session janitor (idle over 24 h), and a heartbeat. `/api/health` returns 503 when the heartbeat is 5 s old or more.
- **Events:** `run-events.ts` and `sse-hub.ts` publish `task.updated`, `saga.step`, `run.updated`, `audit.appended` and `copilot.progress`. Payloads are masked per viewer role before they leave the hub.
- **Playbooks it routes:** `PLAYBOOK_1_CONSOLIDATION`, `PLAYBOOK_2_RECONCILE`, `PLAYBOOK_3_SCAM_FREEZE`, `PLAYBOOK_4_ESTATE`.
- **Escalation:** `escalation-service.ts` opens a child run (`parent_run_id`) when PB1 or PB2 finds a scam signal, which becomes PB3.

### 3. Safe Saga & Approval

- **Aggregates:** `Approval` (a signed decision with the approved plan), `SagaStep` (ordered, with a compensating action), `EstateOutbox` (documents drafted in Step 3 and released only in Step 4).
- **Invariants:** steps run one at a time, each recorded in `saga_steps` before and after it runs; rollback runs in reverse order; every adapter write carries a `(session_id, idempotency_key)`; nothing freezes or suspends without a human approval.
- **Execution model:** `approveRun` claims the decision in one immediate transaction (it re-runs the policy server-side), then `executeSaga` awaits the steps in order inside the same request. PB1 pauses after Step 4 (`WAITING_CUSTOMER`). `completePlaybook1Phase2` runs Steps 5–7 from the handoff verify request. The TTL reaper compensates from the background worker.
- **PB4 Phase 2 is a linked child run.** Phase 1 ends its run in `COMPLETED`, and `claimDecision` accepts decisions only on `WAITING_HUMAN` runs (`409 ERR_RUN_NOT_APPROVABLE`), so Phase 2 runs on its own run with its own `saga_steps`. `ensureEstatePhase2Run` (`estate-phase2-service.ts`, `POST /runs/:runId/estate-phase2`) creates it: `201` when created, `200` with `deduplicated: true` on a repeat call.
  - Opening rule: the parent is `COMPLETED`, has an `APPROVED` approval, and its saga step 1 is `FREEZE_ESTATE_HOLD` with status `SUCCEEDED`. Otherwise `409 ERR_ESTATE_PHASE1_NOT_COMPLETED`.
  - Notarized OCR already confirmed on the `COMPLETED` Phase 1 parent does not block opening. The evidence does not carry over, because policy reads a run's own tasks. The child stays blocked with `ERR_OCR_NOT_CONFIRMED` until the agreement is confirmed again on the child.
  - A scenario #8 root run (Phase 2 on the root run, saga starting at `LIQUIDATE_SAVINGS_TO_ESTATE`) never opens a child, before or after it settles: `409 ERR_ESTATE_PHASE2_NOT_APPLICABLE`.
- **Step catalogue** (`saga-orchestrator.ts`):

  | Playbook | Steps (compensation in brackets) |
  |----------|----------------------------------|
  | PB1 | `LOCK_ACCOUNT_A` (unlock), `INTERNAL_LEDGER_TRANSFER` (reverse), `REVOKE_BANK_TOKENS` (flag relink notice), `STAGE_HANDOFF_PENDING_PHONE` (revert stage and token), `BIND_NEW_PHONE_ACTIVE`, `SOFT_CLOSE_ACCOUNT_A`, `AUDIT_AND_CLOSE_TICKET` |
  | PB2 | `EXECUTE_RECONCILE_DECISION` or `CONFIRM_FAKE_BILL_NO_CORE_WRITE`, then `AUDIT_AND_CLOSE_TICKET` |
  | PB3 | `EMERGENCY_FREEZE_OUTBOUND`, `ISSUE_INCIDENT_REPORT` |
  | PB4 Phase 1 | `FREEZE_ESTATE_HOLD` (revert hold), `SUSPEND_AUTO_DEBITS_GROUP_2_3` (restore), `HOLD_LOANS_AND_DISPUTES_GROUP_1_4` (release), `RELEASE_ESTATE_OUTBOX` |
  | PB4 Phase 2 | `LIQUIDATE_SAVINGS_TO_ESTATE`, `DEDUCT_PARTNER_LOANS_WITHIN_ESTATE`, `CANCEL_AUTO_DEBITS_AND_TOKENS`, `PAY_NET_ESTATE_AND_CLOSE` (irreversible, no compensation) |

### 4. Policy & Decision Support

- **Policy-as-Code:** `ERR_IDENTITY_MATCH_BELOW_75` (PB1), `AMOUNT_MISMATCH` (PB2, warning), `ERR_LEGAL_NOTICE_UNDER_15D`, `ERR_LEGAL_SHARE_MISMATCH`, `ERR_PENDING_DISPUTE_HOLD`, `ERR_OCR_NOT_CONFIRMED` (PB4).
- **Output:** a `BLOCKED_POLICY` run status, or a decision brief stored in `tickets.decision_brief_json`.
- **Legal basis for PB4:** Điều 59 Luật Công chứng 2024 (notice of at least 15 days), Điều 615 BLDS 2015 (deductions not above total estate), Điều 650–651 BLDS 2015 (heir shares).

### 5. FinQL Investigation

- **Language:** four verbs only: `FIND IDENTITY_CLUSTER`, `RECONCILE TXN`, `TRACE MONEY_TRAIL`, `AUDIT ESTATE_CLAIM`. Flat `AND` predicates, depth at most 4 hops.
- **Pipeline:** `lexer -> parser -> validator -> scope-guard -> executor`.
- **Rejections:** `ERR_FINQL_MUTATION_FORBIDDEN` for `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `EXEC`, `;`. `ERR_FINQL_OUT_OF_TICKET_SCOPE` plus one `SOC_INSIDER_THREAT_ALERT` per task when a query leaves the ticket's authorized subject (for example `ACC-VIP-999`, flagged by `is_sensitive_flagged`).
- **Storage rule:** raw results go into `tasks.result_payload` with a `sensitivity_level`. Masking happens at read time, never at write time.

### 6. Audit

- **Aggregate:** `AuditLog`, chained by `prev_hash` and `entry_hash` per session.
- **Concurrency rule:** `appendAuditLog()` runs inside one immediate transaction per session so parallel tasks cannot fork the chain.
- **Notable actions:** `FINQL_EXECUTED`, `PII_UNMASKED_VIEW` (Tier 2 viewing sensitive data), `SOC_INSIDER_THREAT_ALERT`, `ROLE_SWITCHED`, `OCR_CONFIRMED_BY_HUMAN`, `HANDOFF_TTL_EXPIRED`, `RESET_SANDBOX`.

### 7. Document Forensics (Vision/OCR)

- **Targets:** `PB2_BILL`, `PB4_DEATH_CERT`, `PB4_NOTARIZED`.
- **OCR modes:** `MODEL`, `SAMPLE_CANNED`, `MANUAL_ENTRY`. Result status `PENDING_CONFIRMATION` becomes `CONFIRMED` only after a staff member submits `POST /runs/:runId/vision/:taskId/confirm`.
- **Persistence:** a `VISION_FORENSICS` task row inserted as `RUNNING` without a lease, so the worker never claims it. It is processed inside the HTTP request.
- **Contract with Policy:** the policy engine reads confirmed facts only. An unconfirmed notarized agreement yields `ERR_OCR_NOT_CONFIRMED`.

### 8. AI Assistance

- **Port:** `IAiProvider` with `generateStructuredSpec`, `analyzeImage`, `synthesizeText`.
- **Adapters:** Bedrock Nova Lite through a Lambda proxy (`BEDROCK_PROXY_URL`, `X-Proxy-Secret`, no static AWS keys), Gemini, and a deterministic fallback.
- **Resilience:** 15 s timeout. On 429, 5xx, missing key or timeout the chain falls through to `aiMode: "fallback"`. No AI route may crash the UI.
- **Spec-to-FinQL:** the model returns a typed `FinQLQuerySpec`, and the pure function `compileSpecToFinQL` (shared kernel) renders FinQL text. The model never writes FinQL directly.
- **Copilot chat:** `POST /api/copilot/chat` answers `202` with `{ runId, taskId, status: 'QUEUED' }` and reports progress over SSE.

### 9. Customer Handoff

- **Aggregate:** `CustomerHandoff`, with `token_hash` (SHA-256, lookup key) and `demo_handoff_token` (sandbox only, so the ops UI can open the customer modal).
- **Status:** `PENDING`, `VERIFIED`, `EXPIRED`, `LOCKED_FRAUD`, `CANCELLED`.
- **Endpoints:** `GET /api/handoff/:token`, `POST .../check-phone`, `POST .../verify`, `POST .../expire-now`.
- **TTL:** the 5 s reaper expires stale handoffs and triggers saga compensation. `expire-now` lets a demo trigger this in one click.

### 10. Fintech Core Sandbox

- **Role:** stands in for the MoMo core. Simulates identity, ledger, Napas switch, fraud graph and estate services.
- **Port:** `IFintechCoreAdapter` (`adapter/interface.ts`). Reads: `resolveSubjectScope`, `listSensitiveIdentifiers`, `findIdentityCluster`, `getTransaction3Way`, `traceMoneyTrail`, `auditEstateClaim`, `checkPhoneAvailability`. Writes are idempotent saga operations such as `lockAccountForMigration`, `executeInternalTransfer`, `freezeAccountsEmergency`, `freezeEstateHoldAndSuspendAutoDebits`, `settleEstateAndSoftClose`.
- **Swap path:** `SandboxFintechAdapter` can be replaced by a real `MoMoGatewayAdapter` without touching any other context.
- **Data rule:** all rows are synthetic and carry `session_id`. All foreign keys are composite `(session_id, id)`.

### 11. Ops Workspace UI

- **Views:** ticket queue and scenario simulator, case detail (policy card, saga progress, decision brief, playbook views, OCR panel, estate settlement), Copilot / FinQL console / task-and-audit tabs, customer handoff page and modal.
- **State:** `workspace-context.tsx`, SSE through `use-run-stream.ts`, REST through `api-client.ts`.
- **Boundary:** may import only `@client/*` and `@shared/*`.

## 4. Relationships between contexts

| Upstream | Downstream | Pattern | What crosses the boundary |
|----------|-----------|---------|---------------------------|
| Shared Kernel | all | Shared Kernel | TypeScript contract in `src/shared/types/*`. Frozen after Day 1; breaking changes must update `ui-fixtures.ts` and all callers in the same task |
| Fintech Core Sandbox | FinQL, Saga, Handoff | Anti-Corruption Layer | `IFintechCoreAdapter` results mapped to shared types (`IdentityClusterResult`, `Transaction3WayRecord`, `MoneyTrailGraph`, `EstateAuditResult`) |
| Access & Session | Case, Vision, Handoff routes | Open Host Service | `req.actor`, `sessionId`, mask serializer |
| Case & Workflow | FinQL, Saga, Policy | Customer/Supplier | Tasks created and leased by the worker, run status transitions |
| Document Forensics | Policy | Customer/Supplier | Confirmed OCR fields only |
| AI Assistance | FinQL, Vision, Policy, Copilot | Open Host Service with Fallback | `aiMode` on every result; masked inputs only |
| Audit | all writers | Published Language | `AppendAuditInput` with an `action` string and `detail_json` |
| Case & Workflow | UI | Published Language | REST DTOs in `shared/types/api.ts` and `SseEvent` |

## 5. Cross-cutting invariants

These apply to every context. Source: `AGENTS.md` §3.

1. **Session isolation.** Every workflow table and sandbox table carries `session_id`. `POST /api/sandbox/reset` touches only the caller's rows. Seven judges can use one live URL concurrently.
2. **Read-only investigation.** FinQL cannot mutate. All mutations are saga steps with human approval.
3. **Mask on read, never on write.** The viewer's current role decides masking at the API and SSE serializers.
4. **Zero PII to LLM.** Payloads are masked as `CSKH_TIER1` before any provider call.
5. **Idempotency.** `UNIQUE(session_id, idempotency_key)` on `tasks`, `saga_steps`, `approvals`, `estate_outbox` and on adapter writes (`executed_idempotency_keys`, `ledger_entries.ref_idempotency_key`).
6. **Sequential saga.** One step runs at a time. Reverse compensation on fatal error or TTL expiry.
7. **Graceful degradation.** AI failure yields `aiMode: "fallback"`. A missing ledger record yields `NOT_FOUND_IN_LEDGER` with HTTP 200, never 404.

## 6. Known boundary leaks

These are places where the current code or schema crosses a context line. They are recorded so they are not mistaken for design.

| Leak | Where | Impact |
|------|-------|--------|
| Sandbox tables reference `demo_sessions` | `schema.sql` (every Context B table has `REFERENCES demo_sessions(session_id)`) | The docs say there is no cross-context foreign key. The only shared key is `session_id`, which is intentional for cascade delete on reset and janitor sweeps. |
| `executed_idempotency_keys` sits in the Context A section of `schema.sql` but is written only by the sandbox adapter | `schema.sql`, `sandbox-adapter.ts` | Ownership is ambiguous. Treat it as adapter state. |
| `engine/policy-engine.ts`, `engine/estate-documents.ts` and `engine/decision-brief.ts` import from `ai/copilot-agent` | `engine/` | Imports are `synthesizeFamilyCondolenceDraft`, `buildFamilyNoticeTemplate` and `synthesizeDecisionBrief`. They produce text only. Policy verdicts stay deterministic, but the engine depends on the AI context for prose. |
| `engine/vision-*` lives under `engine/` while `ai/vision-analyzer.ts` lives under `ai/` | directory layout | Context 7 spans two directories. |
| `AGENTS.md` §3.C says saga steps are enqueued into `tasks`. The code runs them as sequential awaits in the approve request. The task types `SAGA_STEP`, `SAGA_COMPENSATE`, `CUSTOMER_HANDOFF_WAIT` and `POLICY_EVAL` are declared in `shared/types/workflow.ts` but no server code creates them | `saga-orchestrator.ts`, `approval-service.ts`, `shared/types/workflow.ts` | The ordering guarantee holds (one step at a time, `UNIQUE(run_id, step_index)`). No code resumes a saga interrupted by a process crash mid-request, so its steps would stay `RUNNING` in `saga_steps`. |
| PB4 Phase 2 has no client entry point on this branch. The client never calls `POST /runs/:runId/estate-phase2` and has no "open Phase 2" control. `isEstatePhase2` in `src/client/lib/run-rules.ts` treats a PB4 run with a confirmed notarized OCR as Phase 2, so a `COMPLETED` Phase 1 run shows "Trình Hội sở" and the server answers `409 ERR_RUN_NOT_APPROVABLE` | `src/client/lib/run-rules.ts`, `ApprovalBar.tsx`, `EstateSettlementView.tsx` | The server path works (`tests/http/estate-phase2-child.test.ts`). The UI fix is owned by the frontend teammate's `[FE-DOC]` branch (`pb4-step-state.ts`, `deriveSettleAction`) and is deliberately not changed here to avoid merge conflicts. |
| Handoff routes call `completePlaybook1Phase2` (saga), `runTtlReaperOnce` (worker), the sandbox adapter and `workflow.repo` directly | `http/routes/handoff.routes.ts` | The route layer holds orchestration that belongs in Context 3. It does use `createFintechAdapter`, so the Zero-Invasion rule still holds. |
