# Design Document: B1 Shared Contract & SQLite Store (v1.2 → v1.3 Delta)

## Overview

This feature upgrades the ClearDesk FinQL **shared contract layer** (`src/shared/*`) and the
**SQLite workflow/sandbox store** (`src/server/db/*`) from their existing v1.2 content to v1.3.
The v1.2 Playbook 4 was "Counter KYB / Merchant onboarding"; v1.3 replaces it with
**Legal-Compliant 2-Phase Digital Estate Settlement** (Thừa kế Tài sản Ví điện tử). This is a
**delta/upgrade of files that already exist** (≈1,700 lines across 12 files), not greenfield work:
the goal is to retire every KYB/Counter/Soundbox remnant, introduce the Estate and sensitive-account
model, and keep `npm run typecheck && npm test` green by shimming the [BE]-owned callers that the
contract change breaks.

Scope is **B1.1** (shared types, FinQL spec+compiler, UI fixtures) and **B1.2** (schema.sql, db client,
session/workflow/audit repos). The sandbox adapter and 8 scenarios (B1.3), the FinQL engine + NĐ 13/2023
guard (B2), the AI/policy layer (B3), the worker/saga/routes (B4), and the isolation/audit test suite
(B1.4) are **out of scope**; this design only notes the interfaces they depend on and provides
compile-only shims so the batch gate stays green at push time.

**Sources of truth:** `docs/architecture.md` v1.3 (§3.1 EBNF, §3.2 `FinQLQuerySpec`, §3.3 Mask-on-Read +
NĐ 13/2023, §4.1–4.4 schema/ERD, §6.2 `IFintechCoreAdapter`), `docs/vision-scope.md` v1.3 (§3.1 roles,
§3.4 `task_type`), `docs/DOCS_UPDATE_V1.3.md` (the authoritative v1.2→v1.3 patch list), `AGENTS.md`, and
`.kiro/steering/architecture-invariants.md`.

---

## Architecture

### Bounded contexts touched

```mermaid
graph TD
    subgraph SHARED["src/shared/* (importable by BOTH client & server — pure, no Node APIs)"]
        RBAC["types/rbac.ts<br/>StaffRole, ActorRole, SensitivityLevel, RBAC_PII_POLICY, ROLE_LABELS"]
        FIN["types/fintech.ts<br/>wallet/ledger/estate models"]
        WF["types/workflow.ts<br/>Ticket/Run/Task/Saga/Approval/Handoff/Audit enums"]
        API["types/api.ts<br/>ScenarioId, requests, SseEvent, RunDetailResponse"]
        IDX["types/index.ts (barrel)"]
        SPEC["finql/spec.ts (zod FinQLQuerySpec)"]
        COMP["finql/compiler.ts (compileSpecToFinQL)"]
        MOCK["mocks/ui-fixtures.ts"]
    end

    subgraph DB["src/server/db/* (Node-only, server lane)"]
        SCHEMA["schema.sql (WAL, composite FKs)"]
        CLIENT["client.ts (initDb/createTestDb/closeDb)"]
        SREPO["repositories/session.repo.ts"]
        WREPO["repositories/workflow.repo.ts"]
        AREPO["repositories/audit.repo.ts (appendAuditLog BEGIN IMMEDIATE)"]
    end

    IDX --> RBAC & FIN & WF & API
    COMP --> SPEC
    MOCK --> IDX
    SPEC -. "shapes" .-> SCHEMA
    WF -. "row shapes" .-> WREPO
    WF -. "AuditLog shape" .-> AREPO
    SCHEMA --> CLIENT
    CLIENT --> SREPO & WREPO & AREPO

    subgraph OUTSCOPE["Out of scope — consumers (shimmed only)"]
        ADP["adapter/* (B1.3)"]
        FINQL["finql/* (B2)"]
        ENG["engine/*, policy (B3/B4)"]
        HTTP["http/routes/* (B4)"]
        UI["client/components/* (FE-DOC)"]
    end
    IDX --> ADP & FINQL & ENG & HTTP & UI
    COMP --> FINQL & HTTP
```

### Import-boundary rules carried into this design

1. `src/shared/*` MUST stay pure: no `node:*` imports, no `@server/*`/`@client/*`. The only runtime
   dependency allowed is `zod` (already a prod dep, isomorphic). ESLint `no-restricted-imports` enforces this.
2. `src/server/db/*` MAY import `@shared/*` and `better-sqlite3` (Node). It MUST NOT import React/`@client/*`.
3. Schema is the single source of truth (`schema.sql`); no scattered `CREATE TABLE` strings.
4. Composite-FK invariant: every Sandbox FK is `(session_id, x_id)` with `PRAGMA foreign_keys = ON`.
5. Mask-on-Write is forbidden; raw PII lives in `tasks.result_payload` + `sensitivity_level`. This layer
   stores raw only — masking is a serializer concern (B4), not ours.

