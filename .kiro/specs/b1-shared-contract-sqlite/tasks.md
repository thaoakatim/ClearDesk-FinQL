# Implementation Plan: B1 Shared Contract & SQLite Store (v1.2 → v1.3)

## Overview

Work goes contract first, then schema, then shims, then the green gate. The shared types in `src/shared/types/*` change first because every other layer compiles against them. The FinQL spec and compiler come next, then the UI fixtures, which must type-check against the new types. `src/server/db/schema.sql` is then upgraded (new `merchants` and `estate_obligations` tables, `merchants_kyb` dropped), and the db client and repositories are re-verified. Removing the KYB contract breaks the existing callers listed in design.md's Error Handling table, so compile-only shims follow: first server/tests, then exactly 3 client files. `npm run typecheck` is expected to fail between task 1 and the end of task 8. The Green_Gate (`npm run typecheck && npm test && npm run lint`, plus a KYB_Remnant grep) is first enforced at the task 9 checkpoint. Optional tests (`*`) sit next to the code they cover. Property tests need `fast-check`, which is not installed yet.

## Tasks

- [x] 1. Upgrade shared types to v1.3 (B1.1)
  - [x] 1.1 Update `src/shared/types/rbac.ts` to the 3-actor model
    - Change `StaffRole` to exactly `'CSKH_TIER1' | 'RISK_OPS_TIER2'`; keep `ActorRole = StaffRole | 'CUSTOMER_HANDOFF'`, `SensitivityLevel` and the `PiiMaskConfig` shape unchanged
    - Delete the `COUNTER_KYB` entry from `RBAC_PII_POLICY` (leaving exactly 3 keys: `CSKH_TIER1`, `RISK_OPS_TIER2`, `CUSTOMER_HANDOFF`)
    - Delete the `COUNTER_KYB` entry ("Chuyên viên Quầy KYB") from `ROLE_LABELS` (leaving exactly 2 keys)
    - _Requirements: 1.1, 4.1_
  - [x] 1.2 Update `src/shared/types/fintech.ts` with the estate and sensitive-account model
    - Extend `WalletAccountStatus` with `'FROZEN_ESTATE_HOLD' | 'CLOSED_ESTATE_SETTLED'`; keep all existing literals including `FROZEN_OUTBOUND`
    - Add `is_sensitive_flagged: boolean` and `sensitive_flag_reason: 'VIP' | 'UNDER_INVESTIGATION' | null` to `WalletAccount`
    - Add `EstateObligationCategory` (`'PARTNER_LOAN' | 'AUTO_DEBIT_BANK' | 'RECURRING_SUBSCRIPTION' | 'PENDING_DISPUTE_FEE'`) and `EstateObligationStatus` (`'ACTIVE' | 'SUSPENDED_ESTATE' | 'HELD_FOR_DISPUTE' | 'DEDUCTED' | 'CANCELLED'`)
    - Add interfaces `EstateObligation` (`session_id`, `obligation_id`, `account_id`, `category`, `provider_name`, `amount_vnd: number`, `has_debit_authorization: boolean`, `status`, `note: string | null`), `Merchant` (`session_id`, `merchant_id`, `business_name` only), `PostDateTransaction` (`txn_id`, `account_id`, `amount_vnd`, `direction: LedgerDirection`, `created_at`), `EstateAuditResult` and `EstateSettlementPayload`, using the exact shapes in design.md Component 2
    - Delete `MerchantKybRecord` and `MerchantProvisionPayload` (including the `assignSoundbox` field)
    - Keep `Transaction3WayResult` with its `{ reconciliationStatus: 'NOT_FOUND_IN_LEDGER'; txn_id }` variant byte-identical
    - _Requirements: 1.2, 1.10, 4.1, 4.2, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_
  - [x] 1.3 Write property test for estate obligation domains
    - **Property 5: Estate obligation category and status domains are closed**
    - **Validates: Requirements 1.2, 5.1**
    - Add `fast-check` as a devDependency if it is not already present (`npm install -D fast-check`)
    - In `tests/shared-contract.test.ts`, add type-level assertions with `// @ts-expect-error` for an out-of-domain `category` and `status` literal. `tests/` is included in `tsconfig.server.json`, so `npm run typecheck` enforces them.
    - Add a `fast-check` property (≥100 runs, tagged `Feature: b1-shared-contract-sqlite, Property 5`) that generates `EstateObligation` values from `fc.constantFrom` over the 4 categories and 5 statuses and asserts they stay in a closed runtime list exported from the test helper
  - [x] 1.4 Update `src/shared/types/workflow.ts` enums, approval decision and `HtkhEstateAdvisory`
    - `PlaybookType`: replace `'PLAYBOOK_4_KYB'` with `'PLAYBOOK_4_ESTATE'`; `TicketSeverity`: replace `'P2_KYB'` with `'P2_ESTATE_SETTLEMENT'`; `TicketChannel`: replace `'COUNTER_KYB'` with `'COUNTER_ESTATE'`; keep the PB1–PB3 literals unchanged
    - Keep `TaskType` exactly `'FINQL_QUERY' | 'VISION_FORENSICS' | 'POLICY_EVAL' | 'SAGA_STEP' | 'CUSTOMER_HANDOFF_WAIT' | 'SAGA_COMPENSATE' | 'COPILOT_SYNTHESIS'`
    - Widen `Approval.decision` to `'APPROVED' | 'REJECTED' | 'ESCALATE_TO_RISK' | 'SUBMIT_TO_HQ_LEGAL'`
    - Keep `trigger_source` and `AuditLog.action` as free-text `string`; update their doc comments to list `ESTATE_INTAKE`, `SOC_INSIDER_THREAT_ALERT` and `POST_MORTEM_DRAINING_ALERT`
    - Add exported `HtkhEstateAdvisory` with exactly 3 blocks: `internalUrgentAlert` (`postMortemDrainingDetected`, `autoDebitCountPending`, `headline`), `assetAndObligationTable` (`walletBalanceVnd`, `savingsBalanceVnd`, `obligationGroups: Array<{ category: EstateObligationCategory; totalVnd: number; itemCount: number }>`, `projectedNetEstateVnd`), `familyCondolenceDraft` (`greeting`, `body`, `nextSteps: string[]`, `aiMode: AiMode`). Use `import type { EstateObligationCategory } from './fintech'`.
    - _Requirements: 1.8, 1.12, 1.13, 1.14, 1.17, 4.1_
  - [x] 1.5 Update `src/shared/types/api.ts`
    - Replace `'kyb-ghost-merchant'` in `ScenarioId` with `'estate-phase1-postmortem-fraud' | 'estate-phase2-notarized-settle'` (8 members total, as listed in Requirement 1.11)
    - Widen `ApproveRunRequest.decision` to include `'SUBMIT_TO_HQ_LEGAL'`
    - Leave `SseEvent`, `RunDetailResponse` and `HealthResponse` unchanged
    - _Requirements: 1.11, 1.12_
  - [x] 1.6 Confirm the `src/shared/types/index.ts` barrel and shared purity
    - Keep the 4 `export * from './rbac' | './fintech' | './workflow' | './api'` lines unchanged; confirm `Merchant`, `EstateObligation*`, `EstateAuditResult`, `EstateSettlementPayload`, `PostDateTransaction` and `HtkhEstateAdvisory` are reachable via `@shared/types`
    - Confirm no file under `src/shared/*` imports `node:*`, `@server/*` or `@client/*`, and that `zod` is the only runtime import
    - _Requirements: 1.16_

