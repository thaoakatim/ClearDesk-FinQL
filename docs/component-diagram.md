# Component Diagram — ClearDesk FinQL

Runtime and code-level components, as of commit `ad45012`. Diagrams use Mermaid. Module names refer to files under `src/`. For the domain view see `bounded-context.md`; for tables see `erd.md`.

## 1. System context and deployment

One Docker container runs the whole application. Caddy terminates TLS in front of it. The only outbound AI path is an AWS Lambda proxy to Bedrock, so the host holds no AWS keys.

```mermaid
flowchart TB
    subgraph Users["Users"]
        T1["CSKH Tier 1 staff"]
        T2["Risk Ops Tier 2 staff"]
        CU["Customer (handoff link)"]
    end

    subgraph Lightsail["AWS Lightsail Ubuntu, ap-southeast-1"]
        CADDY["Caddy 2<br/>auto-TLS, ports 80/443"]
        subgraph APP["cleardesk-app (node:22-slim, port 3000, tini PID 1)"]
            SPA["Static SPA<br/>dist/client"]
            API["Express API<br/>/api/*"]
            WRK["Background worker"]
            DB[("SQLite WAL<br/>/app/data/cleardesk.db")]
        end
    end

    subgraph AWS["AWS"]
        LAM["Lambda proxy<br/>hackathon-bedrock-lambda"]
        BR["Amazon Bedrock<br/>Nova Lite"]
    end

    GEM["Google Gemini API<br/>(alternate provider)"]
    GHCR["GitHub Container Registry<br/>CI/CD image"]

    T1 --> CADDY
    T2 --> CADDY
    CU --> CADDY
    CADDY --> SPA
    CADDY --> API
    API --> DB
    WRK --> DB
    API -->|"POST BEDROCK_PROXY_URL<br/>X-Proxy-Secret"| LAM
    WRK -->|"same provider chain"| LAM
    LAM --> BR
    API -.->|"alternate"| GEM
    GHCR -.->|"pull image"| APP
```

Facts behind the diagram:

- `docker-compose.yml` caps the app at 700 MB with `--max-old-space-size=384`, mounts `./data` for the database, and stops with a 15 s grace period so the WAL checkpoint can finish.
- The container runs `tsx` on TypeScript sources. The Vite build produces `dist/client`, which Express serves.
- AI calls have a hard 15 s timeout. When the proxy fails, the provider chain falls back to rules.

## 2. Backend components

```mermaid
flowchart TB
    subgraph HTTP["http/ (adapter layer)"]
        direction TB
        MW1["request-context<br/>request id, logging"]
        MW2["session-context<br/>session_id, req.actor"]
        MW3["rate-limiter<br/>40/10m session, 250/10m IP"]
        MW4["mask-serializer<br/>applyRbacPiiMask by viewer role"]
        MW5["error-handler"]
        R1["tickets.routes"]
        R2["actor.routes"]
        R3["copilot.routes"]
        R4["vision.routes"]
        R5["sandbox.routes"]
        R6["handoff.routes"]
        R7["health.routes"]
    end

    subgraph ENG["engine/ (application layer)"]
        direction TB
        WORKER["worker<br/>poll 300ms, lease, reaper 5s,<br/>janitor 5m, heartbeat"]
        LIFE["run-lifecycle<br/>run-context, run-events"]
        APPR["approval-service"]
        SAGA["saga-orchestrator"]
        POLICY["policy-engine"]
        BRIEF["decision-brief"]
        ESC["escalation-service"]
        ACT["actor-switch"]
        E2["estate-phase2-service<br/>estate-documents"]
        VIS["vision-service<br/>-input, -ocr, -payload,<br/>-store, -results, -errors"]
        SSE["sse-hub<br/>masks per client role"]
    end

    subgraph FQL["finql/ (query engine)"]
        direction LR
        LEX["lexer"] --> PAR["parser"] --> VAL["validator"] --> SG["scope-guard"] --> EXE["executor"]
        PII["pii-masker"]
    end

    subgraph AI["ai/ (provider layer)"]
        direction TB
        PROV["provider.ts<br/>IAiProvider chain"]
        BED["bedrock.provider"]
        GEMP["gemini.provider"]
        FALL["fallback.provider"]
        SPEC["spec-generator"]
        COP["copilot-agent"]
        VAN["vision-analyzer"]
        SREG["sample-registry"]
    end

    subgraph ADP["adapter/ (anti-corruption layer)"]
        IFACE["interface.ts<br/>IFintechCoreAdapter"]
        SBX["sandbox/sandbox-adapter"]
        SEED["sandbox/seed-data<br/>sandbox/scenarios"]
    end

    subgraph DBL["db/"]
        CLI["client.ts<br/>WAL, FK on, schema.sql"]
        REPO["repositories/<br/>workflow, audit, outbox, session"]
    end

    CFG["config/env"]
    SHUT["shutdown"]

    MW1 --> MW2 --> MW3
    MW3 --> R1 & R3 & R4 & R5
    MW2 --> R2
    R1 & R3 & R4 --> MW4

    R1 --> APPR & ESC & E2 & BRIEF & LIFE
    R2 --> ACT
    R3 --> SPEC & COP
    R4 --> VIS
    R5 --> SEED
    R6 --> SAGA & WORKER
    R7 --> WORKER & PROV

    WORKER --> EXE
    WORKER -->|"TTL compensation"| SAGA
    WORKER --> LIFE
    LIFE --> BRIEF & ESC
    APPR --> SAGA & POLICY
    BRIEF --> POLICY & COP
    E2 --> VIS
    VIS --> VAN & SREG
    SAGA --> POLICY
    EXE --> SG
    SG --> PII
    SSE --> PII

    SPEC & COP & VAN --> PROV
    PROV --> BED & GEMP & FALL

    EXE -->|"reads"| SBX
    SAGA -->|"idempotent writes"| SBX
    SBX -.implements.-> IFACE
    SEED --> SBX

    ENG --> REPO
    FQL --> REPO
    R1 & R2 & R3 & R4 & R5 & R6 --> REPO
    REPO --> CLI
    SBX --> CLI
    CLI --> DBFILE[("SQLite file")]

    SHUT --> WORKER & SSE & CLI
    CFG -.-> PROV & CLI
```