### v1.2 → v1.3 change map (what stays / changes / is removed)

| File | STAYS (unchanged intent) | CHANGES | REMOVED |
| :--- | :--- | :--- | :--- |
| `types/rbac.ts` | `SensitivityLevel`, `PiiMaskConfig`, `RBAC_PII_POLICY` for CSKH/RISK/CUSTOMER, `ActorRole = StaffRole \| 'CUSTOMER_HANDOFF'` | `StaffRole` → exactly `'CSKH_TIER1' \| 'RISK_OPS_TIER2'`; `ROLE_LABELS` loses the KYB entry | `COUNTER_KYB` from `StaffRole`, its `RBAC_PII_POLICY` entry, its `ROLE_LABELS` entry |
| `types/fintech.ts` | wallet/cif/balance/ledger/paylater/savings/bank-token/txn-3way/money-trail models + `Transaction3WayResult` | `WalletAccountStatus` += `FROZEN_ESTATE_HOLD`, `CLOSED_ESTATE_SETTLED`; `WalletAccount` += `is_sensitive_flagged`, `sensitive_flag_reason`; add `Merchant`, `EstateObligation`, `EstateAuditResult`, `EstateSettlementPayload`, `PostDateTransaction` | `MerchantKybRecord`, `MerchantProvisionPayload` |
| `types/workflow.ts` | Ticket/Run/Task/Saga/Approval/Handoff/Audit/Policy interfaces | `PlaybookType` KYB→`PLAYBOOK_4_ESTATE`; `TicketSeverity` `P2_KYB`→`P2_ESTATE_SETTLEMENT`; `TicketChannel` `COUNTER_KYB`→`COUNTER_ESTATE`; `Approval.decision` += `SUBMIT_TO_HQ_LEGAL`; `trigger_source` doc note += `ESTATE_INTAKE`; keep `COPILOT_SYNTHESIS` | KYB playbook/severity/channel literals |
| `types/api.ts` | request/response shapes, `SseEvent`, `RunDetailResponse`, `HealthResponse` | `ScenarioId` KYB scenario → the 2 estate scenarios | `'kyb-ghost-merchant'` |
| `finql/spec.ts` | Identity/Reconcile/Trace zod schemas, `FinQLQuerySpec` union/type | add `AuditEstateClaimSpecSchema`; swap it into the discriminated union | `VerifyMerchantKybSpecSchema` |
| `finql/compiler.ts` | compile for Identity/Reconcile/Trace | add `AUDIT_ESTATE_CLAIM` case emitting `AUDIT ESTATE_CLAIM FOR … EFFECTIVE_DATE … INCLUDE(…)` | `VERIFY_MERCHANT_KYB` case |
| `mocks/ui-fixtures.ts` | PB1/PB2/PB3 mock tickets + `MOCK_RUN_DETAILS` | replace the PB4 KYB mock ticket with a PB4 estate ticket incl. `HtkhEstateAdvisory` 3-block brief | KYB mock ticket, `COUNTER_KYB` channel usage |
| `db/schema.sql` | Miền A tables, Sandbox composite-FK pattern | `wallet_accounts` += estate statuses/sensitive columns; add `merchants`, `estate_obligations`; `transactions_3way` FK → `merchants`; comments updated to v1.3 enums | `merchants_kyb` table |
| `db/client.ts` | WAL pragmas, schema load, singleton, `createTestDb`, `closeDb` | none (behavior preserved); only re-verify it loads the new schema | — |
| `repositories/session.repo.ts` | `ensureSession`/`resetSession`/`purgeExpiredSessions` | none functionally (seedFn is injected; new tables are seeded in B1.3) | — |
| `repositories/workflow.repo.ts` | all list/get helpers | none (row shapes still match the updated interfaces) | — |
| `repositories/audit.repo.ts` | `appendAuditLog` (BEGIN IMMEDIATE), `listAuditLogsByRun`, `verifyAuditChain` | none functionally; confirm hash-chain serialization invariant is intact | — |

> **Key insight:** B1.2 db files (`client.ts`, the three repos) need **no functional change** — they are
> schema-shape-agnostic (`SELECT *`, injected `seedFn`, generic JSON columns). The real B1.2 edit is
> `schema.sql`. The repos are in scope only to **re-confirm** the composite-FK and `BEGIN IMMEDIATE`
> invariants and to update the `merchants_kyb`→`merchants` seed references, which live in B1.3's
> `seed-data.ts` (out of scope, shimmed).

---

## Sequence Diagrams

### Deterministic AI Spec → FinQL pipeline (B1.1 contract boundary)

