import crypto from 'node:crypto';
import { expect, vi } from 'vitest';
import type { AiMode, StaffRole, VisionResult, VisionSampleId } from '@shared/types';
import { VISION_SAMPLE_CATALOG } from '@shared/vision-samples';
import { aiRouter } from '@server/ai/provider';
import { countRows, db, http, staff } from './helpers';

/** Shared helpers of the OCR / Vision HTTP tests (O2–O6, O10). Tests run in fallback mode. */

export function analyze(sessionId: string, runId: string, body: Record<string, unknown>, role: StaffRole = 'CSKH_TIER1') {
  return http().post(`/api/runs/${runId}/vision`).set(staff(sessionId, role)).send(body);
}

export function confirm(sessionId: string, runId: string, taskId: string, fields: unknown, role: StaffRole = 'CSKH_TIER1') {
  return http().post(`/api/runs/${runId}/vision/${taskId}/confirm`).set(staff(sessionId, role)).send({ fields });
}

export function sampleTarget(sampleId: VisionSampleId) {
  const entry = VISION_SAMPLE_CATALOG.find((s) => s.id === sampleId);
  if (!entry) throw new Error(`unknown sample ${sampleId}`);
  return entry.target;
}

/** Analyzes a registered sample and expects 201. */
export async function analyzeSample(
  sessionId: string,
  runId: string,
  sampleId: VisionSampleId,
  role: StaffRole = 'CSKH_TIER1',
): Promise<VisionResult> {
  const res = await analyze(sessionId, runId, { target: sampleTarget(sampleId), sampleId }, role);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as VisionResult;
}

/** Confirms and expects 200. */
export async function confirmOk(
  sessionId: string,
  runId: string,
  taskId: string,
  fields: unknown,
  role: StaffRole = 'CSKH_TIER1',
): Promise<VisionResult> {
  const res = await confirm(sessionId, runId, taskId, fields, role);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as VisionResult;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** PNG signature + random bytes: passes the magic-byte check, unique per call. */
export function randomPngBase64(extraBytes = 512): string {
  return Buffer.concat([PNG_SIGNATURE, crypto.randomBytes(extraBytes)]).toString('base64');
}

/** Simulates a real provider answering the OCR call (tests have no BEDROCK_PROXY_URL). */
export function mockModelAnswer(data: unknown, aiMode: AiMode = 'bedrock') {
  return vi.spyOn(aiRouter, 'analyzeImage').mockResolvedValue({ data, aiMode });
}

export interface TaskRow {
  task_id: string;
  task_type: string;
  status: string;
  sensitivity_level: string;
  lease_owner: string | null;
  input_payload: string | null;
  result_payload: string | null;
  compiled_finql: string | null;
  error_code: string | null;
}

export function taskRow(sessionId: string, taskId: string): TaskRow {
  const row = db().prepare('SELECT * FROM tasks WHERE session_id = ? AND task_id = ?').get(sessionId, taskId) as TaskRow | undefined;
  if (!row) throw new Error(`task ${taskId} not found`);
  return row;
}

export function countTasks(sessionId: string, runId: string, taskType: 'FINQL_QUERY' | 'VISION_FORENSICS'): number {
  return countRows(
    'SELECT COUNT(*) AS n FROM tasks WHERE session_id = ? AND run_id = ? AND task_type = ?',
    sessionId,
    runId,
    taskType,
  );
}

export function auditDetails(sessionId: string, action: string): Array<Record<string, unknown>> {
  return (
    db()
      .prepare('SELECT detail_json FROM audit_logs WHERE session_id = ? AND action = ? ORDER BY rowid')
      .all(sessionId, action) as Array<{ detail_json: string }>
  ).map((r) => JSON.parse(r.detail_json) as Record<string, unknown>);
}

/** Every stored text of the session's tasks and audit rows (for "never stored" assertions). */
export function storedText(sessionId: string): string {
  const tasks = db()
    .prepare(
      `SELECT COALESCE(input_payload, '') || COALESCE(result_payload, '') || COALESCE(error_message, '') || COALESCE(ai_spec_json, '') AS t
       FROM tasks WHERE session_id = ?`,
    )
    .all(sessionId) as Array<{ t: string }>;
  const audits = db().prepare('SELECT detail_json AS t FROM audit_logs WHERE session_id = ?').all(sessionId) as Array<{ t: string }>;
  return [...tasks, ...audits].map((r) => r.t).join('\n');
}

export function auditText(sessionId: string): string {
  return (db().prepare('SELECT detail_json AS t FROM audit_logs WHERE session_id = ?').all(sessionId) as Array<{ t: string }>)
    .map((r) => r.t)
    .join('\n');
}