- [x] 2. Upgrade FinQL spec and compiler (B1.1)
  - [x] 2.1 Update `src/shared/finql/spec.ts`
    - Add `EstateIncludeFieldSchema = z.enum(['WALLET.balance', 'SAVINGS.balance', 'PARTNER_LOANS.debt', 'AUTO_DEBITS.active', 'RECURRING_BILLS.active', 'PENDING_DISPUTES.hold', 'POST_DATE_TXN.list'])`
    - Add `AuditEstateClaimSpecSchema` with `kind: z.literal('AUDIT_ESTATE_CLAIM')`, `nationalIdOrCif: z.string().min(1).max(80)`, `effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)`, `includeFields: z.array(EstateIncludeFieldSchema).default([])`
    - Delete `VerifyMerchantKybSpecSchema`, then swap `AuditEstateClaimSpecSchema` into `FinQLQuerySpecSchema = z.discriminatedUnion('kind', [...])` so the union has exactly 4 variants
    - _Requirements: 1.4, 1.6, 1.15, 1.16, 6.3_
  - [x] 2.2 Update `src/shared/finql/compiler.ts`
    - Replace the `case 'VERIFY_MERCHANT_KYB'` branch (which emits `VERIFY MERCHANT_KYB …`) with `case 'AUDIT_ESTATE_CLAIM'` emitting `AUDIT ESTATE_CLAIM FOR ${quoteStringLiteral(nationalIdOrCif)} EFFECTIVE_DATE ${quoteStringLiteral(effectiveDate)}` plus ` INCLUDE (${includeFields.join(', ')})` only when `includeFields` is non-empty
    - Keep `const spec = FinQLQuerySpecSchema.parse(inputSpec)` as the first statement, and keep `quoteStringLiteral` (strips `"`, `\r`, `\n`, `;`) as the only string-literal emitter
    - Add a `default:` branch with a `const _exhaustive: never = spec` guard so a missing `kind` case is a compile error
    - Do not use `Date.now()`, `Math.random()` or object key iteration; preserve `includeFields` input order
    - _Requirements: 1.5, 1.6, 6.1, 6.2, 6.3, 6.4, 6.5_
  - [x] 2.3 Write unit tests for the spec schema and compiler
    - In `tests/shared-contract.test.ts`, assert the exact compiled string for one spec of each of the 4 kinds, including `AUDIT_ESTATE_CLAIM` with and without `includeFields`
    - Assert `FinQLQuerySpecSchema.parse` throws `ZodError` for an estate spec with `effectiveDate: '15/01/2026'`, and that `compileSpecToFinQL` throws `ZodError` for an unknown `kind` (e.g. `'VERIFY_MERCHANT_KYB'`)
    - Assert `"`, `\r`, `\n` and `;` in `nationalIdOrCif` are stripped from the output
    - _Requirements: 1.5, 1.15, 6.2, 6.3, 6.4_