Reading guide:

- **Request pipeline.** `request-context`, then `session-context` (which also sets the actor from `X-Actor-Role`), then `rate-limiter` on AI routes, then the route. `health` and `handoff` are mounted before `session-context`, so they need no `X-Demo-Session`.
- **Mask-on-read.** `mask-serializer` and `sse-hub` call `applyRbacPiiMask` with the viewer's current role. Storage keeps raw values in `tasks.result_payload`.
- **Worker.** `processNextQueuedTask` claims a `QUEUED` task with a lease, runs the FinQL pipeline (or the copilot synthesis), and updates the heartbeat. Tasks whose lease expired go back to `QUEUED`, or to `DEAD_LETTERED` after `max_retries`. A `VISION_FORENSICS` task is the exception: it is written as `RUNNING` with no lease and handled inside the request.
- **Saga execution.** `approval-service.approveRun` calls `executeSaga`, which awaits the playbook's steps in order inside the approve request. The worker touches the saga only to compensate after a handoff TTL expiry.
- **Single write path to the core.** `executor` (reads) and `saga-orchestrator` (writes) are the only engine modules that obtain the adapter. Routes for handoff and sandbox use it for phone checks and reset seeding.

### Module dependency rules

| From | May import | Must not import |
|------|-----------|-----------------|
| `src/client/*` | `@client/*`, `@shared/*` | `@server/*`, Node built-ins |
| `src/server/*` | `@server/*`, `@shared/*` | `@client/*`, React, DOM |
| `src/shared/*` | itself | `@server/*`, `@client/*` |
| `finql/`, `engine/`, `ai/`, `http/` | `adapter/interface` and `createFintechAdapter` | direct SQL on sandbox tables |

## 3. Client components

