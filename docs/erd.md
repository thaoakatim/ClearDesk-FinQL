# Entity-Relationship Diagram — ClearDesk FinQL

Source of truth: `src/server/db/schema.sql` (21 tables, SQLite WAL, `foreign_keys = ON`) at commit `ad45012`. Status enums come from `src/shared/types/*`. For the domain view see `bounded-context.md`.

The schema has two planes in one database file:

- **Plane A, Workflow and Audit.** ClearDesk's own data: sessions, tickets, runs, tasks, saga steps, approvals, handoffs, audit, outbox, idempotency ledger.
- **Plane B, Fintech Core Sandbox.** Synthetic core-banking data behind `IFintechCoreAdapter`. Only the adapter reads or writes it.

Rules that shape every table:

1. Every row carries `session_id`. `demo_sessions` is the root. Deleting a session cascades to every row in both planes (reset and the 24 h janitor use this).
2. Plane B tables use composite primary keys `(session_id, <id>)` and composite foreign keys, so a row can never point at another session's row.
3. No foreign key goes from Plane A to Plane B. Plane A refers to Plane B only through plain string identifiers (section 4).
4. Writes are idempotent: `UNIQUE(session_id, idempotency_key)` on `tasks`, `saga_steps`, `approvals`, `estate_outbox`, `executed_idempotency_keys` and `ledger_entries (ref_idempotency_key)`.

## 1. Plane A: Workflow and Audit