- [x] 3. Upgrade UI fixtures (B1.1)
  - [x] 3.1 Replace the PB4 mock ticket in `src/shared/mocks/ui-fixtures.ts`
    - Replace the KYB ticket `TKT-PB4-004` (`COUNTER_KYB` / `P2_KYB` / `PLAYBOOK_4_KYB`, `subject_ref_id: 'MRC-GHOST-401'`, QR/Soundbox title) with `ticket_id: 'TKT-PB4-004'`, `channel: 'COUNTER_ESTATE'`, `severity: 'P2_ESTATE_SETTLEMENT'`, `playbook_type: 'PLAYBOOK_4_ESTATE'`, `status: 'WAITING_HUMAN'`, `subject_ref_id: 'CIF-ESTATE-001'`, title `'Thừa kế Tài sản Ví — Giấy chứng tử & 4 nhóm nghĩa vụ MoMo'`, `decision_brief_json: null`
    - Keep the PB1–PB3 tickets and `MOCK_RUN_DETAILS` unchanged apart from any type fixes the new contract forces
    - _Requirements: 1.3, 1.7, 4.3_
  - [x] 3.2 Add the `HtkhEstateAdvisory` fixture
    - Export `MOCK_HTKH_ESTATE_ADVISORY: HtkhEstateAdvisory` in `src/shared/mocks/ui-fixtures.ts` with all 3 blocks filled
    - `assetAndObligationTable.obligationGroups` must contain exactly one entry for each of `PARTNER_LOAN`, `AUTO_DEBIT_BANK`, `RECURRING_SUBSCRIPTION` and `PENDING_DISPUTE_FEE`, with at least one group at `itemCount: 0`
    - Use `aiMode: 'fallback'` and no real PII in the condolence draft
    - _Requirements: 1.7, 1.9_
  - [x] 3.3 Write property test for UI fixtures
    - **Property 6: UI fixtures satisfy the contract**
    - **Validates: Requirements 1.3, 1.7**
    - In `tests/shared-contract.test.ts`, use `satisfies Ticket[]` / `satisfies HtkhEstateAdvisory` checks plus a `fast-check` property (≥100 runs) that picks random fixtures from `MOCK_TICKETS` and asserts `JSON.stringify(fixture)` has no KYB_Remnant match, and that the PB4 ticket uses `PLAYBOOK_4_ESTATE` / `P2_ESTATE_SETTLEMENT` / `COUNTER_ESTATE`
    - Assert the 4 `obligationGroups` categories form exactly the `EstateObligationCategory` set