```mermaid
flowchart TB
    MAIN["main.tsx"] --> APPTSX["App.tsx<br/>route: workspace or /handoff/:token"]
    APPTSX --> WCTX["context/workspace-context"]
    APPTSX --> SHELL["layout/WorkspaceShell"]
    APPTSX --> HPAGE["handoff/CustomerHandoffPage"]

    subgraph Shell["WorkspaceShell (3 panes)"]
        direction TB
        subgraph P1["Pane 1: queue"]
            Q1["queue/TicketQueuePane"]
            Q2["queue/ScenarioSimulatorBar"]
        end
        subgraph P2["Pane 2: case"]
            C0["case/CaseDetailPane"]
            C1["RunHeaderCard"]
            C2["PolicyCard"]
            C3["DecisionBriefCard"]
            C4["SagaProgressCard"]
            C5["ApprovalBar"]
            C6["EscalationCard"]
            PB["playbooks/<br/>ConsolidationView<br/>ReconcileFakeBillView<br/>MoneyTrailGraphView<br/>EstateSettlementView"]
            OCR["ocr/<br/>VisionOcrPanel, ImageDropzone,<br/>OcrConfirmForm, VisionResultCard"]
            EST["estate/<br/>EstateAdvisoryCard,<br/>EstateSettlementTable, OutboxList"]
        end
        subgraph P3["Pane 3: copilot"]
            K0["copilot/CopilotFinqlPane"]
            K1["CopilotChatTab"]
            K2["FinqlConsoleTab"]
            K3["TasksAuditTab"]
        end
        subgraph Chrome["Shell chrome"]
            L1["PersonaPicker, RoleBadge"]
            L2["ConnectionBanner, ToastViewport"]
            L3["GuidedTourBanner, RolePermissionsPanel"]
            L4["ErrorBoundary"]
        end
    end

    subgraph LIB["lib/"]
        APIC["api-client + api-error"]
        STREAM["use-run-stream (SSE)"]
        DETAIL["use-run-detail"]
        SESS["session (localStorage id)"]
        CONN["connectivity"]
        IMG["image-prep"]
        RULES["run-rules"]
    end

    HPAGE --> HV["handoff/HandoffVerificationPanel"]
    C0 --> C1 & C2 & C3 & C4 & C5 & C6 & PB & OCR & EST
    K0 --> K1 & K2 & K3
    Shell --> LIB
    HPAGE --> LIB
    LIB -->|"REST + SSE"| BACKEND["/api/*"]
    KERNEL[("@shared<br/>types, permissions,<br/>personas, finql spec")] -.-> Shell
    KERNEL -.-> LIB
```

- `session.ts` creates the session id once and stores it in `localStorage`. `api-client.ts` sends it as `X-Demo-Session` and the persona's role as `X-Actor-Role`. The SSE hook passes both as query parameters, because `EventSource` cannot set headers.
- `shared/permissions.ts` drives which buttons are enabled. The server re-checks every action, so the UI is a convenience only.

## 4. Key interaction sequences

### 4.1 Copilot chat with FinQL (non-blocking)

```mermaid
sequenceDiagram
    autonumber
    participant UI as Copilot tab
    participant API as copilot.routes
    participant W as worker
    participant AI as spec-generator / IAiProvider
    participant Q as finql pipeline
    participant AD as IFintechCoreAdapter
    participant DB as SQLite
    participant SSE as sse-hub

    UI->>API: POST /api/copilot/chat
    API->>DB: insert task QUEUED
    API-->>UI: 202 runId, taskId, QUEUED
    UI->>SSE: open stream (session, role)
    W->>DB: claim task with lease
    W->>SSE: copilot.progress GENERATING_SPEC
    W->>AI: generateStructuredSpec(prompt)
    AI-->>W: FinQLQuerySpec + aiMode
    W->>W: compileSpecToFinQL(spec)
    W->>SSE: copilot.progress EXECUTING_FINQL
    W->>Q: lex, parse, validate, scope-guard
    alt mutation or out of ticket scope
        Q->>DB: audit SOC_INSIDER_THREAT_ALERT (scope case)
        Q-->>W: FAILED_VALIDATION with errorCode
        W->>SSE: copilot.progress FAILED
    else valid
        Q->>AD: read query
        AD-->>Q: raw result
        Q->>DB: tasks.result_payload (raw) + sensitivity
        W->>SSE: copilot.progress SYNTHESIZING
        W->>AI: synthesizeText(masked payload as CSKH_TIER1)
        W->>SSE: copilot.progress COMPLETED + answer
    end
    SSE-->>UI: events masked for viewer role
```

### 4.2 Approval and sequential saga with rollback