```mermaid
sequenceDiagram
    participant AI as IAiProvider (B3)
    participant Spec as finql/spec.ts (zod)
    participant Comp as finql/compiler.ts
    participant Parser as finql/parser.ts (B2)
    AI->>Spec: FinQLQuerySpec JSON (kind: AUDIT_ESTATE_CLAIM)
    Spec->>Spec: FinQLQuerySpecSchema.parse() — reject hallucinated shapes
    Spec->>Comp: typed FinQLQuerySpec
    Comp->>Comp: emit flat FinQL string (sanitize quotes, no ; INSERT …)
    Comp-->>Parser: "AUDIT ESTATE_CLAIM FOR \"…\" EFFECTIVE_DATE \"…\" INCLUDE(…)"
    Note over Comp,Parser: Correctness Property 1 — compiler output always re-parses & is deterministic
```

### Atomic per-session audit hash-chain (B1.2 invariant)

```mermaid
sequenceDiagram
    participant T1 as Task A (Vision)
    participant T2 as Task B (FinQL)
    participant Audit as appendAuditLog()
    participant DB as SQLite WAL
    T1->>Audit: append(session=S, action=VISION_OK)
    T2->>Audit: append(session=S, action=FINQL_OK)
    Audit->>DB: BEGIN IMMEDIATE (serialized write lock)
    DB-->>Audit: latest entry_hash for session S (inside txn)
    Audit->>DB: INSERT (prev_hash = latest, entry_hash = sha256(...))
    Audit->>DB: COMMIT
    Note over Audit,DB: Correctness Property 3 — chain is linear per session under concurrent appends
```

---

## Components and Interfaces

### Component 1: `src/shared/types/rbac.ts`

**Purpose:** RBAC actor model and the Mask-on-Read policy table. Consolidate to exactly the 3 v1.3 actors.

```typescript
export type StaffRole = 'CSKH_TIER1' | 'RISK_OPS_TIER2';          // was: + 'COUNTER_KYB'
export type ActorRole = StaffRole | 'CUSTOMER_HANDOFF';            // exactly 3 actors total
export type SensitivityLevel = 'PUBLIC_OPS' | 'PII_SENSITIVE' | 'HIGH_RISK_ATO';

export interface PiiMaskConfig { /* unchanged shape */ }
export const RBAC_PII_POLICY: Record<ActorRole, PiiMaskConfig>;    // drop COUNTER_KYB entry
export const ROLE_LABELS: Record<StaffRole, { title: string; badge: string }>; // 2 entries
```

**Responsibilities:** Define the single source of truth for who exists in the system. Removing
`COUNTER_KYB` makes `Record<ActorRole, …>` and `Record<StaffRole, …>` structurally reject the old value,
which is what forces the downstream shims (see Error Handling).

### Component 2: `src/shared/types/fintech.ts`

**Purpose:** Canonical Sandbox data models + the estate additions.

```typescript
export type WalletAccountStatus =
  | 'ACTIVE' | 'LOCKED_FOR_MIGRATION' | 'PENDING_PHONE_BINDING'
  | 'CLOSED_CONSOLIDATED' | 'FROZEN_OUTBOUND'
  | 'FROZEN_ESTATE_HOLD' | 'CLOSED_ESTATE_SETTLED';            // v1.3 additions

export interface WalletAccount {
  session_id: string; account_id: string; cif_id: string;
  merged_into_account_id: string | null; phone: string;
  status: WalletAccountStatus; device_fingerprint: string; is_recycled_sim: boolean;
  is_sensitive_flagged: boolean;                              // v1.3 (ACC-VIP-999)
  sensitive_flag_reason: 'VIP' | 'UNDER_INVESTIGATION' | null; // v1.3
}

export type EstateObligationCategory =
  | 'PARTNER_LOAN' | 'AUTO_DEBIT_BANK' | 'RECURRING_SUBSCRIPTION' | 'PENDING_DISPUTE_FEE';
export type EstateObligationStatus =
  | 'ACTIVE' | 'SUSPENDED_ESTATE' | 'HELD_FOR_DISPUTE' | 'DEDUCTED' | 'CANCELLED';

export interface EstateObligation {
  session_id: string; obligation_id: string; account_id: string;
  category: EstateObligationCategory; provider_name: string;
  amount_vnd: number; has_debit_authorization: boolean;
  status: EstateObligationStatus; note: string | null;
}

export interface Merchant { session_id: string; merchant_id: string; business_name: string; } // minimal PB2 lookup

export interface PostDateTransaction {   // txns after death_date → POST_MORTEM_DRAINING_ALERT
  txn_id: string; account_id: string; amount_vnd: number; direction: LedgerDirection; created_at: string;
}

export interface EstateAuditResult {     // shape returned by adapter.auditEstateClaim (B1.3 implements)
  nationalIdOrCif: string; effectiveDate: string;
  walletBalanceVnd: number; savingsBalanceVnd: number;
  obligations: EstateObligation[];
  postDateTransactions: PostDateTransaction[];
  projectedNetEstateVnd: number;
}

export interface EstateSettlementPayload { // Phase-2 governed write (B1.3 implements)
  accountId: string;
  heirs: Array<{ fullName: string; nationalId: string; sharePercent: number }>;
  noticeStartDate: string; notarizedDate: string;
}
// REMOVED: MerchantKybRecord, MerchantProvisionPayload
```