```mermaid
erDiagram
    DEMO_SESSIONS ||--o{ TICKETS : isolates
    DEMO_SESSIONS ||--o{ RUNS : isolates
    DEMO_SESSIONS ||--o{ TASKS : isolates
    DEMO_SESSIONS ||--o{ SAGA_STEPS : isolates
    DEMO_SESSIONS ||--o{ APPROVALS : isolates
    DEMO_SESSIONS ||--o{ CUSTOMER_HANDOFFS : isolates
    DEMO_SESSIONS ||--o{ AUDIT_LOGS : isolates
    DEMO_SESSIONS ||--o{ ESTATE_OUTBOX : isolates
    DEMO_SESSIONS ||--o{ EXECUTED_IDEMPOTENCY_KEYS : isolates

    TICKETS ||--o{ RUNS : "composite FK (session_id, ticket_id)"
    TICKETS ||--o{ TASKS : "composite FK"
    TICKETS ||--o{ APPROVALS : "composite FK"
    RUNS ||--o{ RUNS : "parent_run_id (child PB3 run)"
    RUNS ||--o{ TASKS : "composite FK (session_id, run_id)"
    RUNS ||--o{ SAGA_STEPS : "composite FK"
    RUNS ||--o{ APPROVALS : "composite FK"
    RUNS ||--o{ CUSTOMER_HANDOFFS : "composite FK"
    RUNS ||--o{ ESTATE_OUTBOX : "composite FK"
    TASKS |o--o{ SAGA_STEPS : "task_id, ON DELETE SET NULL"
    RUNS }o..o{ AUDIT_LOGS : "run_id, no FK"
    TASKS }o..o{ AUDIT_LOGS : "task_id, no FK"
    TASKS }o..o| TASKS : "depends_on_task_id, no FK"

    DEMO_SESSIONS {
        text session_id PK
        text created_at
        text last_active_at
    }
    TICKETS {
        text ticket_id PK
        text session_id FK
        text channel "SYSTEM_EVENT, HOTLINE, MERCHANT_PORTAL, COUNTER_ESTATE"
        text severity "P0_SCAM_FREEZE, P1_CONSOLIDATION, P1_MONEY_STUCK, P2_ESTATE_SETTLEMENT"
        text playbook_type
        text status "OPEN, INVESTIGATING, WAITING_HUMAN, WAITING_CUSTOMER, RESOLVED, ESCALATED"
        text subject_ref_id "logical ref into Plane B"
        text title
        text description
        text decision_brief_json "nullable"
        text created_at
    }
    RUNS {
        text run_id PK
        text session_id FK
        text ticket_id FK
        text playbook_type
        text trigger_source
        text initiated_role "CSKH_TIER1, RISK_OPS_TIER2, CUSTOMER_HANDOFF"
        text status "INVESTIGATING, WAITING_HUMAN, EXECUTING_SAGA, WAITING_CUSTOMER, COMPLETED, BLOCKED_POLICY, ROLLED_BACK, ESCALATED_SCAM"
        text parent_run_id FK "nullable"
        text created_at
        text updated_at
    }
    TASKS {
        text task_id PK
        text session_id FK
        text run_id FK
        text ticket_id FK
        text task_type "FINQL_QUERY, VISION_FORENSICS, COPILOT_SYNTHESIS in use"
        int step_order "nullable"
        text depends_on_task_id "nullable, no FK"
        text status "QUEUED, VALIDATING, RUNNING, SUCCEEDED, RETRYING, FAILED_VALIDATION, DEAD_LETTERED, WAITING_HUMAN, WAITING_CUSTOMER"
        text requested_by_role
        text sensitivity_level "PUBLIC_OPS, PII_SENSITIVE, HIGH_RISK_ATO"
        text idempotency_key "UNIQUE with session_id"
        text ai_spec_json
        text compiled_finql
        text input_payload
        text result_payload "RAW, masked on read"
        text error_code
        text error_message
        int attempt_count
        int max_retries
        text lease_owner
        text lease_expires_at
        int latency_ms
        text created_at
        text started_at
        text completed_at
    }
    SAGA_STEPS {
        text step_id PK
        text session_id FK
        text run_id FK
        int step_index "UNIQUE with run_id"
        text action_name
        text compensate_action "nullable"
        text status "PENDING, RUNNING, SUCCEEDED, FAILED, COMPENSATING, COMPENSATED, SKIPPED"
        text task_id FK "nullable"
        text idempotency_key "UNIQUE with session_id"
        text result_json
        text error_code
        text started_at
        text completed_at
    }
    APPROVALS {
        text approval_id PK
        text session_id FK
        text run_id FK
        text ticket_id FK
        text approver_id
        text approver_role "CSKH_TIER1, RISK_OPS_TIER2"
        text decision "APPROVED, REJECTED, ESCALATE_TO_RISK, SUBMIT_TO_HQ_LEGAL"
        text approved_plan_json
        text idempotency_key "UNIQUE with session_id"
        text note
        text signed_at
    }
    CUSTOMER_HANDOFFS {
        text handoff_id PK
        text session_id FK
        text token_hash "UNIQUE, SHA-256"
        text demo_handoff_token "sandbox only"
        text run_id FK
        text master_cif_id "logical ref into Plane B"
        text target_account_id "logical ref into Plane B"
        text source_account_id "logical ref into Plane B"
        text status "PENDING, VERIFIED, EXPIRED, LOCKED_FRAUD, CANCELLED"
        text new_phone_input
        int otp_verified
        int biometric_verified
        int failed_attempts
        text expires_at
        text completed_at
    }
    AUDIT_LOGS {
        text audit_id PK
        text session_id FK
        text run_id
        text task_id "nullable"
        text actor_type
        text actor_id
        text action
        text detail_json
        text prev_hash "hash chain per session"
        text entry_hash
        text created_at
    }
    ESTATE_OUTBOX {
        text outbox_id PK
        text session_id FK
        text run_id FK
        text kind "BALANCE_CONFIRMATION, FAMILY_NOTICE, SETTLEMENT_NOTICE"
        text payload_json
        text status "PENDING, RELEASED"
        text idempotency_key "UNIQUE with session_id"
        text created_at
        text released_at "nullable"
    }
    EXECUTED_IDEMPOTENCY_KEYS {
        text session_id PK
        text idempotency_key PK
        text operation
        text result_json
        text created_at
    }
```

### Plane A constraint notes

| Table | Primary key | Unique | Foreign keys | Indexes |
|-------|-------------|--------|--------------|---------|
| `demo_sessions` | `session_id` | none | none | none |
| `tickets` | `ticket_id` | `(session_id, ticket_id)` | `session_id -> demo_sessions` cascade | `(session_id, status)` |
| `runs` | `run_id` | `(session_id, run_id)` | `session_id -> demo_sessions`; `(session_id, ticket_id) -> tickets`; `(session_id, parent_run_id) -> runs` (all cascade) | `(session_id, updated_at DESC)` |
| `tasks` | `task_id` | `(session_id, idempotency_key)` | `session_id`; `(session_id, run_id) -> runs`; `(session_id, ticket_id) -> tickets` (all cascade) | `(session_id, run_id, status)`; `(status, lease_expires_at)` for the poll loop |
| `saga_steps` | `step_id` | `(session_id, idempotency_key)`; `(run_id, step_index)` | `session_id`; `(session_id, run_id) -> runs` (cascade); `task_id -> tasks` (set null) | none |
| `approvals` | `approval_id` | `(session_id, idempotency_key)` | `session_id`; `(session_id, run_id) -> runs`; `(session_id, ticket_id) -> tickets` (all cascade) | none |
| `customer_handoffs` | `handoff_id` | `token_hash` | `session_id`; `(session_id, run_id) -> runs` (cascade) | `(status, expires_at)` for the TTL reaper |
| `audit_logs` | `audit_id` | none | `session_id -> demo_sessions` (cascade) only | `(session_id, created_at)`; `(session_id, task_id, action)` |
| `estate_outbox` | `outbox_id` | `(session_id, idempotency_key)` | `session_id`; `(session_id, run_id) -> runs` (cascade) | `(session_id, run_id)` |
| `executed_idempotency_keys` | `(session_id, idempotency_key)` | n/a | `session_id -> demo_sessions` (cascade) | none |

