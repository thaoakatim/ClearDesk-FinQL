# Requirements Document

## Introduction

This feature upgrades the ClearDesk FinQL shared contract layer (`src/shared/*`) and the SQLite workflow/sandbox store (`src/server/db/*`) from v1.2 to v1.3. It is a delta on files that already exist, not greenfield work. In v1.2, Playbook 4 was "Counter KYB / Merchant onboarding". In v1.3 it is replaced by the Legal-Compliant 2-Phase Digital Estate Settlement (Thừa kế Tài sản Ví điện tử). The change retires every KYB/Counter/Soundbox remnant, introduces the estate and sensitive-account model, and keeps `npm run typecheck && npm test` green by adding compile-only shims to the callers that the contract change breaks.

Scope is B1.1 (shared types, `FinQLQuerySpec` zod schema, `compileSpecToFinQL`, UI fixtures) and B1.2 (`schema.sql`, `client.ts`, and the session/workflow/audit repositories). Out of scope: B1.3 (sandbox adapter implementation, seed data and the 8 scenarios), B1.4 (isolation/audit and property-based test suite), B2 (FinQL lexer/parser/validator/executor and the NĐ 13/2023 guard), B3 (AI providers and policy engine), B4 (worker, saga orchestrator, HTTP routes, mask serializers), and the full FE-DOC behavior of the client. Those areas receive only the compile-only shims described in Requirement 7.

Sources of truth are `docs/architecture.md` v1.3 (§3.1 EBNF, §3.2 `FinQLQuerySpec`, §3.3 Mask-on-Read, §4.1–4.4 schema, §6.2 `IFintechCoreAdapter`), `docs/vision-scope.md` v1.3, `docs/DOCS_UPDATE_V1.3.md`, `AGENTS.md`, and `.kiro/specs/b1-shared-contract-sqlite/design.md`.

## Glossary

- **Shared_Contract**: The pure TypeScript contract under `src/shared/*`: `types/rbac.ts`, `types/fintech.ts`, `types/workflow.ts`, `types/api.ts`, the `types/index.ts` barrel, `finql/spec.ts`, `finql/compiler.ts` and `mocks/ui-fixtures.ts`. Importable by both client and server.
- **FinQLQuerySpec**: The zod discriminated union `FinQLQuerySpecSchema` (keyed on `kind`) in `src/shared/finql/spec.ts` and its inferred TypeScript type. It is the structured intent that the AI layer produces before any FinQL string exists.
- **Compiler**: The pure function `compileSpecToFinQL(spec)` in `src/shared/finql/compiler.ts` that turns a `FinQLQuerySpec` into a flat, read-only FinQL string.
- **Schema**: `src/server/db/schema.sql`, the single source of truth for all SQLite DDL.
- **Db_Client**: `src/server/db/client.ts`, which opens the SQLite database, applies pragmas, loads the Schema, and exposes `initDb`, `createTestDb` and `closeDb`.
- **Session_Repository**: `src/server/db/repositories/session.repo.ts` (`ensureSession`, `resetSession`, `purgeExpiredSessions`).
- **Workflow_Repository**: `src/server/db/repositories/workflow.repo.ts` (list/get helpers for tickets, runs, tasks, saga steps, approvals and handoffs).
- **Audit_Repository**: `src/server/db/repositories/audit.repo.ts` (`appendAuditLog`, `listAuditLogsByRun`, `verifyAuditChain`).
- **UI_Fixtures**: `src/shared/mocks/ui-fixtures.ts`, the mock tickets, `MOCK_RUN_DETAILS` and the `HtkhEstateAdvisory` fixture used by the client.
- **Sandbox_Plane**: Bounded Context B (Miền B) in the Schema: the synthetic Fintech Core tables (`master_cifs`, `wallet_accounts`, `wallet_balances`, `ledger_entries`, `paylater_contracts`, `savings_bags`, `bank_tokens`, `merchants`, `estate_obligations`, `transactions_3way`, `money_trail_edges`), each keyed by a composite PK `(session_id, <entity>_id)`.
- **Workflow_Plane**: Bounded Context A (Miền A) in the Schema: `demo_sessions`, `tickets`, `runs`, `tasks`, `saga_steps`, `approvals`, `customer_handoffs`, `audit_logs` and `executed_idempotency_keys`.
- **Composite_FK**: A foreign key of the form `FOREIGN KEY (session_id, x_id) REFERENCES parent(session_id, x_id) ON DELETE CASCADE`, enforced because `PRAGMA foreign_keys = ON`.
- **Session**: One judge's isolated demo context, identified by `session_id` (header `X-Demo-Session`) and rooted in a `demo_sessions` row.
- **Audit_Chain**: The per-Session SHA-256 hash chain in `audit_logs`, where each row's `prev_hash` equals the previous row's `entry_hash` for the same `session_id`, and the first row's `prev_hash` is the 64-zero `GENESIS_HASH`.
- **HtkhEstateAdvisory**: The 3-block PB4 HTKH advisory contract: `internalUrgentAlert`, `assetAndObligationTable` and `familyCondolenceDraft`.
- **Estate_Obligation**: A row or object describing one MoMo obligation of a deceased account holder, with `category` in the 4 MoMo groups and a lifecycle `status`.
- **Compile_Only_Shim**: A minimal edit to a caller outside B1.1/B1.2 that only restores type-correctness and test execution after the contract change, and defers real behavior to its owning batch.
- **Green_Gate**: The condition that `npm run typecheck` and `npm test` both pass after the change.
- **KYB_Remnant**: Any identifier, enum literal, union member, object key, table name or scenario ID matching `/KYB|COUNTER_KYB|MERCHANT_KYB|VERIFY_MERCHANT_KYB|Soundbox|merchants_kyb|kyb-ghost/i`.

