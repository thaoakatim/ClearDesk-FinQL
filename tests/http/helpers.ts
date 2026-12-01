import crypto from 'node:crypto';
import type { Server } from 'node:http';
import type Database from 'better-sqlite3';
import request from 'supertest';
import { expect } from 'vitest';
import type { ApproveRunRequest, EstateSettlementEvidence, RunDetailResponse, ScenarioId, StaffRole } from '@shared/types';
import { createApp } from '@server/app';
import { getDb, initDb } from '@server/db/client';
import { getRun, insertTask } from '@server/db/repositories/workflow.repo';

// Never touch ./data/cleardesk.db from tests: the app's DB singleton is in-memory, one per test file.
process.env.SQLITE_DB_PATH = ':memory:';

let server: Server | null = null;

/** One HTTP server per test file over the real Express app (same middleware as production). */
export function http() {
  if (!server) {
    initDb(':memory:');
    server = createApp().listen(0);
  }
  return request(server);
}

export function closeHttp(): void {
  server?.close();
  server = null;
}

export function db(): Database.Database {
  return getDb();
}

export function newSession(label: string): string {
  return `sess-${label}-${crypto.randomUUID()}`;
}

/** TEST-NET-3 address; distinct per caller so tests do not share the 250/IP AI bucket. */
export function testIp(seed: string): string {
  const h = crypto.createHash('sha256').update(seed).digest();
  return `203.0.${h[0]}.${h[1]}`;
}

export function staff(sessionId: string, role: StaffRole = 'CSKH_TIER1'): Record<string, string> {
  return { 'X-Demo-Session': sessionId, 'X-Actor-Role': role, 'X-Forwarded-For': testIp(sessionId) };
}

export async function inject(
  sessionId: string,
  scenarioId: ScenarioId,
  role: StaffRole = 'CSKH_TIER1',
): Promise<{ ticketId: string; runId: string; taskId: string }> {
  const res = await http().post(`/api/sandbox/inject/${scenarioId}`).set(staff(sessionId, role));
  expect(res.status).toBe(201);
  return res.body as { ticketId: string; runId: string; taskId: string };
}

export function approve(
  sessionId: string,
  runId: string,
  role: StaffRole,
  body: Partial<ApproveRunRequest> & Pick<ApproveRunRequest, 'decision'>,
) {
  return http()
    .post(`/api/runs/${runId}/approve`)
    .set(staff(sessionId, role))
    .send({ idempotencyKey: `approve:${runId}:${body.decision}:${crypto.randomUUID()}`, ...body });
}

export async function runDetail(sessionId: string, runId: string, role: StaffRole = 'CSKH_TIER1'): Promise<RunDetailResponse> {
  const res = await http().get(`/api/runs/${runId}`).set(staff(sessionId, role));
  expect(res.status).toBe(200);
  return res.body as RunDetailResponse;
}

export function balance(sessionId: string, accountId: string): { available_vnd: number; hold_vnd: number } {
  return db()
    .prepare('SELECT available_vnd, hold_vnd FROM wallet_balances WHERE session_id = ? AND account_id = ?')
    .get(sessionId, accountId) as { available_vnd: number; hold_vnd: number };
}

export function accountStatus(sessionId: string, accountId: string): string {
  return (
    db()
      .prepare('SELECT status FROM wallet_accounts WHERE session_id = ? AND account_id = ?')
      .get(sessionId, accountId) as { status: string }
  ).status;
}

export function countRows(sql: string, ...params: unknown[]): number {
  return (db().prepare(sql).get(...params) as { n: number }).n;
}

/**
 * Stands in for the OCR confirm step (O5): a SUCCEEDED VISION_FORENSICS task whose result carries the
 * human-confirmed notarized agreement. This is the only Phase 2 evidence the server accepts.
 */
export function confirmEstateEvidence(sessionId: string, runId: string, evidence: EstateSettlementEvidence): string {
  const run = getRun(db(), sessionId, runId);
  if (!run) throw new Error(`run ${runId} not found`);
  const taskId = `TSK-OCR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  insertTask(db(), {
    sessionId,
    taskId,
    runId,
    ticketId: run.ticket_id,
    taskType: 'VISION_FORENSICS',
    status: 'SUCCEEDED',
    requestedByRole: 'CSKH_TIER1',
    idempotencyKey: `vision:${taskId}`,
    inputPayload: { actorId: 'staff-cskh_tier1', source: 'TEST_OCR_CONFIRM' },
    createdAt: new Date().toISOString(),
  });
  db()
    .prepare("UPDATE tasks SET result_payload = ?, sensitivity_level = 'PII_SENSITIVE' WHERE task_id = ?")
    .run(JSON.stringify({ ocrMode: 'SAMPLE_CANNED', confirmedEvidence: evidence }), taskId);
  return taskId;
}

/** Ground truth of the notarized sample (fallback.provider.ts / O1): 18 days of notice, 60% + 40%. */
export const NOTARIZED_SAMPLE: EstateSettlementEvidence = {
  noticeStartDate: '2026-11-19',
  notarizedDate: '2026-12-07',
  heirs: [
    { fullName: 'Võ Thị Lan', nationalId: '079165001201', sharePercent: 60 },
    { fullName: 'Võ Minh Khôi', nationalId: '079192001202', sharePercent: 40 },
  ],
};