Points worth knowing:

- `tickets` has a single-column primary key plus `UNIQUE(session_id, ticket_id)`. The unique constraint is what lets child tables use a composite foreign key. `runs` does the same with `UNIQUE(session_id, run_id)`.
- A `NULL` `parent_run_id` is allowed because SQLite skips composite foreign key checks when any column is `NULL`.
- `audit_logs.run_id` and `audit_logs.task_id` have no foreign key. The log must survive and stay readable even when a related row is gone, and it is written by modules that do not always hold a task.
- `tasks.depends_on_task_id` has no foreign key. The poll query only checks that the dependency has `SUCCEEDED`.
- `saga_steps.task_id` is a single-column foreign key to `tasks(task_id)`, so it is the one reference that is not session-scoped. Current server code does not populate it (saga steps do not run as tasks).
- `executed_idempotency_keys` appears in the Plane A section of `schema.sql`. Only the sandbox adapter writes it, so it works as adapter state.

## 2. Plane B: Fintech Core Sandbox

```mermaid
erDiagram
    DEMO_SESSIONS ||--o{ MASTER_CIFS : isolates
    DEMO_SESSIONS ||--o{ WALLET_ACCOUNTS : isolates
    DEMO_SESSIONS ||--o{ MERCHANTS : isolates

    MASTER_CIFS ||--o{ WALLET_ACCOUNTS : "owns (cif_id)"
    WALLET_ACCOUNTS |o--o{ WALLET_ACCOUNTS : "merged_into_account_id, no FK"
    WALLET_ACCOUNTS ||--o| WALLET_BALANCES : holds
    WALLET_ACCOUNTS ||--o{ LEDGER_ENTRIES : posts
    WALLET_ACCOUNTS ||--o{ PAYLATER_CONTRACTS : owes
    WALLET_ACCOUNTS ||--o{ SAVINGS_BAGS : saves
    WALLET_ACCOUNTS ||--o{ BANK_TOKENS : links
    WALLET_ACCOUNTS ||--o{ ESTATE_OBLIGATIONS : "owes after death"
    WALLET_ACCOUNTS ||--o{ TRANSACTIONS_3WAY : pays
    MERCHANTS ||--o{ TRANSACTIONS_3WAY : receives
    WALLET_ACCOUNTS ||--o{ MONEY_TRAIL_EDGES : "from_account_id"
    WALLET_ACCOUNTS ||--o{ MONEY_TRAIL_EDGES : "to_account_id"

    MASTER_CIFS {
        text session_id PK
        text cif_id PK
        text full_name
        text national_id_12 "PII"
        text legacy_cmnd_9 "PII, nullable"
        text biometric_template_hash
        text kyc_tier
    }
    WALLET_ACCOUNTS {
        text session_id PK
        text account_id PK
        text cif_id FK
        text merged_into_account_id "nullable"
        text phone "PII, UNIQUE with session_id"
        text status "ACTIVE, LOCKED_FOR_MIGRATION, PENDING_PHONE_BINDING, CLOSED_CONSOLIDATED, FROZEN_OUTBOUND, FROZEN_ESTATE_HOLD, CLOSED_ESTATE_SETTLED"
        text device_fingerprint
        int is_recycled_sim
        int ato_risk_score
        int is_sensitive_flagged "VIP or under investigation"
        text sensitive_flag_reason "VIP, UNDER_INVESTIGATION, null"
    }
    WALLET_BALANCES {
        text session_id PK
        text account_id PK
        int available_vnd
        int hold_vnd
    }
    LEDGER_ENTRIES {
        text session_id PK
        text entry_id PK
        text account_id FK
        text direction "DEBIT, CREDIT"
        int amount_vnd
        text ref_idempotency_key "UNIQUE with session_id"
        text created_at
    }
    PAYLATER_CONTRACTS {
        text session_id PK
        text contract_id PK
        text account_id FK
        int active_debt_vnd
        text cic_status
    }
    SAVINGS_BAGS {
        text session_id PK
        text bag_id PK
        text account_id FK
        int balance_vnd
        int pending_withdrawal_vnd
    }
    BANK_TOKENS {
        text session_id PK
        text token_id PK
        text account_id FK
        text bank_code
        text bank_account_no "PII"
        text status "ACTIVE, REVOKED"
    }
    ESTATE_OBLIGATIONS {
        text session_id PK
        text obligation_id PK
        text account_id FK
        text category "PARTNER_LOAN, AUTO_DEBIT_BANK, RECURRING_SUBSCRIPTION, PENDING_DISPUTE_FEE"
        text provider_name
        int amount_vnd
        int has_debit_authorization
        text status "ACTIVE, SUSPENDED_ESTATE, HELD_FOR_DISPUTE, DEDUCTED, CANCELLED"
        text note
    }
    MERCHANTS {
        text session_id PK
        text merchant_id PK
        text business_name
    }
    TRANSACTIONS_3WAY {
        text session_id PK
        text txn_id PK
        text partner_ref_id
        text account_id FK
        text merchant_id FK
        int amount_vnd
        text wallet_ledger_status
        text bank_switch_status
        text merchant_ack_status
        text error_code
        text created_at
    }
    MONEY_TRAIL_EDGES {
        text session_id PK
        text edge_id PK
        text from_account_id FK
        text to_account_id FK
        int amount_vnd
        text timestamp
        int device_shared
        int target_risk_score
    }
```