## Requirements

### Requirement 1: Shared contract v1.3 (B1.1)

**User Story:** As a backend or frontend developer, I want the shared contract to describe the v1.3 actors, playbooks, estate model and FinQL intents, so that the client and server compile against one consistent definition of Playbook 4 estate settlement.

#### Acceptance Criteria

1. THE Shared_Contract SHALL define `StaffRole` as exactly `'CSKH_TIER1' | 'RISK_OPS_TIER2'` and `ActorRole` as exactly `StaffRole | 'CUSTOMER_HANDOFF'`, with no `COUNTER_KYB` member, so that `RBAC_PII_POLICY` has exactly 3 keys and `ROLE_LABELS` has exactly 2 keys.
2. THE Shared_Contract SHALL export `EstateObligationCategory`, `EstateObligationStatus` and `EstateObligation`, extend `WalletAccountStatus` with `'FROZEN_ESTATE_HOLD'` and `'CLOSED_ESTATE_SETTLED'`, and extend `WalletAccount` with `is_sensitive_flagged: boolean` and `sensitive_flag_reason: 'VIP' | 'UNDER_INVESTIGATION' | null`.
3. THE UI_Fixtures SHALL contain a PB4 mock ticket `TKT-PB4-004` with `channel: 'COUNTER_ESTATE'`, `severity: 'P2_ESTATE_SETTLEMENT'`, `playbook_type: 'PLAYBOOK_4_ESTATE'`, `status: 'WAITING_HUMAN'` and `subject_ref_id: 'CIF-ESTATE-001'`.
4. THE FinQLQuerySpec SHALL be a zod discriminated union on `kind` with exactly 4 variants: `IdentityClusterSpecSchema`, `ReconcileTxnSpecSchema`, `TraceMoneyTrailSpecSchema` and `AuditEstateClaimSpecSchema` (`kind: 'AUDIT_ESTATE_CLAIM'`, `nationalIdOrCif` string of length 1–80, `effectiveDate` matching `/^\d{4}-\d{2}-\d{2}$/`, `includeFields` array of `EstateIncludeFieldSchema` defaulting to `[]`).
5. WHEN the Compiler receives a valid `AUDIT_ESTATE_CLAIM` spec, THE Compiler SHALL emit `AUDIT ESTATE_CLAIM FOR "<nationalIdOrCif>" EFFECTIVE_DATE "<effectiveDate>"` followed by ` INCLUDE (<fields joined by ", ">)` only when `includeFields` is non-empty, producing a string accepted by the `AuditEstateQuery` production of the `docs/architecture.md` §3.1 EBNF.
6. THE Shared_Contract SHALL contain no `VerifyMerchantKybSpecSchema`, no `VERIFY_MERCHANT_KYB` variant of the FinQLQuerySpec, and no `VERIFY_MERCHANT_KYB` case in the Compiler.
7. THE UI_Fixtures SHALL type-check every exported fixture against its declared shared type (`Ticket`, `RunDetailResponse`, `HtkhEstateAdvisory`) under TypeScript `strict: true`.
8. THE Shared_Contract SHALL define `HtkhEstateAdvisory` in `src/shared/types/workflow.ts` with exactly 3 top-level blocks: `internalUrgentAlert` (`postMortemDrainingDetected`, `autoDebitCountPending`, `headline`), `assetAndObligationTable` (`walletBalanceVnd`, `savingsBalanceVnd`, `obligationGroups`, `projectedNetEstateVnd`) and `familyCondolenceDraft` (`greeting`, `body`, `nextSteps`, `aiMode`).
9. THE UI_Fixtures SHALL export an `HtkhEstateAdvisory` fixture whose `assetAndObligationTable.obligationGroups` contains one entry for each of the 4 categories `PARTNER_LOAN`, `AUTO_DEBIT_BANK`, `RECURRING_SUBSCRIPTION` and `PENDING_DISPUTE_FEE`, including categories with `itemCount: 0`.
10. THE Shared_Contract SHALL keep `Transaction3WayResult` with the `{ reconciliationStatus: 'NOT_FOUND_IN_LEDGER'; txn_id }` variant unchanged.
11. THE Shared_Contract SHALL define `ScenarioId` as exactly `'duplicate-clean' | 'duplicate-paylater-blocker' | 'duplicate-ato-scam' | 'saga-rollback-fault' | 'fake-bill-napas-timeout' | 'scam-3hop' | 'estate-phase1-postmortem-fraud' | 'estate-phase2-notarized-settle'`.
12. THE Shared_Contract SHALL include `'SUBMIT_TO_HQ_LEGAL'` in both `Approval.decision` and `ApproveRunRequest.decision`, alongside `'APPROVED'`, `'REJECTED'` and `'ESCALATE_TO_RISK'`.
13. THE Shared_Contract SHALL define `PlaybookType` with `'PLAYBOOK_4_ESTATE'`, `TicketSeverity` with `'P2_ESTATE_SETTLEMENT'` and `TicketChannel` with `'COUNTER_ESTATE'` in place of the v1.2 KYB literals, and SHALL keep the PB1–PB3 literals unchanged.
14. THE Shared_Contract SHALL keep `TaskType` as exactly `'FINQL_QUERY' | 'VISION_FORENSICS' | 'POLICY_EVAL' | 'SAGA_STEP' | 'CUSTOMER_HANDOFF_WAIT' | 'SAGA_COMPENSATE' | 'COPILOT_SYNTHESIS'`.
15. IF an `AUDIT_ESTATE_CLAIM` spec has an `effectiveDate` that does not match `YYYY-MM-DD`, THEN THE FinQLQuerySpec SHALL reject it with a `ZodError`.
16. THE Shared_Contract SHALL import no `node:*` module, no `@server/*` module and no `@client/*` module, and SHALL use `zod` as its only runtime dependency.
17. THE Shared_Contract SHALL keep `trigger_source` and audit `action` typed as free-text `string`, so that `ESTATE_INTAKE`, `SOC_INSIDER_THREAT_ALERT` and `POST_MORTEM_DRAINING_ALERT` require no type change.