```mermaid
sequenceDiagram
    autonumber
    participant UI as ApprovalBar
    participant API as tickets.routes
    participant AP as approval-service
    participant PE as policy-engine
    participant SG as saga-orchestrator
    participant AD as IFintechCoreAdapter
    participant DB as SQLite

    UI->>API: POST /runs/:runId/approve (idempotency key)
    API->>AP: approveRun(actor, runId, decision)
    AP->>DB: immediate transaction: claimDecision
    AP->>PE: re-run policy server-side
    alt policy blocks the decision
        AP-->>UI: 409 ERR_POLICY_BLOCKED
    else claimed
        AP->>DB: insert approvals, saga_steps (PENDING), audit entry
        AP-->>UI: SSE run.updated, audit.appended
        AP->>SG: executeSaga(plan)
        loop step k = 1..n
            SG->>DB: step k RUNNING
            SG->>AD: idempotent write (key per run and step)
            AD-->>SG: ok
            SG->>DB: step k SUCCEEDED
        end
        opt step k throws
            SG->>DB: step k FAILED
            loop j = k-1 down to 1
                SG->>AD: compensating write
                SG->>DB: step j COMPENSATED
            end
            SG->>DB: run ROLLED_BACK
        end
        AP-->>UI: runStatus (and demoHandoffToken for PB1)
    end
```

A repeated approval (same key, or the same decision on the run) returns the first approval with `deduplicated: true` and does not start a second saga. A reject decision skips policy and starts no saga.

### 4.3 PB1 customer handoff

```mermaid
sequenceDiagram
    autonumber
    participant OPS as Ops UI
    participant SG as saga-orchestrator
    participant H as handoff.routes
    participant CU as Customer portal
    participant R as TTL reaper
    participant AD as IFintechCoreAdapter

    SG->>SG: Phase 1 step 4 STAGE_HANDOFF_PENDING_PHONE
    SG->>H: insert customer_handoffs (token_hash, demo token, TTL 30 min)
    SG-->>OPS: run WAITING_CUSTOMER
    OPS->>CU: open modal or /handoff/:token
    CU->>H: POST /:token/check-phone
    H->>AD: checkPhoneAvailability
    CU->>H: POST /:token/verify (OTP + biometric)
    alt verified before expiry
        H->>SG: completePlaybook1Phase2
        SG->>AD: steps 5-7: bind phone, soft-close account A, close ticket
        SG-->>OPS: run COMPLETED
    else expired
        R->>H: status EXPIRED (every 5s sweep)
        R->>SG: compensateSagaFromStep, undo steps 4..1
        SG-->>OPS: run ROLLED_BACK
    end
```

### 4.4 Vision OCR with human confirmation

```mermaid
sequenceDiagram
    autonumber
    participant UI as VisionOcrPanel
    participant API as vision.routes
    participant VS as vision-service
    participant AI as vision-analyzer
    participant DB as SQLite
    participant PE as policy-engine

    UI->>API: POST /runs/:runId/vision (image or sample id)
    API->>VS: analyze
    VS->>DB: task VISION_FORENSICS RUNNING (no lease)
    VS->>AI: analyzeImage, fallback to canned or manual
    AI-->>VS: OCR fields + ocrMode
    VS->>DB: status PENDING_CONFIRMATION
    VS-->>UI: VisionResult
    UI->>API: POST /runs/:runId/vision/:taskId/confirm (edited fields)
    API->>VS: confirm
    VS->>DB: CONFIRMED + audit OCR_CONFIRMED_BY_HUMAN
    PE->>DB: read confirmed facts only
```

### 4.5 PB4 Phase 2 as a child run

```mermaid
sequenceDiagram
    autonumber
    participant T1 as Tier 1
    participant T2 as Tier 2
    participant API as tickets.routes and vision.routes
    participant AP as approval-service
    participant EP as estate-phase2-service
    participant W as worker
    participant SG as saga-orchestrator
    participant DB as SQLite

    T1->>API: POST /runs/:parent/approve APPROVED (Phase 1)
    API->>AP: approveRun
    AP->>SG: runEstatePhase1Hold, steps 1 to 4
    SG->>DB: parent run COMPLETED, ticket WAITING_CUSTOMER
    opt notarized OCR confirmed on the parent
        T1->>API: confirm PB4_NOTARIZED on parent
        API->>DB: evidence stored on parent tasks only
        T1->>API: POST /runs/:parent/approve SUBMIT_TO_HQ_LEGAL
        API-->>T1: 409 ERR_RUN_NOT_APPROVABLE
    end
    T1->>API: POST /runs/:parent/estate-phase2
    API->>EP: ensureEstatePhase2Run
    EP->>DB: check parent COMPLETED, APPROVED, step 1 FREEZE_ESTATE_HOLD SUCCEEDED
    EP->>DB: insert child run INVESTIGATING plus queued AUDIT ESTATE_CLAIM
    EP-->>T1: 201 childRunId (200 deduplicated on repeat)
    W->>DB: AUDIT succeeds, child run WAITING_HUMAN, policy ERR_OCR_NOT_CONFIRMED
    T1->>API: analyze and confirm PB4_NOTARIZED on the child
    API->>DB: evidence stored on child tasks, policy Phase 2
    T1->>API: POST /runs/:child/approve SUBMIT_TO_HQ_LEGAL
    T2->>API: POST /runs/:child/approve APPROVED
    API->>AP: approveRun
    AP->>SG: runEstatePhase2Settlement, steps 1 to 4
    SG->>DB: child run COMPLETED, ticket RESOLVED, outbox SETTLEMENT_NOTICE RELEASED
```

