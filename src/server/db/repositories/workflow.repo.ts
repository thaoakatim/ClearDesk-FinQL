import type Database from 'better-sqlite3';
import type {
  Approval,
  CustomerHandoff,
  DecisionBrief,
  Run,
  SagaStep,
  Task,
  Ticket,
} from '@shared/types';

function parseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  return JSON.parse(raw) as T;
}

export function listTickets(db: Database.Database, sessionId: string): Ticket[] {
  const rows = db
    .prepare(
      `SELECT ticket_id, session_id, channel, severity, playbook_type, status,
              subject_ref_id, title, description, decision_brief_json, created_at
       FROM tickets
       WHERE session_id = ?
       ORDER BY created_at DESC`,
    )
    .all(sessionId) as Array<Omit<Ticket, 'decision_brief_json'> & { decision_brief_json: string | null }>;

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
      `SELECT run_id, session_id, ticket_id, playbook_type, trigger_source,
              initiated_role, status, parent_run_id, created_at, updated_at
       FROM runs
       WHERE session_id = ? AND run_id = ?`,
    )
    .get(sessionId, runId) as Run | undefined;

  return row ?? null;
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
       ORDER BY created_at ASC`,
    )
    .all(...params) as Array<
    Omit<Task, 'ai_spec_json' | 'input_payload' | 'result_payload'> & {
      ai_spec_json: string | null;
      input_payload: string | null;
      result_payload: string | null;
    }
  >;

  return rows.map((r) => ({
    ...r,
    ai_spec_json: parseJson<Record<string, unknown>>(r.ai_spec_json),
    input_payload: parseJson<Record<string, unknown>>(r.input_payload),
    result_payload: parseJson<Record<string, unknown>>(r.result_payload),
  }));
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

export function listApprovals(db: Database.Database, sessionId: string, runId: string): Approval[] {
  const rows = db
    .prepare(
      `SELECT * FROM approvals
       WHERE session_id = ? AND run_id = ?
       ORDER BY signed_at ASC`,
    )
    .all(sessionId, runId) as Array<Omit<Approval, 'approved_plan_json'> & { approved_plan_json: string }>;

  return rows.map((r) => ({
    ...r,
    approved_plan_json: JSON.parse(r.approved_plan_json) as string[],
  }));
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