### Requirement 2: SQLite schema and session isolation (B1.2)

**User Story:** As a contest judge sharing one live URL with other judges, I want my sandbox data scoped to my session, so that another judge's actions or resets never change my data.

#### Acceptance Criteria

1. WHEN the Db_Client opens a database, THE Db_Client SHALL apply `PRAGMA journal_mode = WAL`, `PRAGMA busy_timeout = 5000` and `PRAGMA foreign_keys = ON` before loading the Schema.
2. THE Schema SHALL declare every foreign key between Sandbox_Plane tables as a Composite_FK `(session_id, x_id)` referencing the parent's composite PK, so that SQLite rejects with `FOREIGN KEY constraint failed` any child row whose `(session_id, parent_id)` has no matching parent row.
3. THE Schema SHALL declare every Sandbox_Plane table with a composite PRIMARY KEY `(session_id, <entity>_id)` and every Workflow_Plane table with a `session_id` column that is `NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE` or that is a child of such a table.
4. WHEN the `demo_sessions` row for Session A is deleted or Session A is reset through `resetSession`, THE Schema SHALL cascade-delete only rows whose `session_id` equals A and SHALL leave every row of any other Session B byte-identical.
5. THE Schema SHALL enforce business-key uniqueness within a Session through `UNIQUE (session_id, phone)` on `wallet_accounts`, `UNIQUE (session_id, ref_idempotency_key)` on `ledger_entries`, and `UNIQUE(session_id, idempotency_key)` on `tasks`, `saga_steps` and `approvals`.
6. THE Schema SHALL define `audit_logs` with `session_id NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE`, `prev_hash TEXT NOT NULL`, `entry_hash TEXT NOT NULL`, `created_at TEXT NOT NULL` and the index `idx_audit_session_time ON audit_logs(session_id, created_at)`, so that each Session holds its own Audit_Chain.
7. THE Schema SHALL add `is_sensitive_flagged INTEGER NOT NULL DEFAULT 0` and `sensitive_flag_reason TEXT` (`'VIP' | 'UNDER_INVESTIGATION' | NULL`) columns to `wallet_accounts`, and SHALL document `FROZEN_ESTATE_HOLD` and `CLOSED_ESTATE_SETTLED` as valid `status` values.
8. THE Schema SHALL define a `merchants` table with columns `session_id` (`NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE`), `merchant_id` and `business_name`, and `PRIMARY KEY (session_id, merchant_id)`.
9. THE Schema SHALL define an `estate_obligations` table with columns `session_id`, `obligation_id`, `account_id`, `category`, `provider_name`, `amount_vnd INTEGER NOT NULL DEFAULT 0`, `has_debit_authorization INTEGER NOT NULL DEFAULT 0`, `status` and `note`, and `PRIMARY KEY (session_id, obligation_id)`.
10. THE Schema SHALL declare the `transactions_3way` merchant foreign key as `FOREIGN KEY (session_id, merchant_id) REFERENCES merchants(session_id, merchant_id) ON DELETE CASCADE`.
11. THE Schema SHALL contain no `CREATE TABLE` statement for `merchants_kyb`.
12. THE Schema SHALL keep the `demo_handoff_token` column and the `token_hash TEXT NOT NULL UNIQUE` column on `customer_handoffs`.
13. THE Schema SHALL be the only location of `CREATE TABLE` DDL in `src/server/db/*`, and THE Db_Client SHALL load it from the sibling `schema.sql` file.
14. WHEN `createTestDb()` is called, THE Db_Client SHALL return an in-memory (`:memory:`) database with the same pragmas and the full v1.3 Schema applied, including `merchants` and `estate_obligations`.
15. WHEN `closeDb()` is called, THE Db_Client SHALL run `PRAGMA wal_checkpoint(TRUNCATE)` and then close the database connection.