**Responsibilities:** Describe sandbox rows so repos (`SELECT *`) and the adapter stay type-correct. These
types are pure data; no methods, no Node APIs.

### Component 3: `src/shared/types/workflow.ts`

```typescript
export type PlaybookType =
  | 'PLAYBOOK_1_CONSOLIDATION' | 'PLAYBOOK_2_RECONCILE'
  | 'PLAYBOOK_3_SCAM_FREEZE' | 'PLAYBOOK_4_ESTATE';            // was PLAYBOOK_4_KYB
export type TicketSeverity =
  | 'P0_SCAM_FREEZE' | 'P1_CONSOLIDATION' | 'P1_MONEY_STUCK' | 'P2_ESTATE_SETTLEMENT'; // was P2_KYB
export type TicketChannel =
  | 'SYSTEM_EVENT' | 'HOTLINE' | 'MERCHANT_PORTAL' | 'COUNTER_ESTATE';                 // was COUNTER_KYB
export type TaskType =
  | 'FINQL_QUERY' | 'VISION_FORENSICS' | 'POLICY_EVAL' | 'SAGA_STEP'
  | 'CUSTOMER_HANDOFF_WAIT' | 'SAGA_COMPENSATE' | 'COPILOT_SYNTHESIS';                 // kept
// Approval.decision adds 'SUBMIT_TO_HQ_LEGAL' (Bottom-Up PB4 escalation):
export interface Approval { /* … */ decision: 'APPROVED' | 'REJECTED' | 'ESCALATE_TO_RISK' | 'SUBMIT_TO_HQ_LEGAL'; /* … */ }
```

Ticket/Run/Task/SagaStep/CustomerHandoff/AuditLog/PolicyEvaluationResult interfaces keep their v1.2 shape.
`trigger_source`/`action` stay free-text `string`, so new values (`ESTATE_INTAKE`, `SOC_INSIDER_THREAT_ALERT`,
`POST_MORTEM_DRAINING_ALERT`) need no type change — they are documented, not enumerated.

### Component 4: `src/shared/types/api.ts`

```typescript
export type ScenarioId =
  | 'duplicate-clean' | 'duplicate-paylater-blocker' | 'duplicate-ato-scam'
  | 'saga-rollback-fault' | 'fake-bill-napas-timeout' | 'scam-3hop'
  | 'estate-phase1-postmortem-fraud' | 'estate-phase2-notarized-settle'; // was 'kyb-ghost-merchant'
```

`ApproveRunRequest.decision` widens to include `'SUBMIT_TO_HQ_LEGAL'` to match `Approval.decision`.
Everything else (`SseEvent`, `RunDetailResponse`, `HealthResponse`) is unchanged. Note B1 defines all 8
`ScenarioId` values even though only 7 are wired in the v1.2 simulator bar; B1.3/FE-DOC wire the 8th.

### Component 5: `src/shared/types/index.ts`

Barrel re-export, unchanged (`export * from './rbac' | './fintech' | './workflow' | './api'`).

### Component 6: `src/shared/finql/spec.ts`

**Purpose:** zod schema for `FinQLQuerySpec`. Replace the KYB variant with estate.

```typescript
export const EstateIncludeFieldSchema = z.enum([
  'WALLET.balance', 'SAVINGS.balance', 'PARTNER_LOANS.debt', 'AUTO_DEBITS.active',
  'RECURRING_BILLS.active', 'PENDING_DISPUTES.hold', 'POST_DATE_TXN.list',
]);
export const AuditEstateClaimSpecSchema = z.object({
  kind: z.literal('AUDIT_ESTATE_CLAIM'),
  nationalIdOrCif: z.string().min(1).max(80),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),  // death_date, YYYY-MM-DD
  includeFields: z.array(EstateIncludeFieldSchema).default([]),
});
export const FinQLQuerySpecSchema = z.discriminatedUnion('kind', [
  IdentityClusterSpecSchema, ReconcileTxnSpecSchema, TraceMoneyTrailSpecSchema,
  AuditEstateClaimSpecSchema,                              // was VerifyMerchantKybSpecSchema
]);
export type FinQLQuerySpec = z.infer<typeof FinQLQuerySpecSchema>;
```

