# Module Decomposition — ClearDesk FinQL

How the source tree splits into modules, what each one owns, and what it may depend on. Based on the code at commit `ad45012` (line counts are `.ts`/`.tsx` lines under each directory). See `bounded-context.md` for the domain view and `component-diagram.md` for runtime flows.

## 1. Top-level split

| Package | Path | Lines | Files | May import | Runs in |
|---------|------|-------|-------|------------|---------|
| Shared kernel | `src/shared` | 1,837 | 11 | itself only | server and browser |
| Server | `src/server` | about 11,850 | 61 | `@server/*`, `@shared/*` | Node 22 |
| Client | `src/client` | about 5,900 | 59 | `@client/*`, `@shared/*` | browser |
| Tests | `tests` | n/a | 42 (38 test files, 4 helpers) | all | Vitest |
| Deploy | `deploy`, `Dockerfile`, `.github` | n/a | n/a | n/a | Lightsail, CI |

Boundaries are enforced in two places. `tsconfig.client.json` and `tsconfig.server.json` restrict path aliases, and `eslint.config.js` raises `no-restricted-imports` errors for `src/client`, `src/server` and `src/shared`. The Zero-Invasion rule (only the adapter touches sandbox tables) has no lint rule. It holds today: the only files that run SQL against sandbox tables are `adapter/sandbox/sandbox-adapter.ts` and `adapter/sandbox/seed-data.ts`. `tests/sqlite-isolation-audit.test.ts` and `tests/sqlite-isolation-property.test.ts` cover session scoping.

## 2. Server layering

Dependencies point downward only. A module may import from its own layer (where noted) or any layer below it.

```mermaid
flowchart TB
    L7["7 Entry: index.ts, app.ts, shutdown.ts"]
    L6["6 http: routes, middleware"]
    L5["5 engine: workflow, saga, policy, vision, sse, worker"]
    L4["4 ai: provider chain, copilot, spec, vision analyzer"]
    L3["3 finql: lexer, parser, validator, scope-guard, executor, pii-masker"]
    L2["2 adapter: IFintechCoreAdapter + sandbox implementation"]
    L1["1 db: client, schema.sql, repositories"]
    L0["0 config/env, @shared"]

    L7 --> L6 --> L5 --> L4 --> L3 --> L2 --> L1 --> L0
    L5 --> L3
    L5 --> L2
    L5 --> L1
    L6 --> L1
    L4 --> L3
    L3 --> L1
```

Observed exceptions to a strict stack, all pointing downward:

- `ai/*` imports only `config/env` and `finql/pii-masker`. It sits above `finql` in the diagram because it uses the masker, not because it runs queries.
- `http/middleware/error-handler.ts` imports `engine/workflow-error` and `finql/lexer` (to map error types to HTTP codes).
- `http/middleware/session-context.ts` imports `adapter/sandbox/seed-data` to seed a new session.
- `finql/scope-guard.ts` imports `db/repositories/*` to write `SOC_INSIDER_THREAT_ALERT`.

## 3. Shared kernel modules (`src/shared`)

| Module | Lines | Responsibility | Public surface |
|--------|-------|----------------|----------------|
| `types/workflow.ts` | 334 | Playbook, ticket, run, task, saga, handoff enums and row shapes; PB1 and PB4 policy codes; estate outbox kinds | `PlaybookType`, `RunStatus`, `TaskStatus`, `SagaStepStatus`, `HandoffStatus`, `AiMode`, `EstatePolicyCode`, `IDENTITY_MATCH_MIN_EXCLUSIVE` |
| `types/api.ts` | 342 | REST DTOs, SSE union, Vision types | `SseEvent`, `VisionResult`, `VisionTarget`, `ScenarioId` |
| `types/fintech.ts` | 219 | Sandbox row shapes, wallet and obligation statuses, adapter result types | `WalletAccountStatus`, `EstateObligationStatus`, estate settlement payloads |
| `types/rbac.ts` | 46 | Roles and sensitivity levels | `StaffRole`, `ActorRole`, `SensitivityLevel` |
| `finql/spec.ts` | 72 | Typed `FinQLQuerySpec` that the AI must return | `FinQLQuerySpec` |
| `finql/compiler.ts` | 67 | Pure function from spec to FinQL text | `compileSpecToFinQL` |
| `permissions.ts` | 99 | Role-to-action matrix used by UI and server | permission lookup helpers |
| `personas.ts` | 43 | Fixed demo staff personas (no users table) | `STAFF_PERSONAS`, `findPersona` |
| `vision-samples.ts` | 43 | Registry ids of the synthetic sample images | sample ids |
| `mocks/ui-fixtures.ts` | 568 | Fixtures that let the UI run without a server | fixtures |