### Plane B constraint notes

| Table | Primary key | Unique | Composite foreign keys (all `ON DELETE CASCADE`) |
|-------|-------------|--------|--------------------------------------------------|
| `master_cifs` | `(session_id, cif_id)` | none | none (`session_id -> demo_sessions` only) |
| `wallet_accounts` | `(session_id, account_id)` | `(session_id, phone)` | `(session_id, cif_id) -> master_cifs` |
| `wallet_balances` | `(session_id, account_id)` | none | `(session_id, account_id) -> wallet_accounts` |
| `ledger_entries` | `(session_id, entry_id)` | `(session_id, ref_idempotency_key)` | `(session_id, account_id) -> wallet_accounts` |
| `paylater_contracts` | `(session_id, contract_id)` | none | `(session_id, account_id) -> wallet_accounts` |
| `savings_bags` | `(session_id, bag_id)` | none | `(session_id, account_id) -> wallet_accounts` |
| `bank_tokens` | `(session_id, token_id)` | none | `(session_id, account_id) -> wallet_accounts` |
| `estate_obligations` | `(session_id, obligation_id)` | none | `(session_id, account_id) -> wallet_accounts` |
| `merchants` | `(session_id, merchant_id)` | none | none (`session_id -> demo_sessions` only) |
| `transactions_3way` | `(session_id, txn_id)` | none | `(session_id, account_id) -> wallet_accounts`; `(session_id, merchant_id) -> merchants` |
| `money_trail_edges` | `(session_id, edge_id)` | none | `(session_id, from_account_id)` and `(session_id, to_account_id) -> wallet_accounts` |

Points worth knowing:

- `wallet_accounts.merged_into_account_id` has no foreign key. It records a PB1 consolidation target after the fact.
- `wallet_balances`, `ledger_entries`, `paylater_contracts`, `savings_bags`, `bank_tokens`, `estate_obligations`, `transactions_3way` and `money_trail_edges` declare `session_id` without a direct reference to `demo_sessions`. They reach it through `wallet_accounts`, so the cascade still works.
- Money is stored as integer VND. There are no decimals.
- Several columns are PII: `national_id_12`, `legacy_cmnd_9`, `phone`, `bank_account_no`, and `full_name`. `finql/pii-masker.ts` masks them on read for `CSKH_TIER1`.
- `ledger_entries.ref_idempotency_key` is how the adapter makes a transfer replay-safe. A transfer posts two rows (`<id>-D` debit and `<id>-C` credit). A reversal posts a new credit row (`REV-...-C`) keyed `<key>:REV_C` and adjusts `wallet_balances`. It does not delete the original rows.

## 3. Account status lifecycle (`wallet_accounts.status`)

```mermaid
stateDiagram-v2
    [*] --> ACTIVE
    ACTIVE --> LOCKED_FOR_MIGRATION: PB1 step 1 lock
    LOCKED_FOR_MIGRATION --> ACTIVE: compensation unlock
    ACTIVE --> PENDING_PHONE_BINDING: PB1 step 4 stage target
    PENDING_PHONE_BINDING --> ACTIVE: step 5 bind phone
    PENDING_PHONE_BINDING --> ACTIVE: rollback revert stage
    LOCKED_FOR_MIGRATION --> CLOSED_CONSOLIDATED: step 6 soft close
    ACTIVE --> FROZEN_OUTBOUND: PB3 emergency freeze
    ACTIVE --> FROZEN_ESTATE_HOLD: PB4 phase 1 hold
    FROZEN_ESTATE_HOLD --> ACTIVE: revert hold (restores previous status)
    FROZEN_ESTATE_HOLD --> CLOSED_ESTATE_SETTLED: PB4 phase 2 close
    CLOSED_CONSOLIDATED --> [*]
    CLOSED_ESTATE_SETTLED --> [*]
```