### Requirement 3: Repositories and atomic audit hash-chain (B1.2)

**User Story:** As a Risk Ops reviewer, I want every audit entry to form an unbroken per-session hash chain, so that I can prove no audit record was altered or forked while parallel tasks ran.

#### Acceptance Criteria

1. THE Session_Repository SHALL keep the signatures and behavior of `ensureSession`, `resetSession` (executed as an immediate transaction with an injected `seedFn`) and `purgeExpiredSessions` from v1.2.
2. THE Workflow_Repository SHALL keep the signatures and behavior of its v1.2 list/get helpers, including JSON parsing of JSON columns, with row shapes that match the v1.3 Shared_Contract interfaces.
3. WHEN `appendAuditLog` is called for a Session, THE Audit_Repository SHALL read the latest `entry_hash` for that `session_id` and insert the new row inside a single `db.transaction(...).immediate(...)` (`BEGIN IMMEDIATE`), setting `prev_hash` to `GENESIS_HASH` for the first entry and to the previous entry's `entry_hash` otherwise, so that concurrent appends to the same Session never produce two rows with the same `prev_hash`.
4. WHEN `verifyAuditChain` is called on an untampered Audit_Chain of N entries, THE Audit_Repository SHALL return `{ valid: true, count: N }`.
5. IF any `audit_logs` row of a Session has a `prev_hash` or `entry_hash` that does not match the recomputed chain, THEN THE Audit_Repository SHALL return a result with `valid: false` from `verifyAuditChain`.
6. THE Workflow_Repository SHALL store raw query results unmasked in `tasks.result_payload` together with `tasks.sensitivity_level` (`PUBLIC_OPS`, `PII_SENSITIVE` or `HIGH_RISK_ATO`), and SHALL perform no PII masking on write.