Contract discipline: `types/*` is frozen after Day 1. A breaking change must update `mocks/ui-fixtures.ts` and every caller in the same task. `tests/shared-contract.test.ts` guards this.

## 4. Server modules

### 4.1 `config`

| File | Responsibility |
|------|----------------|
| `config/env.ts` | Read and validate environment (`PORT`, `SQLITE_DB_PATH`, AI keys, `BEDROCK_PROXY_URL`, `BEDROCK_PROXY_SECRET`, `BEDROCK_MODEL_ID`, session caps) |

### 4.2 `db` (1,097 lines)

| File | Lines | Responsibility | Depends on |
|------|-------|----------------|------------|
| `client.ts` | 140 | Open SQLite, create the data directory, set `journal_mode=WAL`, `busy_timeout=5000`, `foreign_keys=ON`, apply `schema.sql`, `closeDb()` with WAL checkpoint | none |
| `schema.sql` | n/a | Single source of DDL for 21 tables | none |
| `repositories/workflow.repo.ts` | 661 | Tickets, runs, tasks, saga steps, approvals, handoffs: insert, read, guarded status updates | `@shared/types` |
| `repositories/audit.repo.ts` | 168 | `appendAuditLog` (hash chain, immediate transaction), chain verification | `@shared/types` |
| `repositories/outbox.repo.ts` | 62 | Estate outbox draft and release | `workflow.repo` |
| `repositories/session.repo.ts` | 66 | `ensureSession` with capacity cap, reset, purge of idle sessions | none |

### 4.3 `adapter` (1,292 lines)

| File | Lines | Responsibility | Depends on |
|------|-------|----------------|------------|
| `interface.ts` | n/a | `IFintechCoreAdapter`: 7 read methods and the idempotent write methods | `@shared/types` |
| `sandbox/sandbox-adapter.ts` | 888 | `createFintechAdapter(db, sessionId)`, implementation over the Plane B tables, `runIdempotent` through `executed_idempotency_keys` | `interface`, `@shared/types` |
| `sandbox/seed-data.ts` | 203 | Seed one session's synthetic data | none |
| `sandbox/scenarios.ts` | 106 | Inject named scenarios (`ScenarioId`) | `@shared/types` |

### 4.4 `finql` (1,176 lines)

| File | Lines | Responsibility | Depends on |
|------|-------|----------------|------------|
| `lexer.ts` | 199 | Tokenize; reject mutation keywords and `;` | none |
| `parser.ts` | 294 | Build the AST for the four verbs; flat `AND` predicates | `lexer` |
| `validator.ts` | 75 | Read-only check, depth at most 4 hops | `lexer`, `parser` |
| `scope-guard.ts` | 414 | Compare query targets with the ticket's authorized subject; write `SOC_INSIDER_THREAT_ALERT`; throw `ERR_FINQL_OUT_OF_TICKET_SCOPE` | `lexer`, `parser`, `pii-masker`, `adapter/interface`, `db/repositories/*` |
| `executor.ts` | 109 | `executeFinQL`: parse, validate, guard, run through the adapter | `parser`, `scope-guard`, `validator`, adapter |
| `pii-masker.ts` | 85 | `applyRbacPiiMask`, per-field maskers | none |

### 4.5 `ai` (1,470 lines)

