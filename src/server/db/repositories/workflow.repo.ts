import type Database from 'better-sqlite3';
import type {
  Approval,
  ChildRunSummary,
  CustomerHandoff,
  DecisionBrief,
  PlaybookType,
  Run,
  SagaStep,
  Task,
  Ticket,
  TicketListItem,
} from '@shared/types';

function parseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  return JSON.parse(raw) as T;
}

// -----------------------------------------------------------------------------
// Session scoping guards
// Every Workflow_Plane write that references a parent ticket/run checks that the
// parent exists in the SAME session first. schema.sql backs this with composite
// FKs (session_id, ticket_id) / (session_id, run_id); the guard gives a clear
// error code and also protects databases created before those FKs existed.
// -----------------------------------------------------------------------------

export class CrossSessionReferenceError extends Error {
  readonly code = 'ERR_CROSS_SESSION_REFERENCE' as const;

  constructor(entity: 'ticket' | 'run', id: string, detail = 'does not belong to this session') {
    super(`ERR_CROSS_SESSION_REFERENCE: ${entity} "${id}" ${detail}.`);
    this.name = 'CrossSessionReferenceError';
  }
}

export function assertTicketInSession(db: Database.Database, sessionId: string, ticketId: string): void {
  const row = db
    .prepare('SELECT 1 AS ok FROM tickets WHERE session_id = ? AND ticket_id = ?')
    .get(sessionId, ticketId);
  if (!row) {
    throw new CrossSessionReferenceError('ticket', ticketId);
  }
}

/** Returns the run's ticket_id; throws if the run is not in `sessionId`. */
export function assertRunInSession(
  db: Database.Database,
  sessionId: string,
  runId: string,
  expectedTicketId?: string,
): { ticket_id: string } {
  const row = db
    .prepare('SELECT ticket_id FROM runs WHERE session_id = ? AND run_id = ?')
    .get(sessionId, runId) as { ticket_id: string } | undefined;
  if (!row) {
    throw new CrossSessionReferenceError('run', runId);
  }
  if (expectedTicketId !== undefined && row.ticket_id !== expectedTicketId) {
    throw new CrossSessionReferenceError('run', runId, `is not linked to ticket "${expectedTicketId}"`);
  }
  return row;
}

// -----------------------------------------------------------------------------
// Session-scoped writes
// -----------------------------------------------------------------------------

export interface InsertTicketInput {
  sessionId: string;
  ticketId: string;
  channel: Ticket['channel'];
  severity: Ticket['severity'];
  playbookType: Ticket['playbook_type'];
  status: Ticket['status'];
  subjectRefId: string;
  title: string;
  description: string;
  createdAt: string;
}

export function insertTicket(db: Database.Database, input: InsertTicketInput): void {
  db.prepare(
    `INSERT INTO tickets (
       ticket_id, session_id, channel, severity, playbook_type, status,
       subject_ref_id, title, description, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.ticketId,
    input.sessionId,
    input.channel,
    input.severity,
    input.playbookType,
    input.status,
    input.subjectRefId,
    input.title,
    input.description,
    input.createdAt,
  );
}

const RUN_COLUMNS = `run_id, session_id, ticket_id, playbook_type, trigger_source,
              initiated_role, status, parent_run_id, retry_of_run_id, created_at, updated_at`;

export interface InsertRunInput {
  sessionId: string;
  runId: string;
  ticketId: string;
  playbookType: Run['playbook_type'];
  triggerSource: string;
  initiatedRole: Run['initiated_role'];
  status: Run['status'];
  parentRunId?: string | null;
  /** Retry run: the ROLLED_BACK run it replaces. */
  retryOfRunId?: string | null;
  createdAt: string;
}

export function insertRun(db: Database.Database, input: InsertRunInput): void {
  const tx = db.transaction(() => {
    assertTicketInSession(db, input.sessionId, input.ticketId);
    if (input.parentRunId) {
      assertRunInSession(db, input.sessionId, input.parentRunId);
    }
    if (input.retryOfRunId) {
      assertRunInSession(db, input.sessionId, input.retryOfRunId, input.ticketId);
    }
    db.prepare(
      `INSERT INTO runs (
         run_id, session_id, ticket_id, playbook_type, trigger_source,
         initiated_role, status, parent_run_id, retry_of_run_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.runId,
      input.sessionId,
      input.ticketId,
      input.playbookType,
      input.triggerSource,
      input.initiatedRole,
      input.status,
      input.parentRunId ?? null,
      input.retryOfRunId ?? null,
      input.createdAt,
      input.createdAt,
    );
  });
  tx();
}

