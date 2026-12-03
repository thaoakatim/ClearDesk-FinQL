-- =============================================================================
-- ClearDesk FinQL — SQLite WAL Unified Schema
-- Bounded Context A: Operational Workflow & Audit Plane
-- Bounded Context B: Fintech Core Sandbox Plane (Scoped by session_id + Composite FKs)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- MIỀN A: FINOPS WORKFLOW, ASYNC TASKS, SEQUENTIAL SAGA & AUDIT PLANE
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS demo_sessions (
  session_id       TEXT PRIMARY KEY,
  created_at       TEXT NOT NULL,
  last_active_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tickets (
  ticket_id           TEXT PRIMARY KEY,
  session_id          TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  -- 'SYSTEM_EVENT' | 'HOTLINE' | 'MERCHANT_PORTAL' | 'COUNTER_ESTATE'
  channel             TEXT NOT NULL,
  -- 'P0_SCAM_FREEZE' | 'P1_CONSOLIDATION' | 'P1_MONEY_STUCK' | 'P2_ESTATE_SETTLEMENT'
  severity            TEXT NOT NULL,
  -- 'PLAYBOOK_1_CONSOLIDATION' | 'PLAYBOOK_2_RECONCILE' | 'PLAYBOOK_3_SCAM_FREEZE' | 'PLAYBOOK_4_ESTATE'
  playbook_type       TEXT NOT NULL,
  status              TEXT NOT NULL,
  subject_ref_id      TEXT NOT NULL,
  title               TEXT NOT NULL,
  description         TEXT NOT NULL,
  decision_brief_json TEXT,
  created_at          TEXT NOT NULL,
  -- Composite-FK target: children reference (session_id, ticket_id) so a row can
  -- never point at a ticket that belongs to another session.
  UNIQUE (session_id, ticket_id)
);
CREATE INDEX IF NOT EXISTS idx_tickets_session ON tickets(session_id, status);

CREATE TABLE IF NOT EXISTS runs (
  run_id           TEXT PRIMARY KEY,
  session_id       TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  ticket_id        TEXT NOT NULL,
  -- same domain as tickets.playbook_type (incl. 'PLAYBOOK_4_ESTATE')
  playbook_type    TEXT NOT NULL,
  -- free text, e.g. 'ESTATE_INTAKE', 'SOC_INSIDER_THREAT_ALERT', 'POST_MORTEM_DRAINING_ALERT'
  trigger_source   TEXT NOT NULL,
  -- 'CSKH_TIER1' | 'RISK_OPS_TIER2' | 'CUSTOMER_HANDOFF'
  initiated_role   TEXT NOT NULL,
  status           TEXT NOT NULL,
  parent_run_id    TEXT,
  -- Retry run: the ROLLED_BACK run this attempt replaces (same ticket, playbook, parent, trigger)
  retry_of_run_id  TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  UNIQUE (session_id, run_id),
  FOREIGN KEY (session_id, ticket_id)
    REFERENCES tickets(session_id, ticket_id) ON DELETE CASCADE,
  -- NULL parent_run_id is allowed (composite FKs are not checked when a column is NULL)
  FOREIGN KEY (session_id, parent_run_id)
    REFERENCES runs(session_id, run_id) ON DELETE CASCADE,
  FOREIGN KEY (session_id, retry_of_run_id)
    REFERENCES runs(session_id, run_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_runs_session ON runs(session_id, updated_at DESC);
-- At most one retry per rolled-back run (NULLs are not compared, so first attempts are unaffected)
CREATE UNIQUE INDEX IF NOT EXISTS idx_runs_retry_of ON runs(session_id, retry_of_run_id);

CREATE TABLE IF NOT EXISTS tasks (
  task_id            TEXT PRIMARY KEY,
  session_id         TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  run_id             TEXT NOT NULL,
  ticket_id          TEXT NOT NULL,
  task_type          TEXT NOT NULL,
  step_order         INTEGER,
  depends_on_task_id TEXT,
  status             TEXT NOT NULL,
  requested_by_role  TEXT NOT NULL,
  sensitivity_level  TEXT NOT NULL DEFAULT 'PII_SENSITIVE',
  idempotency_key    TEXT NOT NULL,
  ai_spec_json       TEXT,
  compiled_finql     TEXT,
  input_payload      TEXT,
  result_payload     TEXT,
  error_code         TEXT,
  error_message      TEXT,
  attempt_count      INTEGER NOT NULL DEFAULT 0,
  max_retries        INTEGER NOT NULL DEFAULT 3,
  lease_owner        TEXT,
  lease_expires_at   TEXT,
  -- Retry backoff: a QUEUED task is not claimed before this instant (NULL = claimable now)
  next_attempt_at    TEXT,
  latency_ms         INTEGER,
  created_at         TEXT NOT NULL,
  started_at         TEXT,
  completed_at       TEXT,
  UNIQUE(session_id, idempotency_key),
  FOREIGN KEY (session_id, run_id)
    REFERENCES runs(session_id, run_id) ON DELETE CASCADE,
  FOREIGN KEY (session_id, ticket_id)
    REFERENCES tickets(session_id, ticket_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tasks_session_run ON tasks(session_id, run_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_queue_poll ON tasks(status, lease_expires_at);

CREATE TABLE IF NOT EXISTS saga_steps (
  step_id            TEXT PRIMARY KEY,
  session_id         TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  run_id             TEXT NOT NULL,
  step_index         INTEGER NOT NULL,
  action_name        TEXT NOT NULL,
  compensate_action  TEXT,
  status             TEXT NOT NULL,
  task_id            TEXT REFERENCES tasks(task_id) ON DELETE SET NULL,
  idempotency_key    TEXT NOT NULL,
  result_json        TEXT,
  error_code         TEXT,
  started_at         TEXT,
  completed_at       TEXT,
  UNIQUE(session_id, idempotency_key),
  UNIQUE(run_id, step_index),
  FOREIGN KEY (session_id, run_id)
    REFERENCES runs(session_id, run_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS approvals (
  approval_id        TEXT PRIMARY KEY,
  session_id         TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  run_id             TEXT NOT NULL,
  ticket_id          TEXT NOT NULL,
  approver_id        TEXT NOT NULL,
  -- 'CSKH_TIER1' | 'RISK_OPS_TIER2'
  approver_role      TEXT NOT NULL,
  -- 'APPROVED' | 'REJECTED' | 'ESCALATE_TO_RISK' | 'SUBMIT_TO_HQ_LEGAL'
  decision           TEXT NOT NULL,
  approved_plan_json TEXT NOT NULL,
  idempotency_key    TEXT NOT NULL,
  note               TEXT,
  signed_at          TEXT NOT NULL,
  UNIQUE(session_id, idempotency_key),
  FOREIGN KEY (session_id, run_id)
    REFERENCES runs(session_id, run_id) ON DELETE CASCADE,
  FOREIGN KEY (session_id, ticket_id)
    REFERENCES tickets(session_id, ticket_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS customer_handoffs (
  handoff_id         TEXT PRIMARY KEY,
  session_id         TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  token_hash         TEXT NOT NULL UNIQUE,
  demo_handoff_token TEXT,
  run_id             TEXT NOT NULL,
  master_cif_id      TEXT NOT NULL,
  target_account_id  TEXT NOT NULL,
  source_account_id  TEXT NOT NULL,
  status             TEXT NOT NULL,
  new_phone_input    TEXT,
  otp_verified       INTEGER NOT NULL DEFAULT 0,
  biometric_verified INTEGER NOT NULL DEFAULT 0,
  failed_attempts    INTEGER NOT NULL DEFAULT 0,
  expires_at         TEXT NOT NULL,
  completed_at       TEXT,
  FOREIGN KEY (session_id, run_id)
    REFERENCES runs(session_id, run_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_handoffs_ttl ON customer_handoffs(status, expires_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  audit_id           TEXT PRIMARY KEY,
  session_id         TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  run_id             TEXT NOT NULL,
  task_id            TEXT,
  actor_type         TEXT NOT NULL,
  actor_id           TEXT NOT NULL,
  action             TEXT NOT NULL,
  detail_json        TEXT NOT NULL,
  prev_hash          TEXT NOT NULL,
  entry_hash         TEXT NOT NULL,
  created_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_session_time ON audit_logs(session_id, created_at);
-- Per-task lookups: one SOC alert per task, PII_UNMASKED_VIEW throttling per (task, actor)
CREATE INDEX IF NOT EXISTS idx_audit_session_task_action ON audit_logs(session_id, task_id, action);

-- PB4 Transactional Outbox: official documents (Giấy xác nhận số dư, Thông báo Gia đình,
-- Thông báo tất toán). Drafted PENDING together with Saga Step 3; only Step 4 sets RELEASED.
CREATE TABLE IF NOT EXISTS estate_outbox (
  outbox_id        TEXT PRIMARY KEY,
  session_id       TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  run_id           TEXT NOT NULL,
  -- 'BALANCE_CONFIRMATION' | 'FAMILY_NOTICE' | 'SETTLEMENT_NOTICE'
  kind             TEXT NOT NULL,
  payload_json     TEXT NOT NULL,
  -- 'PENDING' | 'RELEASED'
  status           TEXT NOT NULL DEFAULT 'PENDING',
  idempotency_key  TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  released_at      TEXT,
  UNIQUE (session_id, idempotency_key),
  FOREIGN KEY (session_id, run_id)
    REFERENCES runs(session_id, run_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_estate_outbox_run ON estate_outbox(session_id, run_id);

CREATE TABLE IF NOT EXISTS executed_idempotency_keys (
  session_id         TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  idempotency_key    TEXT NOT NULL,
  operation          TEXT NOT NULL,
  result_json        TEXT NOT NULL,
  created_at         TEXT NOT NULL,
  PRIMARY KEY (session_id, idempotency_key)
);

-- -----------------------------------------------------------------------------
-- MIỀN B: FINTECH CORE SANDBOX PLANE (KHÓA CHÍNH & KHÓA NGOẠI PHỨC HỢP THEO session_id)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS master_cifs (
  session_id              TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  cif_id                  TEXT NOT NULL,
  full_name               TEXT NOT NULL,
  national_id_12          TEXT NOT NULL,
  legacy_cmnd_9           TEXT,
  biometric_template_hash TEXT NOT NULL,
  kyc_tier                TEXT NOT NULL,
  PRIMARY KEY (session_id, cif_id)
);

CREATE TABLE IF NOT EXISTS wallet_accounts (
  session_id             TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  account_id             TEXT NOT NULL,
  cif_id                 TEXT NOT NULL,
  merged_into_account_id TEXT,
  phone                  TEXT NOT NULL,
  -- 'ACTIVE' | 'LOCKED_FOR_MIGRATION' | 'PENDING_PHONE_BINDING' | 'CLOSED_CONSOLIDATED'
  -- | 'FROZEN_OUTBOUND' | 'FROZEN_ESTATE_HOLD' | 'CLOSED_ESTATE_SETTLED'
  status                 TEXT NOT NULL,
  device_fingerprint     TEXT NOT NULL,
  is_recycled_sim        INTEGER NOT NULL DEFAULT 0,
  ato_risk_score         INTEGER NOT NULL DEFAULT 10,
  is_sensitive_flagged   INTEGER NOT NULL DEFAULT 0,
  sensitive_flag_reason  TEXT,                          -- 'VIP' | 'UNDER_INVESTIGATION' | NULL
  PRIMARY KEY (session_id, account_id),
  UNIQUE (session_id, phone),
  FOREIGN KEY (session_id, cif_id)
    REFERENCES master_cifs(session_id, cif_id) ON DELETE CASCADE
);

-- PB4 Estate Settlement: MoMo obligations of a deceased account holder
CREATE TABLE IF NOT EXISTS estate_obligations (
  session_id              TEXT NOT NULL,
  obligation_id           TEXT NOT NULL,
  account_id              TEXT NOT NULL,
  -- 'PARTNER_LOAN' | 'AUTO_DEBIT_BANK' | 'RECURRING_SUBSCRIPTION' | 'PENDING_DISPUTE_FEE'
  category                TEXT NOT NULL,
  provider_name           TEXT NOT NULL,
  amount_vnd              INTEGER NOT NULL DEFAULT 0,
  has_debit_authorization INTEGER NOT NULL DEFAULT 0,
  -- 'ACTIVE' | 'SUSPENDED_ESTATE' | 'HELD_FOR_DISPUTE' | 'DEDUCTED' | 'CANCELLED'
  status                  TEXT NOT NULL,
  note                    TEXT,
  PRIMARY KEY (session_id, obligation_id),
  FOREIGN KEY (session_id, account_id)
    REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS wallet_balances (
  session_id     TEXT NOT NULL,
  account_id     TEXT NOT NULL,
  available_vnd  INTEGER NOT NULL,
  hold_vnd       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (session_id, account_id),
  FOREIGN KEY (session_id, account_id)
    REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  session_id          TEXT NOT NULL,
  entry_id            TEXT NOT NULL,
  account_id          TEXT NOT NULL,
  direction           TEXT NOT NULL,
  amount_vnd          INTEGER NOT NULL,
  ref_idempotency_key TEXT NOT NULL,
  created_at          TEXT NOT NULL,
  PRIMARY KEY (session_id, entry_id),
  UNIQUE (session_id, ref_idempotency_key),
  FOREIGN KEY (session_id, account_id)
    REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS paylater_contracts (
  session_id      TEXT NOT NULL,
  contract_id     TEXT NOT NULL,
  account_id      TEXT NOT NULL,
  active_debt_vnd INTEGER NOT NULL,
  cic_status      TEXT NOT NULL,
  PRIMARY KEY (session_id, contract_id),
  FOREIGN KEY (session_id, account_id)
    REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS savings_bags (
  session_id             TEXT NOT NULL,
  bag_id                 TEXT NOT NULL,
  account_id             TEXT NOT NULL,
  balance_vnd            INTEGER NOT NULL,
  pending_withdrawal_vnd INTEGER NOT NULL,
  PRIMARY KEY (session_id, bag_id),
  FOREIGN KEY (session_id, account_id)
    REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS bank_tokens (
  session_id      TEXT NOT NULL,
  token_id        TEXT NOT NULL,
  account_id      TEXT NOT NULL,
  bank_code       TEXT NOT NULL,
  bank_account_no TEXT NOT NULL,
  status          TEXT NOT NULL,
  PRIMARY KEY (session_id, token_id),
  FOREIGN KEY (session_id, account_id)
    REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE
);

-- Minimal merchant lookup for PB2 (3-way reconciliation)
CREATE TABLE IF NOT EXISTS merchants (
  session_id    TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  merchant_id   TEXT NOT NULL,
  business_name TEXT NOT NULL,
  PRIMARY KEY (session_id, merchant_id)
);

CREATE TABLE IF NOT EXISTS transactions_3way (
  session_id           TEXT NOT NULL,
  txn_id               TEXT NOT NULL,
  partner_ref_id       TEXT NOT NULL,
  account_id           TEXT NOT NULL,
  merchant_id          TEXT NOT NULL,
  amount_vnd           INTEGER NOT NULL,
  wallet_ledger_status TEXT NOT NULL,
  bank_switch_status   TEXT NOT NULL,
  merchant_ack_status  TEXT NOT NULL,
  error_code           TEXT,
  created_at           TEXT NOT NULL,
  PRIMARY KEY (session_id, txn_id),
  FOREIGN KEY (session_id, account_id)
    REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE,
  FOREIGN KEY (session_id, merchant_id)
    REFERENCES merchants(session_id, merchant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS money_trail_edges (
  session_id        TEXT NOT NULL,
  edge_id           TEXT NOT NULL,
  from_account_id   TEXT NOT NULL,
  to_account_id     TEXT NOT NULL,
  amount_vnd        INTEGER NOT NULL,
  timestamp         TEXT NOT NULL,
  device_shared     INTEGER NOT NULL DEFAULT 0,
  target_risk_score INTEGER NOT NULL,
  PRIMARY KEY (session_id, edge_id),
  FOREIGN KEY (session_id, from_account_id)
    REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE,
  FOREIGN KEY (session_id, to_account_id)
    REFERENCES wallet_accounts(session_id, account_id) ON DELETE CASCADE
);