### Component 7: `src/shared/finql/compiler.ts`

**Purpose:** Deterministic, pure `compileSpecToFinQL(spec) → string`. Replace the KYB case.

```typescript
case 'AUDIT_ESTATE_CLAIM': {
  const includeClause = spec.includeFields.length > 0
    ? ` INCLUDE (${spec.includeFields.join(', ')})` : '';
  return `AUDIT ESTATE_CLAIM FOR ${q(spec.nationalIdOrCif)} `
       + `EFFECTIVE_DATE ${q(spec.effectiveDate)}${includeClause}`;
}
```

Deterministic because: it re-parses the input via `FinQLQuerySpecSchema.parse` (fixed order), emits clauses
in fixed order, preserves `includeFields` array order, and sanitizes string literals with the existing
`quoteStringLiteral` (strips `"`, `\r`, `\n`, `;`). No `Date.now()`, `Math.random()`, or `Object` key-order
reliance.

### Component 8: `src/shared/mocks/ui-fixtures.ts`

Replace the `TKT-PB4-004` KYB mock ticket (channel `COUNTER_KYB`, severity `P2_KYB`,
`PLAYBOOK_4_KYB`) with an estate ticket:

```typescript
{
  ticket_id: 'TKT-PB4-004', channel: 'COUNTER_ESTATE', severity: 'P2_ESTATE_SETTLEMENT',
  playbook_type: 'PLAYBOOK_4_ESTATE', status: 'WAITING_HUMAN',
  subject_ref_id: 'CIF-ESTATE-001',
  title: 'Thừa kế Tài sản Ví — Giấy chứng tử & 4 nhóm nghĩa vụ MoMo',
  description: '…', decision_brief_json: null,
}
```

Add an exported `HtkhEstateAdvisory` **fixture + type** matching the contract, with exactly 3 blocks:
`internalUrgentAlert`, `assetAndObligationTable` (assets / 4 obligation groups / projected net estate),
`familyCondolenceDraft`. The `HtkhEstateAdvisory` type itself lives in `types/workflow.ts` (so non-mock code
can reference it) and the fixture value lives here.

### Component 9: `src/server/db/schema.sql`

**Purpose:** Single SQL source of truth. v1.3 edits only.

```sql
-- wallet_accounts: add estate statuses (doc comment) + sensitive flag columns
ALTER (inline in CREATE): is_sensitive_flagged  INTEGER NOT NULL DEFAULT 0,
                          sensitive_flag_reason  TEXT             -- 'VIP' | 'UNDER_INVESTIGATION' | NULL

-- NEW minimal merchant lookup for PB2 (replaces merchants_kyb)
CREATE TABLE IF NOT EXISTS merchants (
  session_id TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  merchant_id TEXT NOT NULL, business_name TEXT NOT NULL,
  PRIMARY KEY (session_id, merchant_id)
);

-- NEW estate obligations (4 MoMo categories), composite FK to wallet_accounts
CREATE TABLE IF NOT EXISTS estate_obligations (
  session_id TEXT NOT NULL, obligation_id TEXT NOT NULL, account_id TEXT NOT NULL,
  category TEXT NOT NULL, provider_name TEXT NOT NULL,
  amount_vnd INTEGER NOT NULL DEFAULT 0, has_debit_authorization INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL, note TEXT,
  PRIMARY KEY (session_id, obligation_id),
  FOREIGN KEY (session_id, account_id)
    REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE
);

-- transactions_3way FK retargets from merchants_kyb → merchants
FOREIGN KEY (session_id, merchant_id) REFERENCES merchants(session_id, merchant_id) ON DELETE CASCADE
-- DROP the CREATE TABLE merchants_kyb block entirely
```

Column comments in `tickets`/`runs`/`approvals` already carry v1.3 enum names in the doc; the SQL stores
them as free `TEXT`, so no constraint change is required — only comment alignment.

### Component 10: `src/server/db/client.ts` — unchanged

Keeps WAL pragmas (`journal_mode=WAL`, `busy_timeout=5000`, `foreign_keys=ON`), `loadSchemaSql()` reading
the sibling `schema.sql`, the singleton, `createTestDb()` (`:memory:`), and `closeDb()`
(`wal_checkpoint(TRUNCATE)` + close). In scope only to confirm it picks up the new tables.

### Component 11: repositories — unchanged behavior

`session.repo.ts` (`ensureSession`/`resetSession` via `tx.immediate`, `purgeExpiredSessions`),
`workflow.repo.ts` (list/get with JSON parse), `audit.repo.ts` (`appendAuditLog` wrapped in
`db.transaction(...).immediate(...)`, `verifyAuditChain`). No signature changes. See Correctness Properties
2 and 3 — these repos are where those properties are enforced and must be preserved verbatim.

---

## Data Models