export interface InsertTaskInput {
  sessionId: string;
  taskId: string;
  runId: string;
  ticketId: string;
  taskType: Task['task_type'];
  stepOrder?: number | null;
  status: Task['status'];
  requestedByRole: Task['requested_by_role'];
  idempotencyKey: string;
  aiSpec?: Record<string, unknown> | null;
  compiledFinql?: string | null;
  /** Free-form task input, e.g. `{ actorId }` of the staff member who issued a FinQL query. */
  inputPayload?: Record<string, unknown> | null;
  createdAt: string;
}

export function insertTask(db: Database.Database, input: InsertTaskInput): void {
  const tx = db.transaction(() => {
    assertRunInSession(db, input.sessionId, input.runId, input.ticketId);
    db.prepare(
      `INSERT INTO tasks (
         task_id, session_id, run_id, ticket_id, task_type, step_order, status,
         requested_by_role, idempotency_key, ai_spec_json, compiled_finql, input_payload, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.taskId,
      input.sessionId,
      input.runId,
      input.ticketId,
      input.taskType,
      input.stepOrder ?? null,
      input.status,
      input.requestedByRole,
      input.idempotencyKey,
      input.aiSpec ? JSON.stringify(input.aiSpec) : null,
      input.compiledFinql ?? null,
      input.inputPayload ? JSON.stringify(input.inputPayload) : null,
      input.createdAt,
    );
  });
  tx();
}

/**
 * Copies a finished task (status, sensitivity, payloads) to another run of the same session and
 * ticket. Used to carry human-confirmed OCR evidence over to a retry run.
 */
export function cloneTaskToRun(
  db: Database.Database,
  sessionId: string,
  source: Task,
  target: { taskId: string; runId: string; idempotencyKey: string; createdAt: string },
): void {
  assertRunInSession(db, sessionId, target.runId, source.ticket_id);
  db.prepare(
    `INSERT INTO tasks (
       task_id, session_id, run_id, ticket_id, task_type, step_order, status, requested_by_role,
       sensitivity_level, idempotency_key, ai_spec_json, compiled_finql, input_payload, result_payload,
       attempt_count, latency_ms, created_at, started_at, completed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    target.taskId,
    sessionId,
    target.runId,
    source.ticket_id,
    source.task_type,
    source.step_order,
    source.status,
    source.requested_by_role,
    source.sensitivity_level,
    target.idempotencyKey,
    source.ai_spec_json ? JSON.stringify(source.ai_spec_json) : null,
    source.compiled_finql,
    JSON.stringify({ ...(source.input_payload ?? {}), carriedOverFromTaskId: source.task_id }),
    source.result_payload ? JSON.stringify(source.result_payload) : null,
    source.attempt_count,
    source.latency_ms,
    target.createdAt,
    source.started_at,
    source.completed_at,
  );
}

export interface InsertDependentTaskInput extends InsertTaskInput {
  /** The task may only be claimed once this task SUCCEEDED. */
  dependsOnTaskId: string;
  sensitivityLevel: Task['sensitivity_level'];
}

/**
 * Inserts a task that runs after `dependsOnTaskId`, at most once per (session_id, idempotency_key).
 * When the key already exists nothing is written and the existing task id is returned.
 */
export function insertDependentTaskOnce(
  db: Database.Database,
  input: InsertDependentTaskInput,
): { taskId: string; created: boolean } {
  const tx = db.transaction((): { taskId: string; created: boolean } => {
    assertRunInSession(db, input.sessionId, input.runId, input.ticketId);
    const inserted = db
      .prepare(
        `INSERT INTO tasks (
           task_id, session_id, run_id, ticket_id, task_type, step_order, depends_on_task_id, status,
           requested_by_role, sensitivity_level, idempotency_key, ai_spec_json, compiled_finql, input_payload, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (session_id, idempotency_key) DO NOTHING`,
      )
      .run(
        input.taskId,
        input.sessionId,
        input.runId,
        input.ticketId,
        input.taskType,
        input.stepOrder ?? null,
        input.dependsOnTaskId,
        input.status,
        input.requestedByRole,
        input.sensitivityLevel,
        input.idempotencyKey,
        input.aiSpec ? JSON.stringify(input.aiSpec) : null,
        input.compiledFinql ?? null,
        input.inputPayload ? JSON.stringify(input.inputPayload) : null,
        input.createdAt,
      );
    if (inserted.changes > 0) return { taskId: input.taskId, created: true };
    const existing = db
      .prepare('SELECT task_id FROM tasks WHERE session_id = ? AND idempotency_key = ?')
      .get(input.sessionId, input.idempotencyKey) as { task_id: string };
    return { taskId: existing.task_id, created: false };
  });
  return tx();
}

/** Stores the ticket's Decision Brief (H5), scoped by session_id. Returns rows changed. */
export function updateTicketDecisionBrief(
  db: Database.Database,
  sessionId: string,
  ticketId: string,
  brief: DecisionBrief,
): number {
  return db
    .prepare('UPDATE tickets SET decision_brief_json = ? WHERE session_id = ? AND ticket_id = ?')
    .run(JSON.stringify(brief), sessionId, ticketId).changes;
}

export interface InsertSagaStepInput {
  sessionId: string;
  stepId: string;
  runId: string;
  stepIndex: number;
  actionName: string;
  compensateAction: string | null;
  idempotencyKey: string;
}

export function insertSagaStep(db: Database.Database, input: InsertSagaStepInput): void {
  const tx = db.transaction(() => {
    assertRunInSession(db, input.sessionId, input.runId);
    db.prepare(
      `INSERT INTO saga_steps (
         step_id, session_id, run_id, step_index, action_name, compensate_action, status, idempotency_key
       ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
    ).run(
      input.stepId,
      input.sessionId,
      input.runId,
      input.stepIndex,
      input.actionName,
      input.compensateAction,
      input.idempotencyKey,
    );
  });
  tx();
}

export interface InsertApprovalInput {
  sessionId: string;
  approvalId: string;
  runId: string;
  ticketId: string;
  approverId: string;
  approverRole: Approval['approver_role'];
  decision: Approval['decision'];
  approvedPlan: string[];
  idempotencyKey: string;
  note: string | null;
  signedAt: string;
}

export function insertApproval(db: Database.Database, input: InsertApprovalInput): void {
  const tx = db.transaction(() => {
    assertRunInSession(db, input.sessionId, input.runId, input.ticketId);
    db.prepare(
      `INSERT INTO approvals (
         approval_id, session_id, run_id, ticket_id, approver_id, approver_role,
         decision, approved_plan_json, idempotency_key, note, signed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.approvalId,
      input.sessionId,
      input.runId,
      input.ticketId,
      input.approverId,
      input.approverRole,
      input.decision,
      JSON.stringify(input.approvedPlan),
      input.idempotencyKey,
      input.note,
      input.signedAt,
    );
  });
  tx();
}

export interface InsertCustomerHandoffInput {
  sessionId: string;
  handoffId: string;
  tokenHash: string;
  demoHandoffToken: string | null;
  runId: string;
  masterCifId: string;
  targetAccountId: string;
  sourceAccountId: string;
  expiresAt: string;
}

export function insertCustomerHandoff(db: Database.Database, input: InsertCustomerHandoffInput): void {
  const tx = db.transaction(() => {
    assertRunInSession(db, input.sessionId, input.runId);
    db.prepare(
      `INSERT INTO customer_handoffs (
         handoff_id, session_id, token_hash, demo_handoff_token, run_id,
         master_cif_id, target_account_id, source_account_id, status, expires_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`,
    ).run(
      input.handoffId,
      input.sessionId,
      input.tokenHash,
      input.demoHandoffToken,
      input.runId,
      input.masterCifId,
      input.targetAccountId,
      input.sourceAccountId,
      input.expiresAt,
    );
  });
  tx();
}

/** Scoped by session_id: a run id from another session matches no row. Returns rows changed. */
export function updateRunStatus(
  db: Database.Database,
  sessionId: string,
  runId: string,
  status: Run['status'],
  updatedAt: string,
): number {
  return db
    .prepare('UPDATE runs SET status = ?, updated_at = ? WHERE session_id = ? AND run_id = ?')
    .run(status, updatedAt, sessionId, runId).changes;
}

/** Updates the ticket that owns `runId`, resolving both inside `sessionId`. Returns rows changed. */
export function updateTicketStatusForRun(
  db: Database.Database,
  sessionId: string,
  runId: string,
  status: Ticket['status'],
): number {
  return db
    .prepare(
      `UPDATE tickets SET status = ?
       WHERE session_id = ?
         AND ticket_id = (SELECT ticket_id FROM runs WHERE session_id = ? AND run_id = ?)`,
    )
    .run(status, sessionId, sessionId, runId).changes;
}

export interface SagaStepPatch {
  status: SagaStep['status'];
  /** Merged with COALESCE: `null` keeps the stored value. */
  resultJson?: Record<string, unknown> | null;
  errorCode?: string | null;
  /** Only written if started_at is still NULL. */
  startedAt?: string;
  completedAt?: string | null;
}

/** Scoped by session_id; target either one step by id or one step by (run_id, step_index). */
export function updateSagaStep(
  db: Database.Database,
  sessionId: string,
  target: { stepId: string } | { runId: string; stepIndex: number },
  patch: SagaStepPatch,
): number {
  const sets = ['status = ?'];
  const params: unknown[] = [patch.status];
  if (patch.resultJson !== undefined) {
    sets.push('result_json = COALESCE(?, result_json)');
    params.push(patch.resultJson ? JSON.stringify(patch.resultJson) : null);
  }
  if (patch.errorCode !== undefined) {
    sets.push('error_code = ?');
    params.push(patch.errorCode);
  }
  if (patch.startedAt !== undefined) {
    sets.push('started_at = COALESCE(started_at, ?)');
    params.push(patch.startedAt);
  }
  if (patch.completedAt !== undefined) {
    sets.push('completed_at = ?');
    params.push(patch.completedAt);
  }

  const where =
    'stepId' in target ? 'session_id = ? AND step_id = ?' : 'session_id = ? AND run_id = ? AND step_index = ?';
  const whereParams =
    'stepId' in target ? [sessionId, target.stepId] : [sessionId, target.runId, target.stepIndex];

  return db.prepare(`UPDATE saga_steps SET ${sets.join(', ')} WHERE ${where}`).run(...params, ...whereParams)
    .changes;
}

/** Tickets of the session, newest first, each with its most recent top-level run (H11 `latest_run_id`). */
export function listTickets(db: Database.Database, sessionId: string): TicketListItem[] {
  const rows = db
    .prepare(
      `SELECT t.ticket_id, t.session_id, t.channel, t.severity, t.playbook_type, t.status,
              t.subject_ref_id, t.title, t.description, t.decision_brief_json, t.created_at,
              (SELECT r.run_id FROM runs r
               WHERE r.session_id = t.session_id AND r.ticket_id = t.ticket_id AND r.parent_run_id IS NULL
               ORDER BY r.created_at DESC, r.rowid DESC
               LIMIT 1) AS latest_run_id
       FROM tickets t
       WHERE t.session_id = ?
       ORDER BY t.created_at DESC, t.rowid DESC`,
    )
    .all(sessionId) as Array<Omit<TicketListItem, 'decision_brief_json'> & { decision_brief_json: string | null }>;

  return rows.map((r) => ({
    ...r,
    decision_brief_json: parseJson<DecisionBrief>(r.decision_brief_json),
  }));
}

export function getTicket(db: Database.Database, sessionId: string, ticketId: string): Ticket | null {
  const row = db
    .prepare(
      `SELECT ticket_id, session_id, channel, severity, playbook_type, status,
              subject_ref_id, title, description, decision_brief_json, created_at
       FROM tickets
       WHERE session_id = ? AND ticket_id = ?`,
    )
    .get(sessionId, ticketId) as
    | (Omit<Ticket, 'decision_brief_json'> & { decision_brief_json: string | null })
    | undefined;

  if (!row) return null;
  return {
    ...row,
    decision_brief_json: parseJson<DecisionBrief>(row.decision_brief_json),
  };
}

export function getRun(db: Database.Database, sessionId: string, runId: string): Run | null {
  const row = db
    .prepare(
      `SELECT ${RUN_COLUMNS}
       FROM runs
       WHERE session_id = ? AND run_id = ?`,
    )
    .get(sessionId, runId) as Run | undefined;

  return row ?? null;
}

/** The retry run opened for `runId` after it rolled back (at most one, see idx_runs_retry_of). */
export function findRetryRun(db: Database.Database, sessionId: string, runId: string): Run | null {
  const row = db
    .prepare(`SELECT ${RUN_COLUMNS} FROM runs WHERE session_id = ? AND retry_of_run_id = ?`)
    .get(sessionId, runId) as Run | undefined;
  return row ?? null;
}

/** Runs of one status across every session (startup recovery). */
export function listRunsByStatus(db: Database.Database, status: Run['status']): Run[] {
  return db.prepare(`SELECT ${RUN_COLUMNS} FROM runs WHERE status = ? ORDER BY rowid ASC`).all(status) as Run[];
}

/** Child runs opened from `parentRunId` (e.g. the PB3 run of a PB1 ATO case), oldest first. */
export function listChildRuns(db: Database.Database, sessionId: string, parentRunId: string): ChildRunSummary[] {
  return db
    .prepare(
      `SELECT run_id, playbook_type, status, trigger_source, created_at
       FROM runs
       WHERE session_id = ? AND parent_run_id = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(sessionId, parentRunId) as ChildRunSummary[];
}

/** Latest child of that playbook: after a child rolled back, its retry run is the current one. */
export function findChildRun(
  db: Database.Database,
  sessionId: string,
  parentRunId: string,
  playbookType: PlaybookType,
): Run | null {
  const row = db
    .prepare(
      `SELECT ${RUN_COLUMNS}
       FROM runs
       WHERE session_id = ? AND parent_run_id = ? AND playbook_type = ?
       ORDER BY rowid DESC
       LIMIT 1`,
    )
    .get(sessionId, parentRunId, playbookType) as Run | undefined;
  return row ?? null;
}

type TaskRow = Omit<Task, 'ai_spec_json' | 'input_payload' | 'result_payload'> & {
  ai_spec_json: string | null;
  input_payload: string | null;
  result_payload: string | null;
};

function mapTaskRow(r: TaskRow): Task {
  return {
    ...r,
    ai_spec_json: parseJson<Record<string, unknown>>(r.ai_spec_json),
    input_payload: parseJson<Record<string, unknown>>(r.input_payload),
    result_payload: parseJson<Record<string, unknown>>(r.result_payload),
  };
}

export function getTask(db: Database.Database, sessionId: string, taskId: string): Task | null {
  const row = db.prepare('SELECT * FROM tasks WHERE session_id = ? AND task_id = ?').get(sessionId, taskId) as
    | TaskRow
    | undefined;
  return row ? mapTaskRow(row) : null;
}

export function listTasks(
  db: Database.Database,
  sessionId: string,
  filters?: { runId?: string; status?: string },
): Task[] {
  const clauses = ['session_id = ?'];
  const params: unknown[] = [sessionId];

  if (filters?.runId) {
    clauses.push('run_id = ?');
    params.push(filters.runId);
  }
  if (filters?.status) {
    clauses.push('status = ?');
    params.push(filters.status);
  }

  const rows = db
    .prepare(
      `SELECT * FROM tasks
       WHERE ${clauses.join(' AND ')}
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(...params) as TaskRow[];

  return rows.map(mapTaskRow);
}

export function listSagaSteps(db: Database.Database, sessionId: string, runId: string): SagaStep[] {
  const rows = db
    .prepare(
      `SELECT * FROM saga_steps
       WHERE session_id = ? AND run_id = ?
       ORDER BY step_index ASC`,
    )
    .all(sessionId, runId) as Array<Omit<SagaStep, 'result_json'> & { result_json: string | null }>;

  return rows.map((r) => ({
    ...r,
    result_json: parseJson<Record<string, unknown>>(r.result_json),
  }));
}

type ApprovalRow = Omit<Approval, 'approved_plan_json'> & { approved_plan_json: string };

function mapApprovalRow(r: ApprovalRow): Approval {
  return { ...r, approved_plan_json: JSON.parse(r.approved_plan_json) as string[] };
}

export function listApprovals(db: Database.Database, sessionId: string, runId: string): Approval[] {
  const rows = db
    .prepare(
      `SELECT * FROM approvals
       WHERE session_id = ? AND run_id = ?
       ORDER BY signed_at ASC, rowid ASC`,
    )
    .all(sessionId, runId) as ApprovalRow[];

  return rows.map(mapApprovalRow);
}

export function getApprovalByIdempotencyKey(
  db: Database.Database,
  sessionId: string,
  idempotencyKey: string,
): Approval | null {
  const row = db
    .prepare('SELECT * FROM approvals WHERE session_id = ? AND idempotency_key = ?')
    .get(sessionId, idempotencyKey) as ApprovalRow | undefined;
  return row ? mapApprovalRow(row) : null;
}

/** First approval recorded for (run_id, decision): the idempotency anchor for double-clicks. */
export function findApprovalByDecision(
  db: Database.Database,
  sessionId: string,
  runId: string,
  decision: Approval['decision'],
): Approval | null {
  const row = db
    .prepare(
      `SELECT * FROM approvals
       WHERE session_id = ? AND run_id = ? AND decision = ?
       ORDER BY rowid ASC
       LIMIT 1`,
    )
    .get(sessionId, runId, decision) as ApprovalRow | undefined;
  return row ? mapApprovalRow(row) : null;
}

export function getHandoffByRun(
  db: Database.Database,
  sessionId: string,
  runId: string,
): CustomerHandoff | null {
  const row = db
    .prepare('SELECT * FROM customer_handoffs WHERE session_id = ? AND run_id = ?')
    .get(sessionId, runId) as
    | (Omit<CustomerHandoff, 'otp_verified' | 'biometric_verified'> & {
        otp_verified: number;
        biometric_verified: number;
      })
    | undefined;

  if (!row) return null;
  return {
    ...row,
    otp_verified: Boolean(row.otp_verified),
    biometric_verified: Boolean(row.biometric_verified),
  };
}

/** Resolves session_id directly from token_hash so Handoff links work without X-Demo-Session header. */
export function getHandoffByTokenHash(db: Database.Database, tokenHash: string): CustomerHandoff | null {
  const row = db
    .prepare('SELECT * FROM customer_handoffs WHERE token_hash = ?')
    .get(tokenHash) as
    | (Omit<CustomerHandoff, 'otp_verified' | 'biometric_verified'> & {
        otp_verified: number;
        biometric_verified: number;
      })
    | undefined;

  if (!row) return null;
  return {
    ...row,
    otp_verified: Boolean(row.otp_verified),
    biometric_verified: Boolean(row.biometric_verified),
  };
}