### Requirement 4: KYB removal

**User Story:** As a maintainer, I want every KYB remnant removed from the contract and schema, so that no code path or UI can still reach the retired Counter KYB playbook.

#### Acceptance Criteria

1. THE Shared_Contract SHALL export no identifier, enum literal, union member or object key that is a KYB_Remnant.
2. THE Shared_Contract SHALL export neither `MerchantKybRecord` nor `MerchantProvisionPayload`, and THE Schema SHALL contain no `merchants_kyb` table or reference.
3. THE UI_Fixtures SHALL contain no `COUNTER_KYB`, `P2_KYB` or `PLAYBOOK_4_KYB` literal.

### Requirement 5: Estate domain model

**User Story:** As an HTKH operator handling a deceased customer's wallet, I want the estate obligations, audit result and settlement payload modeled precisely, so that Phase 1 freezing and Phase 2 settlement work on well-defined data.

#### Acceptance Criteria

1. THE Shared_Contract SHALL restrict `EstateObligationCategory` to exactly `'PARTNER_LOAN' | 'AUTO_DEBIT_BANK' | 'RECURRING_SUBSCRIPTION' | 'PENDING_DISPUTE_FEE'` and `EstateObligationStatus` to exactly `'ACTIVE' | 'SUSPENDED_ESTATE' | 'HELD_FOR_DISPUTE' | 'DEDUCTED' | 'CANCELLED'`, so that any other literal is a compile-time type error.
2. THE Shared_Contract SHALL define `EstateObligation` with fields `session_id`, `obligation_id`, `account_id`, `category`, `provider_name`, `amount_vnd: number`, `has_debit_authorization: boolean`, `status` and `note: string | null`.
3. THE Shared_Contract SHALL define `EstateAuditResult` with fields `nationalIdOrCif`, `effectiveDate`, `walletBalanceVnd`, `savingsBalanceVnd`, `obligations: EstateObligation[]`, `postDateTransactions: PostDateTransaction[]` and `projectedNetEstateVnd`.
4. THE Shared_Contract SHALL define `EstateSettlementPayload` with fields `accountId`, `heirs: Array<{ fullName: string; nationalId: string; sharePercent: number }>`, `noticeStartDate` and `notarizedDate`.
5. THE Shared_Contract SHALL define `PostDateTransaction` with fields `txn_id`, `account_id`, `amount_vnd`, `direction: LedgerDirection` and `created_at`.
6. THE Shared_Contract SHALL define `Merchant` with exactly the fields `session_id`, `merchant_id` and `business_name`.
7. THE Schema SHALL declare `estate_obligations` with `FOREIGN KEY (session_id, account_id) REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE`.

### Requirement 6: Compiler determinism and safety

**User Story:** As a security reviewer, I want the AI-spec-to-FinQL compiler to be deterministic and fail-closed, so that a hallucinated or malicious spec can never produce an unexpected or mutating query.

#### Acceptance Criteria