Transitions come from the `UPDATE wallet_accounts SET status` statements in `sandbox-adapter.ts`. PB1 touches two accounts: the source account goes `ACTIVE -> LOCKED_FOR_MIGRATION -> CLOSED_CONSOLIDATED`, and the target account goes `ACTIVE -> PENDING_PHONE_BINDING -> ACTIVE`. `revertEstateHoldAndRestoreAutoDebits` restores `previousAccountStatus` from the latest hold record (default `ACTIVE`) and throws `ERR_ESTATE_ALREADY_SETTLED` after Phase 2.

## 4. Logical links between planes

These are plain string values, not foreign keys. Resolution happens through `IFintechCoreAdapter`.

| Plane A column | Plane B target | Set by | Used for |
|----------------|----------------|--------|----------|
| `tickets.subject_ref_id` | `master_cifs.cif_id`, `transactions_3way.txn_id`, `wallet_accounts.account_id` or `merchants.merchant_id`, depending on `playbook_type` | Scenario injection, ticket creation | `resolveSubjectScope`: defines which identifiers a FinQL query may touch |
| `customer_handoffs.master_cif_id` | `master_cifs.cif_id` | PB1 Phase 1 | Biometric match at handoff |
| `customer_handoffs.source_account_id` | `wallet_accounts.account_id` | PB1 Phase 1 | Account A (to be closed) |
| `customer_handoffs.target_account_id` | `wallet_accounts.account_id` | PB1 Phase 1 | Account B (receives the new phone) |
| `tasks.result_payload` (JSON) | any Plane B id | FinQL executor | Raw query output; masked on read |
| `saga_steps.result_json` (JSON) | `ledger_entries.entry_id`, account ids | Saga steps | Inputs to compensation (for example `ledgerEntryId` for reversal) |
| `audit_logs.detail_json` (JSON) | any Plane B id | Many | Evidence trail |
| `approvals.approved_plan_json` (JSON) | account ids, amounts | Approval | The exact plan the approver signed |

Because no foreign key links the planes, deleting or reseeding Plane B rows cannot violate a Plane A constraint. The cost is that dangling references are possible and are caught only at read time by the adapter.

## 5. Audit hash chain

```mermaid
flowchart LR
    G["genesis<br/>prev_hash = 64 zeros"] --> A1["audit 1<br/>prev_hash = genesis"]
    A1 --> A2["audit 2<br/>prev_hash = audit 1 entry_hash"]
    A2 --> A3["audit 3<br/>prev_hash = audit 2 entry_hash"]
```

- One chain per `session_id`. The latest link is the row with the highest `rowid` for the session.
- `entry_hash = SHA-256(prev_hash | session_id | run_id | action | detail_json | created_at)`, joined with `|` (`computeEntryHash` in `db/repositories/audit.repo.ts`). `task_id` and the actor fields are stored but not part of the hash.
- `appendAuditLog()` reads the last `entry_hash` and inserts the next row inside one immediate transaction, so two parallel tasks cannot create two children of the same parent.
- `tests/audit-chain-property.test.ts` covers the chain property.

## 6. Mapping from tables to bounded contexts

| Bounded context | Tables |
|-----------------|--------|
| Access & Session | `demo_sessions` |
| Case & Workflow | `tickets`, `runs`, `tasks` |
| Safe Saga & Approval | `saga_steps`, `approvals`, `estate_outbox` |
| Policy & Decision Support | `tickets.decision_brief_json` (column only) |
| FinQL Investigation | `tasks.ai_spec_json`, `tasks.compiled_finql`, `tasks.result_payload` (columns only) |
| Audit | `audit_logs` |
| Document Forensics | `tasks` rows with `task_type = 'VISION_FORENSICS'` (no table of its own) |
| Customer Handoff | `customer_handoffs` |
| Fintech Core Sandbox | `master_cifs`, `wallet_accounts`, `wallet_balances`, `ledger_entries`, `paylater_contracts`, `savings_bags`, `bank_tokens`, `estate_obligations`, `merchants`, `transactions_3way`, `money_trail_edges`, `executed_idempotency_keys` (adapter state) |