- [x] 4. Upgrade SQLite schema and re-verify db layer (B1.2)
  - [x] 4.1 Update `wallet_accounts` in `src/server/db/schema.sql`
    - Add `is_sensitive_flagged INTEGER NOT NULL DEFAULT 0` and `sensitive_flag_reason TEXT` (comment: `'VIP' | 'UNDER_INVESTIGATION' | NULL`) inline in the `CREATE TABLE`
    - Add a comment on `status` listing `ACTIVE`, `LOCKED_FOR_MIGRATION`, `PENDING_PHONE_BINDING`, `CLOSED_CONSOLIDATED`, `FROZEN_OUTBOUND`, `FROZEN_ESTATE_HOLD`, `CLOSED_ESTATE_SETTLED`
    - Keep `PRIMARY KEY (session_id, account_id)`, `UNIQUE (session_id, phone)` and the composite FK to `master_cifs`
    - _Requirements: 2.3, 2.5, 2.7_
  - [x] 4.2 Replace `merchants_kyb` with `merchants` and add `estate_obligations`
    - Delete the `CREATE TABLE IF NOT EXISTS merchants_kyb` block entirely
    - Add `merchants` (`session_id TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE`, `merchant_id TEXT NOT NULL`, `business_name TEXT NOT NULL`, `PRIMARY KEY (session_id, merchant_id)`) before `transactions_3way`
    - Retarget the `transactions_3way` merchant FK to `FOREIGN KEY (session_id, merchant_id) REFERENCES merchants(session_id, merchant_id) ON DELETE CASCADE`
    - Add `estate_obligations` after `wallet_accounts` with columns `session_id`, `obligation_id`, `account_id`, `category`, `provider_name`, `amount_vnd INTEGER NOT NULL DEFAULT 0`, `has_debit_authorization INTEGER NOT NULL DEFAULT 0`, `status`, `note`, `PRIMARY KEY (session_id, obligation_id)`, and `FOREIGN KEY (session_id, account_id) REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE`. Add comments listing the 4 categories and 5 statuses.
    - _Requirements: 2.2, 2.3, 2.8, 2.9, 2.10, 2.11, 4.2, 5.7_
  - [x] 4.3 Align Workflow_Plane comments and confirm invariants in `schema.sql`
    - Update `tickets`/`runs`/`approvals` column comments to v1.3 literals (`PLAYBOOK_4_ESTATE`, `COUNTER_ESTATE`, `P2_ESTATE_SETTLEMENT`, `SUBMIT_TO_HQ_LEGAL`, `ESTATE_INTAKE`), with no constraint changes
    - Confirm, without changing them: `customer_handoffs.token_hash TEXT NOT NULL UNIQUE` and `demo_handoff_token TEXT`; `audit_logs` `session_id … ON DELETE CASCADE`, `prev_hash`/`entry_hash`/`created_at TEXT NOT NULL` and `idx_audit_session_time`; the `UNIQUE(session_id, idempotency_key)` constraints on `tasks`, `saga_steps` and `approvals`; and `UNIQUE (session_id, ref_idempotency_key)` on `ledger_entries`
    - Confirm every Sandbox_Plane FK is a Composite_FK `(session_id, x_id)` and that `schema.sql` holds the only `CREATE TABLE` DDL under `src/server/db/*`
    - _Requirements: 2.3, 2.5, 2.6, 2.12, 2.13_
  - [x] 4.4 Re-verify `client.ts` and the 3 repositories against the new schema
    - `src/server/db/client.ts`: confirm `applyPragmas` sets `journal_mode = WAL`, `busy_timeout = 5000` and `foreign_keys = ON` before `db.exec(loadSchemaSql())`, and that `loadSchemaSql` reads the sibling `./schema.sql`. Confirm `createTestDb()` uses `:memory:` and `closeDb()` runs `wal_checkpoint(TRUNCATE)` then `close()`. No edit expected.
    - `repositories/session.repo.ts`: `resetSession` deletes only the `demo_sessions` row and relies on `ON DELETE CASCADE` (no per-table list naming `merchants_kyb`), inside `tx.immediate` with an injected `seedFn`. No edit expected.
    - `repositories/workflow.repo.ts`: confirm the row mappers still match the v1.3 `Ticket`/`Run`/`Task`/`SagaStep`/`Approval`/`CustomerHandoff` shapes, and that `result_payload` is stored raw with `sensitivity_level` and no masking. No edit expected.
    - `repositories/audit.repo.ts`: confirm `appendAuditLog` reads the latest `entry_hash` for the session and inserts inside `db.transaction(...).immediate(...)` using `GENESIS_HASH` for the first row, and that `verifyAuditChain` returns `{ valid, count }`. No edit expected.
    - Edit a file only if `npm run typecheck` reports a shape mismatch from task 1. The only `merchants_kyb` references outside `schema.sql` are in `sandbox-adapter.ts` and `seed-data.ts`, which task 5 shims.
    - _Requirements: 2.1, 2.4, 2.13, 2.14, 2.15, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
  - [x] 4.5 Write unit tests for the v1.3 schema
    - In `tests/sqlite-isolation-audit.test.ts` (new `it` blocks), use `createTestDb()` plus an inline minimal `seedFn` (one `master_cifs`, one `wallet_accounts`, one `merchants` row)
    - Assert that inserting an `estate_obligations` row with a non-existent `(session_id, account_id)` throws `FOREIGN KEY constraint failed`
    - Assert `sqlite_master` contains `merchants` and `estate_obligations` and no `merchants_kyb`, and that `wallet_accounts` has `is_sensitive_flagged` defaulting to 0
    - _Requirements: 2.2, 2.7, 2.8, 2.9, 2.11, 2.14, 5.7_
  - [x] 4.6 Write property test for composite-FK session isolation
    - **Property 2: Composite-FK session isolation**
    - **Validates: Requirements 2.2, 2.4**
    - Using `fast-check` (≥100 runs) and an inline seedFn that writes generated `wallet_accounts`/`estate_obligations`/`merchants` rows, seed sessions A and B identically, mutate A, `resetSession(A)` or delete A's `demo_sessions` row, and assert every B row is unchanged (compare `SELECT *` snapshots)
    - Generate random orphan child rows and assert each insert is rejected
  - [x] 4.7 Write property test for the per-session audit hash-chain
    - **Property 3: Per-session audit hash-chain is linear under concurrent appends**
    - **Validates: Requirements 2.6, 3.3**
    - Using `fast-check` (≥100 runs) and a no-op seedFn, append N random entries interleaved across 1–3 sessions. Assert `entry[0].prev_hash === GENESIS_HASH`, `entry[i].prev_hash === entry[i-1].entry_hash` per session, no duplicate `prev_hash` within a session, and `verifyAuditChain` returns `{ valid: true, count: N }`.
    - Tamper one row's `entry_hash` and assert `valid: false`