### Estate obligation lifecycle (the heart of PB4)

| Category | Phase 1 action | Phase 2 action |
| :--- | :--- | :--- |
| `PARTNER_LOAN` (has_debit_authorization=1) | freeze/record | deduct `min(authorized_debt, total_estate)` → `DEDUCTED` (Điều 615 BLDS 2015) |
| `AUTO_DEBIT_BANK` | `SUSPENDED_ESTATE` (reversible) | `CANCELLED` (irreversible) |
| `RECURRING_SUBSCRIPTION` | `SUSPENDED_ESTATE` (reversible) | `CANCELLED` (irreversible) |
| `PENDING_DISPUTE_FEE` | `HELD_FOR_DISPUTE` | hold until resolved (`ERR_PENDING_DISPUTE_HOLD` if still open) |

**Validation rules (enforced downstream in B3 policy-engine, declared here):**
- Status transitions are forward-only except the Phase-1 reversible pair `ACTIVE ↔ SUSPENDED_ESTATE`.
- `sharePercent` across heirs must total 100 (`ERR_LEGAL_SHARE_MISMATCH`).
- `notarizedDate - noticeStartDate ≥ 15 days` (`ERR_LEGAL_NOTICE_UNDER_15D`).

### `HtkhEstateAdvisory` (3-block contract)

```typescript
export interface HtkhEstateAdvisory {
  internalUrgentAlert: {            // Block 1 — internal HTKH ops alert
    postMortemDrainingDetected: boolean; autoDebitCountPending: number; headline: string;
  };
  assetAndObligationTable: {        // Block 2 — assets / 4 obligation groups / projected net estate
    walletBalanceVnd: number; savingsBalanceVnd: number;
    obligationGroups: Array<{ category: EstateObligationCategory; totalVnd: number; itemCount: number }>;
    projectedNetEstateVnd: number;
  };
  familyCondolenceDraft: {          // Block 3 — condolence + guidance draft (Zero-PII-to-LLM output)
    greeting: string; body: string; nextSteps: string[]; aiMode: AiMode;
  };
}
```

`obligationGroups` must contain all 4 categories so the UI can render a stable table even when a group is empty.

### `NOT_FOUND_IN_LEDGER`

Already modeled in v1.2 via `Transaction3WayResult` (`{ reconciliationStatus: 'NOT_FOUND_IN_LEDGER'; txn_id }`).
B1.1 keeps this type as-is; this design documents it as a required part of the exported contract.

---

## Correctness Properties

*A property is a characteristic that holds across all valid executions — a formal, machine-verifiable
statement of what the system should do.*

### Property 1: Compiler output is parseable under the EBNF and deterministic

For any valid `FinQLQuerySpec` (all four `kind` variants), `compileSpecToFinQL(spec)` produces a string that
the v1.3 `FinQL` lexer+parser accepts and the AST validator passes; and compiling the same spec twice yields
byte-identical output.

**Validates: Requirements 1.4, 1.5, 6.1**

### Property 2: Composite-FK session isolation

For any two distinct sessions A and B seeded with identical data, deleting or resetting session A (via
`resetSession` / `ON DELETE CASCADE`) leaves every row belonging to session B byte-identical, and inserting a
Sandbox child row whose `(session_id, parent_id)` has no matching parent is rejected by SQLite.

**Validates: Requirements 2.2, 2.4**

### Property 3: Per-session audit hash-chain is linear under concurrent appends

For any session and any interleaving of `appendAuditLog` calls, the resulting chain satisfies
`entry[0].prev_hash == GENESIS` and `entry[i].prev_hash == entry[i-1].entry_hash` for all i, and
`verifyAuditChain` returns `{ valid: true, count: N }`. Because each append runs inside `BEGIN IMMEDIATE`,
no two appends to the same session can read the same `prev_hash` (no fork).

**Validates: Requirements 2.6, 3.3**

### Property 4: No KYB identifier survives in the exported shared contract

For the entire compiled surface of `src/shared/*`, no exported identifier, enum literal, union member, or
object key matches `/KYB|COUNTER_KYB|MERCHANT_KYB|VERIFY_MERCHANT_KYB|Soundbox|merchants_kyb|kyb-ghost/i`.

**Validates: Requirements 1.1, 1.6, 4.1, 4.2**

### Property 5: Estate obligation category and status domains are closed

For any `EstateObligation`, `category ∈ {PARTNER_LOAN, AUTO_DEBIT_BANK, RECURRING_SUBSCRIPTION,
PENDING_DISPUTE_FEE}` and `status ∈ {ACTIVE, SUSPENDED_ESTATE, HELD_FOR_DISPUTE, DEDUCTED, CANCELLED}`; any
other literal is a compile-time type error.

**Validates: Requirements 1.2, 5.1**