| File | Lines | Responsibility | Depends on |
|------|-------|----------------|------------|
| `provider.ts` | 156 | `IAiProvider`, provider chain (bedrock, gemini, fallback), `describeAiFailure`, 15 s timeout | `providers/*`, `config/env` |
| `providers/bedrock.provider.ts` | n/a | Converse API call to `BEDROCK_PROXY_URL` with `X-Proxy-Secret` | none |
| `providers/gemini.provider.ts` | n/a | Gemini via `@google/genai` | none |
| `providers/fallback.provider.ts` | n/a | Deterministic rules, `aiMode: "fallback"` | none |
| `spec-generator.ts` | 99 | Prompt to `FinQLQuerySpec` | `provider`, `fallback.provider` |
| `copilot-agent.ts` | 556 | Decision brief and chat synthesis, `sanitizePayloadForLlm`, family notice template | `provider`, `pii-masker` |
| `vision-analyzer.ts` | 182 | Image analysis through the provider | `provider` |
| `sample-registry.ts` | 78 | Canned OCR answers for the synthetic samples | none |

### 4.6 `engine` (5,133 lines, 21 files)

The largest module. It splits into five sub-modules by file prefix and role.

**Run lifecycle and events**

| File | Lines | Responsibility |
|------|-------|----------------|
| `run-context.ts` | 182 | Assemble the facts a run needs (tasks, confirmed OCR) |
| `run-events.ts` | 19 | Publish run, task, saga and audit events to the hub |
| `run-lifecycle.ts` | 122 | Move a run through states after tasks finish; queue synthesis |
| `escalation-service.ts` | 203 | Open a child PB3 run from PB1 or PB2 |
| `actor-switch.ts` | 95 | Coalesce persona switches on one run within 5 s into one `ROLE_SWITCHED` audit row; flushed on shutdown |
| `workflow-error.ts` | 15 | `WorkflowError(status, code, message)` |
| `sse-hub.ts` | 119 | Per-session streams (limit 5), per-viewer masking, heartbeat, `closeAll` |
| `worker.ts` | 534 | Poll loop, lease and reclaim, TTL reaper, janitor, heartbeat, `runTaskNow` |

**Policy and decision**

| File | Lines | Responsibility |
|------|-------|----------------|
| `policy-engine.ts` | 781 | Policy-as-Code for PB1 to PB4, consolidation plan, estate computation, blockers |
| `decision-brief.ts` | 129 | Build and store `decision_brief_json` |
| `estate-documents.ts` | 76 | Draft estate notices |

**Approval and saga**

| File | Lines | Responsibility |
|------|-------|----------------|
| `approval-service.ts` | 451 | `approveRun`: claim decision, server-side policy re-check, start saga |
| `saga-orchestrator.ts` | 717 | Step catalogue, step recorder, `runPlaybook1Phase1`, `completePlaybook1Phase2`, `runPlaybook2Reconcile`, `runPlaybook3EmergencyFreeze`, `runEstatePhase1Hold`, `runEstatePhase2Settlement`, `compensateSagaFromStep`, `releaseEstateOutbox` |
| `estate-phase2-service.ts` | 186 | Open the PB4 Phase 2 child run after Phase 1 completes (parent `COMPLETED`, approved, `FREEZE_ESTATE_HOLD` succeeded) |

**Vision (document forensics)**

| File | Lines | Responsibility |
|------|-------|----------------|
| `vision-service.ts` | 559 | Orchestrate analyze and confirm |
| `vision-input.ts` | 129 | Validate image, sample id, mime type, size |
| `vision-ocr.ts` | 525 | OCR field extraction and cross-checks |
| `vision-payload.ts` | 105 | Stored payload shape |
| `vision-store.ts` | 125 | Task row writes for `VISION_FORENSICS` (inserted `RUNNING`, no lease) |
| `vision-results.ts` | 59 | Map stored payload to API result |
| `vision-errors.ts` | 18 | Typed vision errors |

### 4.7 `http` (1,464 lines)