Errors of `POST /runs/:runId/estate-phase2`:

| Status | Code | When |
|--------|------|------|
| 404 | `ERR_RUN_NOT_FOUND` | Unknown run, or a run of another session |
| 409 | `ERR_ESTATE_PHASE2_NOT_APPLICABLE` | Not a root PB4 run, already a Phase 2 child, or a scenario #8 root run that carries Phase 2 itself |
| 409 | `ERR_ESTATE_PHASE1_NOT_COMPLETED` | Parent is not `COMPLETED`, has no `APPROVED` approval, or did not run the Phase 1 hold |
| 409 | `ERR_POLICY_NOT_READY` | Parent has no `AUDIT ESTATE_CLAIM` result |

The client does not call this endpoint yet. See the last row in `bounded-context.md` §6.

## 5. Background loops

| Loop | Interval | Wrapped in try/catch | Purpose |
|------|----------|----------------------|---------|
| Task poll | 300 ms | yes, with a re-entry guard | Reclaim expired leases, claim the next `QUEUED` task, run it, update the heartbeat |
| TTL reaper | 5 s | yes, with a re-entry guard | Expire `customer_handoffs` past `expires_at` (30 min after creation), then `compensateSagaFromStep` |
| Session janitor | 5 min | yes | Delete sessions idle for more than 24 h (cascade removes all their rows) |
| SSE heartbeat | 20 s | yes | Keep event streams open |
| Lease duration | 30 s (120 s for synthesis) | n/a | A task whose lease expires is eligible to be claimed again |

`GET /api/health` returns 503 when `Date.now() - lastWorkerHeartbeatAt >= 5000`. `shutdown.ts` handles `SIGTERM` and `SIGINT`: stop timers, close the HTTP server and SSE streams, run `wal_checkpoint(TRUNCATE)`, then `closeDb()`.

## 6. REST surface

| Method and path | Router | Session header | Purpose |
|-----------------|--------|----------------|---------|
| `GET /api/health` | health | no | Liveness, worker heartbeat, AI provider chain |
| `GET /api/handoff/:token` | handoff | no (token) | Read handoff state |
| `POST /api/handoff/:token/check-phone` | handoff | no (token) | Check the new phone number |
| `POST /api/handoff/:token/verify` | handoff | no (token) | OTP and biometric verification |
| `POST /api/handoff/:token/expire-now` | handoff | no (token) | Demo TTL expiry |
| `GET /api/tickets`, `POST /api/tickets` | tickets | yes | List and open tickets |
| `GET /api/runs/:runId` | tickets | yes | Run detail, tasks, saga steps |
| `GET /api/runs/:runId/stream` | tickets | `?session=` | SSE |
| `POST /api/runs/:runId/approve` | tickets | yes | Human approval |
| `POST /api/runs/:runId/escalate-scam` | tickets | yes | Open a child PB3 run |
| `POST /api/runs/:runId/estate-phase2` | tickets | yes | Open the PB4 Phase 2 child run after Phase 1 is `COMPLETED`. 201 created, 200 deduplicated. 409 `ERR_ESTATE_PHASE1_NOT_COMPLETED` or `ERR_ESTATE_PHASE2_NOT_APPLICABLE` |
| `POST /api/runs/:runId/actor-switch` | actor | yes | Record a role switch |
| `POST /api/runs/:runId/vision` | vision | yes | Analyze an image |
| `POST /api/runs/:runId/vision/:taskId/confirm` | vision | yes | Confirm OCR fields |
| `POST /api/copilot/chat` | copilot | yes | Non-blocking chat, 202 |
| `POST /api/finql/execute` | copilot | yes | FinQL console |
| `GET /api/tasks` | copilot | yes | Task and audit list |
| `POST /api/sandbox/inject/:scenarioId` | sandbox | yes | Seed a scenario |
| `POST /api/sandbox/reset` | sandbox | yes | Reset the caller's session only |