### Property 6: UI fixtures satisfy the contract

For every fixture in `ui-fixtures.ts`, the value type-checks against its declared shared type (`Ticket`,
`RunDetailResponse`, `HtkhEstateAdvisory`) with no KYB literals and with a PB4 ticket using
`PLAYBOOK_4_ESTATE` / `P2_ESTATE_SETTLEMENT` / `COUNTER_ESTATE`.

**Validates: Requirements 1.3, 1.7**

---

## Error Handling

### Downstream breakage from removing the KYB contract (MUST be called out — typecheck gate)

Removing `COUNTER_KYB`, `PLAYBOOK_4_KYB`, `P2_KYB`, `MerchantKybRecord`, `MerchantProvisionPayload`,
`VERIFY_MERCHANT_KYB`, and the `merchants_kyb` table breaks the following existing callers. The chosen
strategy (confirmed with the user) is: **minimal, compile-only shims in [BE]-owned server/test files AND the
3 client files**, so `npm run typecheck` is green and `npm test` passes at push time, deferring real
behavior to B1.3/B2/B3/B4 and FE-DOC.

| File | Breakage | Shim (compile-only) |
| :--- | :--- | :--- |
| `src/server/adapter/interface.ts` | imports `MerchantKybRecord`/`MerchantProvisionPayload`; declares `getMerchantKybRecord`, `provisionMerchantAndDevices` | drop KYB imports+methods; add estate read/write signatures from §6.2 (`auditEstateClaim`, `freezeEstateHoldAndSuspendAutoDebits`, `revertEstateHoldAndRestoreAutoDebits`, `settleEstateAndSoftClose`) |
| `src/server/adapter/sandbox/sandbox-adapter.ts` | implements the two KYB methods; reads/writes `merchants_kyb` | B1.3 fully implements. Shim: implement the new estate methods as `throw new Error('NOT_IMPLEMENTED_B1_3')`, remove KYB methods + `FROZEN_OUTBOUND` unaffected |
| `src/server/adapter/sandbox/seed-data.ts` | INSERTs into `merchants_kyb` (runtime failure in `npm test`) | B1.3 reseeds. Shim: replace the KYB INSERT block with a minimal `merchants` INSERT for `MRC-PHO-24` so existing tests that seed still run |
| `src/server/adapter/sandbox/scenarios.ts` | `kyb-ghost-merchant` def uses `PLAYBOOK_4_KYB`/`COUNTER_KYB`/`P2_KYB` | replace with `estate-phase1-postmortem-fraud` + `estate-phase2-notarized-settle` stubs (B1.3 fills real data) |
| `src/server/finql/executor.ts` | `case 'VERIFY_MERCHANT_KYB'` + `adapter.getMerchantKybRecord` | B2 implements. Shim: replace with `case 'AUDIT_ESTATE_CLAIM'` calling `adapter.auditEstateClaim(...)` |
| `src/server/finql/lexer.ts`, `parser.ts`, `validator.ts` | tokens/branches for `MERCHANT_KYB` / `VERIFY_MERCHANT_KYB` | B2 owns. Shim: swap to `ESTATE_CLAIM` / `AUDIT_ESTATE_CLAIM` so the 4th verb parses |
| `src/server/engine/policy-engine.ts` | imports `MerchantKybRecord`; KYB tail branch | B3 owns. Shim: drop KYB import; replace tail with a `PLAYBOOK_4_ESTATE` HUMAN_APPROVAL_REQUIRED default |
| `src/server/engine/saga-orchestrator.ts` | `case 'PLAYBOOK_4_KYB'` builds `PROVISION_MERCHANT_DEVICES` | B4 owns. Shim: `case 'PLAYBOOK_4_ESTATE'` returns a minimal estate step list (or single placeholder step) |
| `src/server/http/middleware/session-context.ts` | `VALID_STAFF_ROLES` set includes `'COUNTER_KYB'` | remove `'COUNTER_KYB'` from the set |
| `src/server/http/routes/tickets.routes.ts` | zod enums include KYB playbook/channel/severity | swap to `PLAYBOOK_4_ESTATE` / `COUNTER_ESTATE` / `P2_ESTATE_SETTLEMENT`; widen approve decision |
| `src/server/ai/providers/fallback.provider.ts` | returns `kind: 'VERIFY_MERCHANT_KYB'`; `kyb` image branch | B3 owns. Shim: return `kind: 'AUDIT_ESTATE_CLAIM'` for estate prompts |
| `src/server/ai/vision-analyzer.ts` | default `hintPrompt` mentions KYB | B3 owns. Shim: reword to estate OCR hint |
| `tests/finql-security.test.ts` | compiles a `VERIFY_MERCHANT_KYB` spec | update to `AUDIT_ESTATE_CLAIM` |
| `src/client/components/case/playbooks/CounterKybView.tsx` | imports `MerchantKybRecord` | FE-DOC owns `EstateSettlementView`. Shim: replace file with a minimal `EstateSettlementView` placeholder (or delete + update import) |
| `src/client/components/case/CaseDetailPane.tsx` | imports `CounterKybView`; branch `PLAYBOOK_4_KYB` | swap import + branch to `PLAYBOOK_4_ESTATE` |
| `src/client/components/queue/ScenarioSimulatorBar.tsx` | button `kyb-ghost-merchant` | replace with one estate scenario button |