- [x] 5. Compile-only shims: adapter and sandbox seed (server)
  - [x] 5.1 Replace KYB methods on `src/server/adapter/interface.ts`
    - Remove the `MerchantKybRecord`/`MerchantProvisionPayload` imports and the `getMerchantKybRecord` and `provisionMerchantAndDevices` methods
    - Add the architecture.md §6.2 signatures: `auditEstateClaim(nationalIdOrCif: string, effectiveDate: string): Promise<EstateAuditResult>`; `freezeEstateHoldAndSuspendAutoDebits(accountId, idempotencyKey): Promise<{ suspendedCount: number; heldObligationsCount: number }>`; `revertEstateHoldAndRestoreAutoDebits(accountId, idempotencyKey): Promise<void>`; `settleEstateAndSoftClose(payload: EstateSettlementPayload, idempotencyKey): Promise<{ netPayoutVnd: number; deductedDebtVnd: number; cancelledLinksCount: number }>`
    - _Requirements: 7.2, 7.3_
  - [x] 5.2 Shim `src/server/adapter/sandbox/sandbox-adapter.ts`
    - Remove `getMerchantKybRecord` (the `SELECT * FROM merchants_kyb` query), `provisionMerchantAndDevices` (the `UPDATE merchants_kyb` query and the Soundbox serial), and the `MerchantKybRecord` import
    - Implement the 4 estate methods as `throw new Error('NOT_IMPLEMENTED_B1_3')`, with `void` on unused params to satisfy lint
    - Leave every other method, including `freezeAccountsEmergency`/`FROZEN_OUTBOUND`, unchanged
    - _Requirements: 7.2, 7.4, 7.10_
  - [x] 5.3 Shim `src/server/adapter/sandbox/seed-data.ts` (runtime-critical for `npm test`)
    - Replace the "5. Merchants KYB" `INSERT INTO merchants_kyb` block (3 rows with Soundbox/KYB columns) with a single `INSERT INTO merchants (session_id, merchant_id, business_name) VALUES (?, ?, ?)` for `MRC-PHO-24` / `'Quán Phở 24'`, so the later `transactions_3way` insert referencing `MRC-PHO-24` satisfies the new FK
    - Do not seed `estate_obligations` or estate accounts (B1.3 owns that)
    - _Requirements: 7.5, 7.10_
  - [x] 5.4 Shim `src/server/adapter/sandbox/scenarios.ts`
    - Replace the `'kyb-ghost-merchant'` entry in `SCENARIO_DEFINITIONS: Record<ScenarioId, ScenarioDefinition>` with stub entries for `'estate-phase1-postmortem-fraud'` and `'estate-phase2-notarized-settle'`, using `playbook: 'PLAYBOOK_4_ESTATE'`, `channel: 'COUNTER_ESTATE'`, `severity: 'P2_ESTATE_SETTLEMENT'` and `subjectRefId: 'CIF-ESTATE-001'`
    - Point `sampleAssetRef` away from `/samples/kyb-storefront.png`, or omit it if the field is optional. Add no estate data logic.
    - _Requirements: 1.11, 7.2, 7.6, 7.10_

