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
  channel             TEXT NOT NULL,
  severity            TEXT NOT NULL,
  playbook_type       TEXT NOT NULL,
  status              TEXT NOT NULL,
  subject_ref_id      TEXT NOT NULL,
  title               TEXT NOT NULL,
  description         TEXT NOT NULL,
  decision_brief_json TEXT,
  created_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tickets_session ON tickets(session_id, status);

CREATE TABLE IF NOT EXISTS runs (
  run_id           TEXT PRIMARY KEY,
  session_id       TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  ticket_id        TEXT NOT NULL REFERENCES tickets(ticket_id) ON DELETE CASCADE,
  playbook_type    TEXT NOT NULL,
  trigger_source   TEXT NOT NULL,
  initiated_role   TEXT NOT NULL,
  status           TEXT NOT NULL,
  parent_run_id    TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_runs_session ON runs(session_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS tasks (
  task_id            TEXT PRIMARY KEY,
  session_id         TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  run_id             TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  ticket_id          TEXT NOT NULL REFERENCES tickets(ticket_id) ON DELETE CASCADE,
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
  latency_ms         INTEGER,
  created_at         TEXT NOT NULL,
  started_at         TEXT,
  completed_at       TEXT,
  UNIQUE(session_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_tasks_session_run ON tasks(session_id, run_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_queue_poll ON tasks(status, lease_expires_at);

CREATE TABLE IF NOT EXISTS saga_steps (
  step_id            TEXT PRIMARY KEY,
  session_id         TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  run_id             TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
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
  UNIQUE(run_id, step_index)
);

CREATE TABLE IF NOT EXISTS approvals (
  approval_id        TEXT PRIMARY KEY,
  session_id         TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  run_id             TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  ticket_id          TEXT NOT NULL REFERENCES tickets(ticket_id) ON DELETE CASCADE,
  approver_id        TEXT NOT NULL,
  approver_role      TEXT NOT NULL,
  decision           TEXT NOT NULL,
  approved_plan_json TEXT NOT NULL,
  idempotency_key    TEXT NOT NULL,
  note               TEXT,
  signed_at          TEXT NOT NULL,
  UNIQUE(session_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS customer_handoffs (
  handoff_id         TEXT PRIMARY KEY,
  session_id         TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  token_hash         TEXT NOT NULL UNIQUE,
  demo_handoff_token TEXT,
  run_id             TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
  master_cif_id      TEXT NOT NULL,
  target_account_id  TEXT NOT NULL,
  source_account_id  TEXT NOT NULL,
  status             TEXT NOT NULL,
  new_phone_input    TEXT,
  otp_verified       INTEGER NOT NULL DEFAULT 0,
  biometric_verified INTEGER NOT NULL DEFAULT 0,
  failed_attempts    INTEGER NOT NULL DEFAULT 0,
  expires_at         TEXT NOT NULL,
  completed_at       TEXT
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
  status                 TEXT NOT NULL,
  device_fingerprint     TEXT NOT NULL,
  is_recycled_sim        INTEGER NOT NULL DEFAULT 0,
  ato_risk_score         INTEGER NOT NULL DEFAULT 10,
  PRIMARY KEY (session_id, account_id),
  UNIQUE (session_id, phone),
  FOREIGN KEY (session_id, cif_id)
    REFERENCES master_cifs(session_id, cif_id) ON DELETE CASCADE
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

CREATE TABLE IF NOT EXISTS merchants_kyb (
  session_id             TEXT NOT NULL REFERENCES demo_sessions(session_id) ON DELETE CASCADE,
  merchant_id            TEXT NOT NULL,
  business_name          TEXT NOT NULL,
  owner_name             TEXT NOT NULL,
  owner_cccd             TEXT NOT NULL,
  tax_code               TEXT NOT NULL,
  address                TEXT NOT NULL,
  storefront_image_ref   TEXT NOT NULL,
  shared_device_accounts INTEGER NOT NULL DEFAULT 1,
  kyb_status             TEXT NOT NULL,
  assigned_devices       TEXT NOT NULL,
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
    REFERENCES merchants_kyb(session_id, merchant_id) ON DELETE CASCADE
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