**Runtime-vs-typecheck note:** `seed-data.ts` is the only file whose breakage is a *runtime* `npm test`
failure (INSERT into a dropped table), not just a type error; the other breakages are compile-time. The shim
for `seed-data.ts` is therefore load-bearing for the green-test gate.

### Contract-layer error behavior (B1.1/B1.2 itself)

| Condition | Response |
| :--- | :--- |
| `FinQLQuerySpecSchema.parse` receives malformed/hallucinated spec | zod throws `ZodError` before any FinQL string is emitted (fail-closed) |
| `compileSpecToFinQL` receives a value with a disallowed `kind` | unreachable after `.parse`; TS exhaustiveness guards each `case` |
| Orphan Sandbox child insert | SQLite raises `FOREIGN KEY constraint failed` (Property 2) |
| Concurrent audit append | serialized by `BEGIN IMMEDIATE`; `SQLITE_BUSY` retried within `busy_timeout=5000` (Property 3) |

---

## Testing Strategy

### Unit tests (examples / edge cases)
- `compileSpecToFinQL` emits the exact expected string for one representative of each of the 4 `kind`s
  (esp. `AUDIT_ESTATE_CLAIM` with and without `INCLUDE`).
- `FinQLQuerySpecSchema.parse` rejects an estate spec with a non-ISO `effectiveDate`.
- Orphan insert into `estate_obligations` throws (composite FK).

### Property-based tests (universal — design has a Correctness Properties section)
**Library:** `fast-check` (not currently a dependency — B1.4 adds it as a devDependency; flagged below).
Min 100 iterations each. Tag: `Feature: b1-shared-contract-sqlite, Property N: …`.
- **Property 1:** generate random valid specs → compile → parse+validate succeeds; compile twice equal.
- **Property 2:** generate random session pairs/rows → mutate+reset A → assert B unchanged; random orphan
  inserts rejected.
- **Property 3:** append N random audit entries (optionally interleaved across sessions) → `verifyAuditChain`
  valid, per-session linearity holds.
- **Property 4:** static assertion over the exported shared surface (compiled `.d.ts` / source) — no KYB regex match.

Property tests live in B1.4's `tests/sqlite-isolation-audit.test.ts` (and a small `tests/shared-contract.test.ts`),
which is **out of scope** here; this design specifies them so B1.4 can implement directly.

### Integration (out of scope, noted)
Full seed+adapter behavior is B1.3; end-to-end route tests are B4.

---

## Dependencies

- **`zod` ^3.24** (existing prod dep) — the only runtime dependency of `src/shared/finql/spec.ts`; isomorphic,
  safe for the shared import boundary.
- **`better-sqlite3` ^13.2** (existing) — used only by `src/server/db/*`, never by shared.
- **`fast-check`** — NOT yet installed; required by the B1.4 property tests. Flagged as a devDependency to add
  in B1.4, out of scope for B1.1/B1.2.
- No new production dependency is introduced by B1.1/B1.2.

### Interfaces this design exposes to out-of-scope batches
- **B1.3 adapter/sandbox** depends on `IFintechCoreAdapter` (estate methods), `EstateAuditResult`,
  `EstateSettlementPayload`, `Merchant`, `EstateObligation`, the two estate `ScenarioId`s, and the new tables.
- **B2 FinQL engine** depends on `FinQLQuerySpec` (`AUDIT_ESTATE_CLAIM`) and `compileSpecToFinQL`.
- **B3 AI/policy** depends on `HtkhEstateAdvisory`, `PolicyEvaluationResult`, estate error codes
  (`ERR_LEGAL_NOTICE_UNDER_15D`, `ERR_LEGAL_SHARE_MISMATCH`, `ERR_PENDING_DISPUTE_HOLD`,
  `ERR_FINQL_OUT_OF_TICKET_SCOPE`) and the `SOC_INSIDER_THREAT_ALERT` audit action (free-text, no type change).
- **B4 worker/saga/routes** depends on the new `PlaybookType`/`TicketChannel`/`TicketSeverity` literals,
  `Approval.decision` += `SUBMIT_TO_HQ_LEGAL`, and `is_sensitive_flagged`/`demo_handoff_token`.