| Module | Responsibility |
|--------|----------------|
| `middleware/request-context.ts` | Request id, structured log line (token redacted from handoff paths, session truncated to 8 characters) |
| `middleware/session-context.ts` | Resolve `session_id`, ensure and seed session, resolve actor and persona, reject mismatched persona and role |
| `middleware/rate-limiter.ts` | Two-tier AI rate limit |
| `middleware/mask-serializer.ts` | Mask-on-read for responses; write `PII_UNMASKED_VIEW` for Tier 2 |
| `middleware/error-handler.ts` | Map `WorkflowError`, FinQL errors and unknown errors to JSON |
| `routes/tickets.routes.ts` (284) | Tickets, runs, SSE stream, approve, escalate, estate Phase 2 |
| `routes/copilot.routes.ts` (228) | Chat (202), FinQL console, task list |
| `routes/handoff.routes.ts` (159) | Token-addressed customer portal |
| `routes/sandbox.routes.ts` (103) | Inject scenario, reset |
| `routes/vision.routes.ts` (74) | Analyze, confirm |
| `routes/actor.routes.ts` (39) | Actor switch |
| `routes/health.routes.ts` (39) | Health and worker heartbeat |
| `routes/index.ts` (23) | Mount order: health and handoff first, then `attachSessionContext`, then the rest |

### 4.8 Entry modules

| File | Responsibility |
|------|----------------|
| `index.ts` (36) | Load env, open DB, build provider, start worker, listen, register shutdown |
| `app.ts` (38) | Build the Express app: middleware, `/api` router, static SPA, error handler |
| `shutdown.ts` (94) | Graceful `SIGTERM` and `SIGINT`: stop worker, close SSE streams, close HTTP server, checkpoint WAL, close DB |

## 5. Client modules (`src/client`)

| Module | Files | Lines | Responsibility |
|--------|-------|-------|----------------|
| `main.tsx`, `App.tsx` | 2 | n/a | Mount; switch between workspace and `/handoff/:token` |
| `context/workspace-context.tsx` | 1 | 424 | Selected ticket and run, persona, tour, shared UI state |
| `lib/` | 12 | 1,365 | `api-client`, `api-error`, `session`, `use-run-stream`, `use-run-detail`, `connectivity`, `image-prep`, `run-rules`, `format`, `clipboard`, `toast-store`, `env` |
| `components/layout/` | 7 | n/a | Shell, persona picker, role panel, connection banner, toasts, tour, error boundary |
| `components/queue/` | 2 | n/a | Ticket queue and scenario simulator |
| `components/case/` | 7 | n/a | Run header, policy, decision brief, saga progress, approval bar, escalation |
| `components/case/playbooks/` | 4 | n/a | One view per playbook |
| `components/case/ocr/` | 7 | n/a | Dropzone, samples, result, confirm form, history |
| `components/case/estate/` | 3 | n/a | Estate advisory, settlement table, outbox list |
| `components/copilot/` | 5 | n/a | Chat, FinQL console, tasks and audit tabs, audit formatting |
| `components/handoff/` | 3 | n/a | Customer page, modal, verification panel |
| `components/common/` | 6 | n/a | Badges, copy button, lightbox, skeleton, error notice |
| `styles/index.css` | 1 | n/a | Tailwind v4 theme tokens (see `docs/ui-design-system.md`) |

`components/*` totals 4,013 lines in 44 files. A component talks to the server only through `lib/api-client` and `lib/use-run-stream`.

## 6. Test modules and what they guard

| Test file | Guards | Required when touching |
|-----------|--------|------------------------|
| `finql-security.test.ts` | Mutation rejection, depth cap, scope guard, SOC alert | `src/server/finql/*` |
| `pii-and-zero-llm.test.ts`, `spec-generator-pii.test.ts` | Masking and no PII in prompts | `pii-masker.ts`, `mask-serializer.ts`, `copilot-agent.ts` |
| `sqlite-isolation-audit.test.ts`, `sqlite-isolation-property.test.ts` | Session isolation and composite FKs | `schema.sql`, `db/*`, `sandbox-adapter.ts` |
| `saga-rollback-ttl.test.ts` | Reverse rollback and handoff TTL | `saga-orchestrator.ts`, `worker.ts` |
| `audit-chain-property.test.ts` | Hash chain integrity | `audit.repo.ts` |
| `estate-outbox-saga.test.ts`, `policy-engine-estate.test.ts`, `identity-match-policy.test.ts` | PB4 and PB1 policy and outbox | `policy-engine.ts`, saga |
| `provider-chain.test.ts`, `ai-fallback.test.ts`, `lambda-proxy.test.ts` | Provider chain, fallback, Lambda proxy | `ai/*`, `deploy/lambda-bedrock-proxy` |
| `vision-ocr.test.ts`, `sample-registry.test.ts`, `sample-images.test.ts` | OCR and canned samples | `engine/vision-*`, `ai/sample-registry.ts` |
| `permissions-sse-ai.test.ts`, `shared-contract.test.ts` | RBAC matrix, SSE, shared contract | `shared/*`, `sse-hub.ts` |
| `graceful-shutdown.test.ts`, `db-migration.test.ts` | Shutdown and schema upgrade | `shutdown.ts`, `db/client.ts` |
| `http/*.test.ts` (18 files) | Route behavior: approve per playbook, handoff, vision, rate limit, mask on read, session isolation, health, errors | `http/*` |