- [x] 6. Compile-only shims: FinQL engine and its test (server/tests)
  - [x] 6.1 Swap the 4th verb in `src/server/finql/lexer.ts`, `parser.ts` and `validator.ts`
    - `lexer.ts`: replace keywords `'VERIFY'`, `'MERCHANT_KYB'`, `'CROSS_CHECK'` and `'FLAG'`/`'IF'` (only if no other verb uses them) with `'AUDIT'`, `'ESTATE_CLAIM'`, `'FOR'`, `'EFFECTIVE_DATE'`; keep `'INCLUDE'`
    - `parser.ts`: replace the `VERIFY_MERCHANT_KYB` AST variant with `{ kind: 'AUDIT_ESTATE_CLAIM'; nationalIdOrCif: string; effectiveDate: string; includeFields: string[] }`. Replace `parseVerifyKybQuery` with `parseAuditEstateQuery` following the §3.1 `AuditEstateQuery` EBNF. Dispatch `case 'AUDIT'` instead of `case 'VERIFY'`, and update the "Only Read-Only FinQL verbs (…)" message.
    - `validator.ts`: replace `case 'VERIFY_MERCHANT_KYB'` with `case 'AUDIT_ESTATE_CLAIM'` that only checks `includeFields` are in the 7 `EstateIncludeFieldSchema` values. Leave the NĐ 13/2023 guard to B2.
    - _Requirements: 1.5, 7.2, 7.10_
  - [x] 6.2 Shim `src/server/finql/executor.ts`
    - Replace `case 'VERIFY_MERCHANT_KYB'` (calling `adapter.getMerchantKybRecord`) with `case 'AUDIT_ESTATE_CLAIM'` calling `adapter.auditEstateClaim(ast.nationalIdOrCif, ast.effectiveDate)`, which throws `NOT_IMPLEMENTED_B1_3` until B1.3
    - _Requirements: 7.2, 7.10_
  - [x] 6.3 Update `tests/finql-security.test.ts`
    - In "compiles all 4 FinQLQuerySpec variants cleanly and passes parser + validator", replace the `VERIFY_MERCHANT_KYB` spec (`MRC-GHOST-401`) with `{ kind: 'AUDIT_ESTATE_CLAIM', nationalIdOrCif: 'CIF-ESTATE-001', effectiveDate: '2026-01-15', includeFields: ['WALLET.balance', 'PARTNER_LOANS.debt', 'POST_DATE_TXN.list'] }`
    - _Requirements: 6.1, 7.2_
  - [x] 6.4 Write property test for compiler parseability and determinism
    - **Property 1: Compiler output is parseable under the EBNF and deterministic**
    - **Validates: Requirements 1.4, 1.5, 6.1**
    - In `tests/shared-contract.test.ts`, write `fast-check` arbitraries (≥100 runs) for all 4 `kind`s, including `AUDIT_ESTATE_CLAIM` with random `YYYY-MM-DD` dates, random `includeFields` subsets/orders and IDs containing `"`, `;`, `\r`, `\n`
    - Assert `compileSpecToFinQL(spec) === compileSpecToFinQL(spec)`, and that `validateFinQLAst(parseFinQL(out))` does not throw
    - Placed here rather than after task 2 because it needs the lexer/parser shim from 6.1