1. WHEN the Compiler is called twice with the same valid FinQLQuerySpec of any of the 4 kinds, THE Compiler SHALL return byte-identical strings, and each string SHALL be accepted by the v1.3 FinQL lexer, parser and AST validator.
2. WHEN the Compiler is called, THE Compiler SHALL re-validate its input with `FinQLQuerySpecSchema.parse` before emitting any output.
3. IF the input to the Compiler is malformed or has an unknown `kind`, THEN THE Compiler SHALL throw a `ZodError` and emit no FinQL string.
4. WHEN the Compiler emits a string literal, THE Compiler SHALL remove every `"`, `\r`, `\n` and `;` character from the value through `quoteStringLiteral`.
5. THE Compiler SHALL emit clauses in a fixed order, preserve the input order of `includeFields`, and call neither `Date.now()` nor `Math.random()`.

### Requirement 7: Green gate and compile-only shims

**User Story:** As a team member on another lane, I want the build and tests to stay green when this contract lands, so that I can keep working while B1.3, B2, B3, B4 and FE-DOC implement the real estate behavior.

#### Acceptance Criteria

1. WHEN the B1.1 and B1.2 changes are complete, THE Green_Gate SHALL hold: `npm run typecheck` exits with code 0 and `npm test` exits with code 0.
2. THE Compile_Only_Shim set SHALL update each [BE]-owned caller listed in the design.md Error Handling table: `src/server/adapter/interface.ts`, `src/server/adapter/sandbox/sandbox-adapter.ts`, `src/server/adapter/sandbox/scenarios.ts`, `src/server/finql/executor.ts`, `src/server/finql/lexer.ts`, `src/server/finql/parser.ts`, `src/server/finql/validator.ts`, `src/server/engine/policy-engine.ts`, `src/server/engine/saga-orchestrator.ts`, `src/server/http/middleware/session-context.ts`, `src/server/http/routes/tickets.routes.ts`, `src/server/ai/providers/fallback.provider.ts`, `src/server/ai/vision-analyzer.ts` and `tests/finql-security.test.ts`.
3. THE Compile_Only_Shim set SHALL replace the KYB methods on `IFintechCoreAdapter` with the §6.2 estate signatures `auditEstateClaim`, `freezeEstateHoldAndSuspendAutoDebits`, `revertEstateHoldAndRestoreAutoDebits` and `settleEstateAndSoftClose`.
4. WHERE an estate adapter method is not yet implemented, THE Compile_Only_Shim set SHALL implement it in `sandbox-adapter.ts` as `throw new Error('NOT_IMPLEMENTED_B1_3')`.
5. THE Compile_Only_Shim set SHALL replace the `merchants_kyb` INSERT in `src/server/adapter/sandbox/seed-data.ts` with a `merchants` INSERT for `MRC-PHO-24`, so that seeding tests run against the v1.3 Schema.
6. THE Compile_Only_Shim set SHALL replace the `kyb-ghost-merchant` scenario in `scenarios.ts` with stub definitions for `estate-phase1-postmortem-fraud` and `estate-phase2-notarized-settle`.
7. THE Compile_Only_Shim set SHALL replace `src/client/components/case/playbooks/CounterKybView.tsx` with a minimal `EstateSettlementView` placeholder, switch `src/client/components/case/CaseDetailPane.tsx` to that view under `PLAYBOOK_4_ESTATE`, and replace the `kyb-ghost-merchant` button in `src/client/components/queue/ScenarioSimulatorBar.tsx` with one estate scenario button.
8. THE Compile_Only_Shim set SHALL modify no file under `src/client/*` other than `CounterKybView.tsx` (or its `EstateSettlementView` replacement), `CaseDetailPane.tsx` and `ScenarioSimulatorBar.tsx`.
9. THE Compile_Only_Shim set SHALL remove `'COUNTER_KYB'` from `VALID_STAFF_ROLES` in `session-context.ts` and SHALL use `PLAYBOOK_4_ESTATE`, `COUNTER_ESTATE`, `P2_ESTATE_SETTLEMENT` and `SUBMIT_TO_HQ_LEGAL` in the zod enums of `tickets.routes.ts`.
10. THE Compile_Only_Shim set SHALL defer real estate behavior to B1.3, B2, B3, B4 and FE-DOC, and SHALL add no estate business logic beyond what type-correctness and test execution require.