Full pre-completion gate from `AGENTS.md`: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.

## 7. Ownership lanes

From `AGENTS.md` §5.

| Lane | Modules |
|------|---------|
| CORE | `src/shared/*`, `src/server/db/*`, `adapter/interface.ts`, `adapter/sandbox/sandbox-adapter.ts`, `src/server/finql/*`, `engine/{worker,saga-orchestrator,sse-hub}.ts`, `tests/*` |
| AI-API | `src/server/ai/*`, `engine/policy-engine.ts`, `src/server/http/*`, `adapter/sandbox/{seed-data,scenarios}.ts`, `deploy/*`, `Dockerfile`, `.github/workflows/*` |
| UI-DOC | `src/client/*`, `public/samples/*`, `docs/*`, `README.md` |

## 8. Coupling observations

These are findings from the import graph. None is a defect that breaks a rule in `AGENTS.md`. They show where a future split would be cheapest or most painful.

| Observation | Evidence | Option |
|-------------|----------|--------|
| `pii-masker` is a security utility that lives in `finql/` but is imported by `ai`, `engine` (`sse-hub`, `escalation-service`, `vision-ocr`) and `http` | import lists in section 2 | Move it to a neutral module (for example `src/server/security/`) so non-FinQL code stops depending on the query engine folder |
| `engine/` holds five concerns in 21 files, and `policy-engine.ts` (781 lines) and `saga-orchestrator.ts` (717) are the largest files | line counts in 4.6 | Split `engine/` into `workflow/`, `saga/`, `policy/`, `vision/` directories with the same files. No logic change |
| `vision-*` files are in `engine/` but `vision-analyzer.ts` is in `ai/` | 4.5 and 4.6 | Co-locate under one `vision/` module with its own entry file |
| `engine/policy-engine`, `estate-documents` and `decision-brief` call `ai/copilot-agent` for text generation | import lists | Pass a text-synthesis function in, so policy code has no import on `ai/` |
| `saga-orchestrator.ts` has the step catalogue, the step recorder and all playbook runners | 4.6 | One file per playbook runner, with the catalogue and recorder shared |
| `handoff.routes.ts` calls `completePlaybook1Phase2` and `runTtlReaperOnce` directly | 4.7 | Put a handoff service in `engine/` and keep the route thin |
| Saga steps run inside the approve HTTP request, while `tasks` and the worker run only FinQL and synthesis | `approval-service.executeSaga` | Documented in `bounded-context.md` §6. If durability matters, a resumable saga needs the unused `SAGA_STEP` task type |

## 9. Rules for adding a module

1. Pick the layer in section 2 and import only downward.
2. Put new types used by both sides in `src/shared/types/*`. Update `mocks/ui-fixtures.ts` in the same change.
3. Put new SQL in `schema.sql`. New sandbox tables need `session_id` in the primary key and composite foreign keys, and must be reached only through `IFintechCoreAdapter`.
4. Every new adapter write method takes an `idempotencyKey` and goes through `runIdempotent`.
5. Any payload sent to `IAiProvider` passes through `sanitizePayloadForLlm` first.
6. Add or extend the test file listed in section 6 for the area you touched, then run the full gate.