- [x] 7. Compile-only shims: engine, HTTP and AI (server)
  - [x] 7.1 Shim `src/server/engine/policy-engine.ts` and `saga-orchestrator.ts`
    - `policy-engine.ts`: remove the `MerchantKybRecord` import and the `shared_device_accounts > 3` ghost-merchant tail. Replace it with a `PLAYBOOK_4_ESTATE` default returning `tier: 'HUMAN_APPROVAL_REQUIRED'`, `allowedToExecute: true`, `blockers: []`, a placeholder `deterministicRules` entry and an estate `recommendedAction`. No legal rules (B3 owns them).
    - `saga-orchestrator.ts`: replace `case 'PLAYBOOK_4_KYB'` → `PROVISION_MERCHANT_DEVICES` with `case 'PLAYBOOK_4_ESTATE'` returning one placeholder step (e.g. `{ stepIndex: 1, actionName: 'ESTATE_PHASE1_FREEZE_HOLD', compensateAction: 'REVERT_ESTATE_HOLD' }`). Keep the switch exhaustive.
    - _Requirements: 7.2, 7.10_
  - [x] 7.2 Shim `src/server/http/middleware/session-context.ts` and `src/server/http/routes/tickets.routes.ts`
    - `session-context.ts`: set `VALID_STAFF_ROLES = new Set<StaffRole>(['CSKH_TIER1', 'RISK_OPS_TIER2'])`
    - `tickets.routes.ts`: in the zod enums, swap `'PLAYBOOK_4_KYB'` → `'PLAYBOOK_4_ESTATE'`, `'COUNTER_KYB'` → `'COUNTER_ESTATE'` and `'P2_KYB'` → `'P2_ESTATE_SETTLEMENT'`, and widen the approve `decision` enum to `['APPROVED', 'REJECTED', 'ESCALATE_TO_RISK', 'SUBMIT_TO_HQ_LEGAL']`
    - _Requirements: 1.12, 1.13, 7.2, 7.9_
  - [x] 7.3 Shim `src/server/ai/providers/fallback.provider.ts` and `src/server/ai/vision-analyzer.ts`
    - `fallback.provider.ts` (`generateStructured` path): replace the `kyb`/`mrc-`/`quầy` branch returning `VERIFY_MERCHANT_KYB` with an estate branch (e.g. matching `estate`, `thừa kế`, `chứng tử`, `CIF-ESTATE-`) that returns `{ kind: 'AUDIT_ESTATE_CLAIM', nationalIdOrCif: <matched or 'CIF-ESTATE-001'>, effectiveDate: '2026-01-15', includeFields: [...] }`
    - `fallback.provider.ts` (`analyzeImage`): replace the `kyb` prompt branch with an estate-document OCR fallback (no real PII)
    - `vision-analyzer.ts`: reword the default `hintPrompt` to an estate OCR hint (death certificate / heir documents). `analyzeKybDocuments`/`KybVisionResult` have no callers, so they may be renamed to estate equivalents; add no new behavior.
    - _Requirements: 7.2, 7.10_

- [x] 8. Compile-only shims: client (exactly 3 files)
  - [x] 8.1 Replace `CounterKybView.tsx` with an `EstateSettlementView` placeholder
    - Create `src/client/components/case/playbooks/EstateSettlementView.tsx` exporting `EstateSettlementView({ detail }: { detail: RunDetailResponse })`, which renders a minimal placeholder card (title plus the run's status) with no `MerchantKybRecord` and no `/samples/kyb-*` images
    - Delete `src/client/components/case/playbooks/CounterKybView.tsx`
    - _Requirements: 7.7, 7.8_
  - [x] 8.2 Update `src/client/components/case/CaseDetailPane.tsx`
    - Swap `import { CounterKybView } from './playbooks/CounterKybView'` to `import { EstateSettlementView } from './playbooks/EstateSettlementView'`, and the branch `run.playbook_type === 'PLAYBOOK_4_KYB'` to `'PLAYBOOK_4_ESTATE'` rendering `<EstateSettlementView detail={activeRunDetail} />`
    - _Requirements: 7.7, 7.8_
  - [x] 8.3 Update `src/client/components/queue/ScenarioSimulatorBar.tsx`
    - Replace `{ id: 'kyb-ghost-merchant', label: 'PB4: KYB Ma' }` in `SCENARIOS` with one estate button, e.g. `{ id: 'estate-phase1-postmortem-fraud', label: 'PB4: Thừa kế Phase 1' }`
    - Touch no other file under `src/client/*`
    - _Requirements: 7.7, 7.8_

- [x] 9. Checkpoint - Ensure typecheck, tests and lint pass with no KYB remnants
  - Run `npm run typecheck && npm test && npm run lint`, ensure all pass, ask the user if questions arise.
  - Run `grep -rniE "KYB|COUNTER_KYB|MERCHANT_KYB|VERIFY_MERCHANT_KYB|Soundbox|merchants_kyb|kyb-ghost" src/shared src/server/db/schema.sql` and confirm it returns no matches.
  - Run `git diff --name-only -- src/client` and confirm only `CaseDetailPane.tsx`, `ScenarioSimulatorBar.tsx`, `CounterKybView.tsx` (deleted) and `EstateSettlementView.tsx` (new) appear.
  - [x] 9.1 Write property test for KYB removal from the shared contract
    - **Property 4: No KYB identifier survives in the exported shared contract**
    - **Validates: Requirements 1.1, 1.6, 4.1, 4.2**
    - In `tests/shared-contract.test.ts`, read every `.ts` file under `src/shared/` plus `src/server/db/schema.sql` via `node:fs` and assert no KYB_Remnant regex match
    - Use `fast-check` to sample exported runtime values (`Object.keys(RBAC_PII_POLICY)`, `Object.keys(ROLE_LABELS)`, `FinQLQuerySpecSchema.options` discriminators, `EstateIncludeFieldSchema.options`, `MOCK_TICKETS`) and assert none match the regex

- [x] 10. Final checkpoint - Ensure all tests pass
  - Run `npm run typecheck && npm test && npm run lint`, ensure all tests (including any optional tests written) pass, ask the user if questions arise.

## Task Dependency Graph

Each wave lists sub-tasks that can run in parallel once all earlier waves are done. Group order is 1 → 2/3/4 → 5 → 6 → 7 → 8 → 9 → 10.

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.5"] },
    { "id": 1, "tasks": ["1.3", "1.4"] },
    { "id": 2, "tasks": ["1.6", "2.1", "4.1"] },
    { "id": 3, "tasks": ["2.2", "4.2", "3.1"] },
    { "id": 4, "tasks": ["2.3", "3.2", "4.3"] },
    { "id": 5, "tasks": ["3.3", "4.4"] },
    { "id": 6, "tasks": ["4.5", "4.6", "4.7", "5.1"] },
    { "id": 7, "tasks": ["5.2", "5.3", "5.4", "6.1"] },
    { "id": 8, "tasks": ["6.2", "6.3", "7.1", "7.2", "7.3", "8.1"] },
    { "id": 9, "tasks": ["6.4", "8.2", "8.3"] },
    { "id": 10, "tasks": ["9.1"] },
    { "id": 11, "tasks": ["10"] }
  ]
}
```

## Notes

- Tasks marked `*` are optional. B1.4 owns the full isolation/audit property suite; tasks 1.3, 3.3, 4.6, 4.7, 6.4 and 9.1 specify Properties 5, 6, 2, 3, 1 and 4 from design.md so B1.4 can adopt them directly.
- `fast-check` is not in `package.json`. The first optional property task executed must add it with `npm install -D fast-check`. This is the only dependency change, and it is dev-only.
- `npm run typecheck` (`tsc -p tsconfig.client.json` then `tsconfig.server.json`, which includes `tests/`) fails between task 1 and the end of task 8, because the contract change breaks the shim files. To check progress mid-way, run `npx tsc -p tsconfig.server.json --noEmit` and confirm every remaining error is in a file still waiting for its shim.
- `seed-data.ts` (task 5.3) is the only runtime breakage. Without it, every test that calls `seedSandboxForSession` fails with `no such table: merchants_kyb`. Tasks 4.5–4.7 use inline seed functions so they do not depend on it.
- Shims add no estate business logic. The real behavior belongs to other batches: adapter methods, seed data and the 8 scenarios to B1.3; the NĐ 13/2023 guard and executor mapping to B2; the policy rules `ERR_LEGAL_NOTICE_UNDER_15D`, `ERR_LEGAL_SHARE_MISMATCH` and `ERR_PENDING_DISPUTE_HOLD` to B3; the estate saga steps and mask serializers to B4; and the full `EstateSettlementView` to FE-DOC.
- `public/samples/kyb-*.png` assets are outside the grep scope and are not touched by this plan.
