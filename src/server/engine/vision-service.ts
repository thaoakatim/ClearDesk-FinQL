import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import type {
  AiMode,
  AuditLog,
  BillOcrFields,
  PlaybookType,
  Run,
  SensitivityLevel,
  StaffRole,
  Task,
  Ticket,
  VisionImageMimeType,
  VisionOcrFields,
  VisionTarget,
} from '@shared/types';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import type { FinQLQuerySpec } from '@shared/finql/spec';
import { can, PERMISSION_MATRIX } from '@shared/permissions';
import { createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { sampleFilePath, type VisionSampleEntry } from '@server/ai/sample-registry';
import { analyzeBillForensics, analyzeEstateDocuments } from '@server/ai/vision-analyzer';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { getRun, getTask, getTicket, insertTask } from '@server/db/repositories/workflow.repo';
import { publishAudit, publishRunUpdated, publishTaskUpdated } from './run-events';
import { VisionError } from './vision-errors';
import { resolveImageSource, VISION_TARGETS, VisionAnalyzeRequestSchema, type VisionImageSource } from './vision-input';
import {
  ConfirmedOcrFieldsSchema,
  decideOcrOutcome,
  diffOcrFields,
  restoreMaskedNationalIds,
  sameOcrFields,
  type OcrOutcome,
} from './vision-ocr';
import { readVisionPayload, type StoredVisionPayload } from './vision-payload';
import {
  completeVisionAnalysis,
  deadLetterVisionTask,
  insertRunningVisionTask,
  markVisionTaskConfirmed,
  updateVisionPayload,
} from './vision-store';
import { requestDecisionResynthesis, runTaskNow } from './worker';

/**
 * OCR / Vision (Batch 4.5 Group B). OCR output is a suggestion only:
 *   analyze  → VISION_FORENSICS task WAITING_HUMAN (pending confirmation), nothing else changes;
 *   confirm  → staff-checked fields; only now PB2 reconciles the txn (O3), a PB4 death certificate
 *              re-runs AUDIT ESTATE_CLAIM on the confirmed date (O4), and a PB4 notarized agreement
 *              becomes the Phase 2 evidence read by run-context.ts.
 */

export interface VisionActor {
  sessionId: string;
  role: StaffRole;
  /** Persona id (audit actor, `confirmedBy`). */
  actorId: string;
}

const VISION_AGENT_ID = 'agent-1-vision';

const TARGETS_BY_PLAYBOOK: Readonly<Record<PlaybookType, readonly VisionTarget[]>> = {
  PLAYBOOK_1_CONSOLIDATION: [],
  PLAYBOOK_2_RECONCILE: ['PB2_BILL'],
  PLAYBOOK_3_SCAM_FREEZE: [],
  PLAYBOOK_4_ESTATE: ['PB4_DEATH_CERT', 'PB4_NOTARIZED'],
};

export const ESTATE_INCLUDE_FIELDS = [
  'WALLET.balance',
  'SAVINGS.balance',
  'PARTNER_LOANS.debt',
  'AUTO_DEBITS.active',
  'RECURRING_BILLS.active',
  'PENDING_DISPUTES.hold',
  'POST_DATE_TXN.list',
] as const;

function newTaskId(): string {
  return `TSK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

// -----------------------------------------------------------------------------
// Shared checks
// -----------------------------------------------------------------------------

function assertCanUseOcr(role: StaffRole): void {
  if (!can(role, 'UPLOAD_CONFIRM_OCR')) {
    throw new VisionError(403, 'ERR_ROLE_FORBIDDEN', PERMISSION_MATRIX.UPLOAD_CONFIRM_OCR.deniedReason, {
      action: 'UPLOAD_CONFIRM_OCR',
      role,
    });
  }
}

function requireRun(db: Database.Database, sessionId: string, runId: string): Run {
  const run = getRun(db, sessionId, runId);
  if (!run) throw new VisionError(404, 'ERR_RUN_NOT_FOUND', 'Run not found in session');
  return run;
}

function assertRunNotBusy(run: Run): void {
  if (run.status === 'EXECUTING_SAGA') {
    throw new VisionError(409, 'ERR_RUN_BUSY', 'Hệ thống đang thực hiện các bước của ticket này. Vui lòng chờ xong rồi thử lại.', {
      status: run.status,
    });
  }
}

function assertTargetFitsPlaybook(run: Run, target: VisionTarget): void {
  const allowed = TARGETS_BY_PLAYBOOK[run.playbook_type];
  if (!allowed.includes(target)) {
    throw new VisionError(409, 'ERR_VISION_PLAYBOOK_MISMATCH', 'Loại giấy tờ quét OCR này không dùng cho loại ticket đang mở.', {
      playbook: run.playbook_type,
      target,
      allowedTargets: [...allowed],
    });
  }
}

// -----------------------------------------------------------------------------
// O2 / O6: POST /api/runs/:runId/vision
// -----------------------------------------------------------------------------

interface LoadedImage {
  image: Buffer;
  mimeType: VisionImageMimeType;
  sha256: string;
  bytes: number;
}

/** Sample bytes come from the registry path (never a path built from the request). */
async function loadImage(source: VisionImageSource): Promise<LoadedImage> {
  const image = source.kind === 'sample' ? await fs.readFile(sampleFilePath(source.entry)) : source.image;
  const mimeType: VisionImageMimeType = source.kind === 'sample' ? 'image/png' : source.mimeType;
  return { image, mimeType, sha256: crypto.createHash('sha256').update(image).digest('hex'), bytes: image.length };
}

/** One AI router call. The answer is untrusted; `decideOcrOutcome` validates it. */
async function readDocument(
  target: VisionTarget,
  image: Buffer,
  mimeType: VisionImageMimeType,
): Promise<{ raw: unknown; answeredBy: AiMode }> {
  if (target === 'PB2_BILL') {
    const { aiMode, ...raw } = await analyzeBillForensics(image, mimeType);
    return { raw, answeredBy: aiMode };
  }
  const kind = target === 'PB4_DEATH_CERT' ? 'DEATH_CERTIFICATE' : 'NOTARIZED_HEIR_AGREEMENT';
  const { aiMode, ...raw } = await analyzeEstateDocuments(image, mimeType, kind);
  return { raw, answeredBy: aiMode };
}

/** Field names only: OCR values may be PII and model text is untrusted. */
function logOutcome(taskId: string, sample: VisionSampleEntry | null, outcome: OcrOutcome): void {
  if (sample && outcome.sampleCheck && !outcome.sampleCheck.matchesGroundTruth) {
    console.warn(
      `[Vision] Task ${taskId}: model reading of sample ${sample.id} differs from the ground truth in ${outcome.sampleCheck.mismatchedFields.join(', ')}`,
    );
  }
  if (outcome.rejectedFields.length > 0) {
    console.warn(`[Vision] Task ${taskId}: dropped invalid model fields ${outcome.rejectedFields.join(', ')} (${outcome.ocrMode})`);
  }
}

function sensitivityFor(target: VisionTarget): SensitivityLevel {
  return target === 'PB2_BILL' ? 'PUBLIC_OPS' : 'PII_SENSITIVE';
}

/** On an unexpected error the task is dead-lettered; the caller rethrows the original error. */
function failVisionTask(db: Database.Database, sessionId: string, runId: string, taskId: string, err: unknown, latencyMs: number): void {
  try {
    deadLetterVisionTask(db, sessionId, taskId, err, latencyMs);
    publishTaskUpdated(db, sessionId, runId, taskId);
  } catch (markErr) {
    console.error(`[Vision] Could not dead-letter task ${taskId}:`, markErr);
  }
}

/**
 * Validates the request, reads the image through the AI router (synchronously, inside the request)
 * and stores the reading as a task pending confirmation. Returns the stored (unmasked) task.
 */
export async function analyzeVisionImage(db: Database.Database, actor: VisionActor, runId: string, body: unknown): Promise<Task> {
  assertCanUseOcr(actor.role);
  const request = VisionAnalyzeRequestSchema.parse(body);
  const source = resolveImageSource(request);
  const run = requireRun(db, actor.sessionId, runId);
  assertTargetFitsPlaybook(run, request.target);
  assertRunNotBusy(run);

  const loaded = await loadImage(source);
  const sample = source.kind === 'sample' ? source.entry : null;
  const image = { sha256: loaded.sha256, bytes: loaded.bytes, mimeType: loaded.mimeType };
  const taskId = newTaskId();
  const startMs = Date.now();
  insertRunningVisionTask(db, {
    sessionId: actor.sessionId,
    taskId,
    runId: run.run_id,
    ticketId: run.ticket_id,
    role: actor.role,
    actorId: actor.actorId,
    target: request.target,
    sampleId: sample?.id ?? null,
    image,
    sensitivity: sensitivityFor(request.target),
    startedAt: new Date(startMs).toISOString(),
  });

  let audit: AuditLog;
  try {
    const { raw, answeredBy } = await readDocument(request.target, loaded.image, loaded.mimeType);
    const outcome = decideOcrOutcome({ target: request.target, sample, answeredBy, raw });
    logOutcome(taskId, sample, outcome);
    const requiresManualEntry = outcome.ocrMode === 'MANUAL_ENTRY';
    const payload: StoredVisionPayload = {
      target: request.target,
      sampleId: sample?.id ?? null,
      ocrMode: outcome.ocrMode,
      requiresManualEntry,
      aiMode: outcome.aiMode,
      answeredBy,
      fields: outcome.fields,
      visualAnomalyScore: outcome.visualAnomalyScore,
      notes: outcome.notes,
      sampleCheck: outcome.sampleCheck,
      rejectedFields: outcome.rejectedFields,
      image,
      confirmedFields: null,
      confirmedAt: null,
      confirmedBy: null,
      followUpTaskId: null,
      amountMismatch: null,
    };
    audit = completeVisionAnalysis(db, actor.sessionId, taskId, payload, Date.now() - startMs, {
      sessionId: actor.sessionId,
      runId: run.run_id,
      taskId,
      actorType: 'AGENT_1',
      actorId: VISION_AGENT_ID,
      action: outcome.ocrMode === 'MODEL' ? 'VISION_OK' : 'VISION_FALLBACK',
      // Never OCR field values (they may be PII): mode, provider, image fingerprint and field names.
      detail: {
        target: request.target,
        sample_id: sample?.id ?? null,
        ocr_mode: outcome.ocrMode,
        ai_mode: outcome.aiMode,
        answered_by: answeredBy,
        image_sha256: image.sha256,
        image_bytes: image.bytes,
        mime_type: image.mimeType,
        requires_manual_entry: requiresManualEntry,
        requested_by: actor.actorId,
        ...(outcome.sampleCheck ? { mismatched_fields: outcome.sampleCheck.mismatchedFields } : {}),
        ...(outcome.rejectedFields.length > 0 ? { rejected_fields: outcome.rejectedFields } : {}),
      },
    });
  } catch (err) {
    failVisionTask(db, actor.sessionId, run.run_id, taskId, err, Date.now() - startMs);
    throw err;
  }

  publishTaskUpdated(db, actor.sessionId, run.run_id, taskId);
  publishAudit(actor.sessionId, run.run_id, audit);
  publishRunUpdated(db, actor.sessionId, run.run_id);
  const stored = getTask(db, actor.sessionId, taskId);
  if (!stored) throw new Error(`VISION_TASK_MISSING: ${taskId}`);
  return stored;
}

// -----------------------------------------------------------------------------
// O5: POST /api/runs/:runId/vision/:taskId/confirm
// -----------------------------------------------------------------------------

const ConfirmEnvelopeSchema = z.object({
  fields: z.object({ target: z.enum(VISION_TARGETS) }).passthrough(),
});

/** Same `flatten()` shape as ERR_VALIDATION, plus the full path of each issue (e.g. `heirs.0.nationalId`). */
function invalidFields(error: z.ZodError): VisionError {
  return new VisionError(400, 'ERR_OCR_INVALID_FIELDS', 'Dữ liệu xác nhận OCR không hợp lệ — kiểm tra lại các trường được đánh dấu.', {
    ...error.flatten(),
    issues: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  });
}

function taskNotFound(): VisionError {
  return new VisionError(404, 'ERR_VISION_TASK_NOT_FOUND', 'Không tìm thấy kết quả OCR đang chờ xác nhận trong run này.');
}

/** A confirmable OCR result of this run: pending (WAITING_HUMAN) or already confirmed (SUCCEEDED). */
function readVisionTask(
  db: Database.Database,
  sessionId: string,
  runId: string,
  taskId: string,
): { task: Task; payload: StoredVisionPayload } {
  const task = getTask(db, sessionId, taskId);
  if (!task || task.run_id !== runId || task.task_type !== 'VISION_FORENSICS') throw taskNotFound();
  if (task.status !== 'WAITING_HUMAN' && task.status !== 'SUCCEEDED') throw taskNotFound();
  const payload = readVisionPayload(task.result_payload, task.task_id);
  if (!payload) throw taskNotFound();
  return { task, payload };
}

/** Same fields again → the stored task (idempotent replay); different fields → 409. */
function replayOrConflict(task: Task, payload: StoredVisionPayload, fields: VisionOcrFields): Task {
  if (payload.confirmedFields && sameOcrFields(payload.confirmedFields, fields)) return task;
  throw new VisionError(
    409,
    'ERR_VISION_ALREADY_CONFIRMED',
    'Kết quả OCR này đã được xác nhận với dữ liệu khác. Hãy đọc lại ảnh để tạo một lần xác nhận mới.',
    { confirmedAt: payload.confirmedAt },
  );
}

/** PB4: the document must be about the ticket's subject (trimmed, case-insensitive). */
function assertSubjectMatchesTicket(ticket: Ticket, subjectRef: string): void {
  if (ticket.subject_ref_id.trim().toUpperCase() !== subjectRef.trim().toUpperCase()) {
    throw new VisionError(
      409,
      'ERR_OCR_SUBJECT_MISMATCH',
      'Mã chủ thể trên chứng từ không khớp chủ thể của hồ sơ — kiểm tra lại chứng từ trước khi xác nhận.',
    );
  }
}

/** FinQL query a confirmation triggers (O3, O4); the notarized agreement needs none. */
function followUpSpec(fields: VisionOcrFields, ticket: Ticket): FinQLQuerySpec | null {
  switch (fields.target) {
    case 'PB2_BILL':
      return { kind: 'RECONCILE_TXN', transactionId: fields.txnId, across: ['CORE_LEDGER', 'NAPAS_SWITCH', 'MERCHANT_ACK'] };
    case 'PB4_DEATH_CERT':
      return {
        kind: 'AUDIT_ESTATE_CLAIM',
        nationalIdOrCif: ticket.subject_ref_id,
        effectiveDate: fields.deathDate,
        includeFields: [...ESTATE_INCLUDE_FIELDS],
      };
    case 'PB4_NOTARIZED':
      return null;
  }
}

type Commit = { kind: 'replay'; task: Task } | { kind: 'confirmed'; audit: AuditLog; followUpTaskId: string | null };

/**
 * Inside one IMMEDIATE transaction: re-read the task (a concurrent confirm may have won), queue the
 * follow-up FinQL task, mark the task SUCCEEDED with the confirmed fields, and audit the diff.
 */
function commitConfirmation(
  db: Database.Database,
  actor: VisionActor,
  run: Run,
  ticket: Ticket,
  taskId: string,
  fields: VisionOcrFields,
): Commit {
  const { task, payload } = readVisionTask(db, actor.sessionId, run.run_id, taskId);
  if (task.status === 'SUCCEEDED') return { kind: 'replay', task: replayOrConflict(task, payload, fields) };

  const now = new Date().toISOString();
  const spec = followUpSpec(fields, ticket);
  const followUpTaskId = spec ? newTaskId() : null;
  if (spec && followUpTaskId) {
    insertTask(db, {
      sessionId: actor.sessionId,
      taskId: followUpTaskId,
      runId: run.run_id,
      ticketId: run.ticket_id,
      taskType: 'FINQL_QUERY',
      status: 'QUEUED',
      requestedByRole: actor.role,
      // One follow-up per confirmation.
      idempotencyKey: `ocr-confirm:${taskId}`,
      aiSpec: { ...spec },
      compiledFinql: compileSpecToFinQL(spec),
      inputPayload: { actorId: actor.actorId, source: 'OCR_CONFIRMED', visionTaskId: taskId },
      createdAt: now,
    });
  }

  const confirmed: StoredVisionPayload = {
    ...payload,
    confirmedFields: fields,
    confirmedAt: now,
    confirmedBy: actor.actorId,
    followUpTaskId,
    // Exact key read by findConfirmedEstateEvidence (run-context.ts) for PB4 Phase 2.
    ...(fields.target === 'PB4_NOTARIZED'
      ? { confirmedEvidence: { noticeStartDate: fields.noticeStartDate, notarizedDate: fields.notarizedDate, heirs: fields.heirs } }
      : {}),
  };
  if (!markVisionTaskConfirmed(db, actor.sessionId, taskId, confirmed)) throw taskNotFound();

  const diff = diffOcrFields(payload.fields, fields);
  const audit = appendAuditLog(db, {
    sessionId: actor.sessionId,
    runId: run.run_id,
    taskId,
    actorType: 'HUMAN_STAFF',
    actorId: actor.actorId,
    action: 'OCR_CONFIRMED_BY_HUMAN',
    // audit_logs is readable by Tier 1: diffOcrFields masks CCCD values.
    detail: {
      target: payload.target,
      sample_id: payload.sampleId,
      ocr_mode: payload.ocrMode,
      role: actor.role,
      changed_fields: diff.map((c) => c.field),
      diff,
      follow_up_task_id: followUpTaskId,
    },
  });
  return { kind: 'confirmed', audit, followUpTaskId };
}

function ledgerAmountOf(result: Record<string, unknown> | null): number | null {
  if (result?.reconciliationStatus !== 'FOUND') return null;
  const record = result.record;
  if (record && typeof record === 'object' && 'amount_vnd' in record && typeof record.amount_vnd === 'number') {
    return record.amount_vnd;
  }
  return null;
}

/**
 * O3: once RECONCILE TXN found the txn, compares the confirmed claimed amount with the ledger amount.
 * NOT_FOUND_IN_LEDGER (Fake Bill) or an amount left empty keeps `amountMismatch` null.
 */
function recordAmountCheck(
  db: Database.Database,
  actor: VisionActor,
  runId: string,
  visionTaskId: string,
  fields: BillOcrFields,
  reconcile: Task,
): AuditLog | null {
  const ledger = reconcile.status === 'SUCCEEDED' ? ledgerAmountOf(reconcile.result_payload) : null;
  if (ledger === null || fields.claimedAmountVnd === null) return null;
  const claimed = fields.claimedAmountVnd;
  const mismatch = claimed !== ledger;
  return db
    .transaction((): AuditLog | null => {
      const current = getTask(db, actor.sessionId, visionTaskId);
      const payload = current ? readVisionPayload(current.result_payload, visionTaskId) : null;
      if (!payload) return null;
      updateVisionPayload(db, actor.sessionId, visionTaskId, { ...payload, amountMismatch: mismatch });
      if (!mismatch) return null;
      return appendAuditLog(db, {
        sessionId: actor.sessionId,
        runId,
        taskId: visionTaskId,
        actorType: 'AGENT_1',
        actorId: VISION_AGENT_ID,
        action: 'AMOUNT_MISMATCH',
        detail: {
          txn_id: fields.txnId,
          claimed_amount_vnd: claimed,
          ledger_amount_vnd: ledger,
          reconcile_task_id: reconcile.task_id,
        },
      });
    })
    .immediate();
}

/** Runs the queued follow-up FinQL task (NĐ 13/2023 scope guard included) and records its outcome. */
async function runFollowUp(
  db: Database.Database,
  actor: VisionActor,
  runId: string,
  visionTaskId: string,
  fields: VisionOcrFields,
  followUpTaskId: string,
): Promise<AuditLog | null> {
  const finql = await runTaskNow(db, actor.sessionId, followUpTaskId);
  publishTaskUpdated(db, actor.sessionId, runId, followUpTaskId);
  return fields.target === 'PB2_BILL' && finql ? recordAmountCheck(db, actor, runId, visionTaskId, fields, finql) : null;
}

export interface ConfirmVisionOutcome {
  /** The stored (unmasked) vision task after confirmation. */
  task: Task;
  /** True when the same fields had already been confirmed (no new audit, no new follow-up). */
  replayed: boolean;
}

export async function confirmVisionTask(
  db: Database.Database,
  actor: VisionActor,
  runId: string,
  taskId: string,
  body: unknown,
): Promise<ConfirmVisionOutcome> {
  assertCanUseOcr(actor.role);
  const envelope = ConfirmEnvelopeSchema.safeParse(body);
  if (!envelope.success) throw invalidFields(envelope.error);
  const run = requireRun(db, actor.sessionId, runId);
  assertRunNotBusy(run);
  const { task, payload } = readVisionTask(db, actor.sessionId, run.run_id, taskId);

  if (envelope.data.fields.target !== payload.target) {
    throw new VisionError(400, 'ERR_VISION_TARGET_MISMATCH', 'Loại chứng từ xác nhận không khớp kết quả OCR.', {
      expected: payload.target,
      received: envelope.data.fields.target,
    });
  }
  const ticket = getTicket(db, actor.sessionId, run.ticket_id);
  if (!ticket) throw new VisionError(404, 'ERR_RUN_NOT_FOUND', 'Run not found in session');

  const estateSubject =
    payload.target === 'PB4_DEATH_CERT'
      ? await createFintechAdapter(db, actor.sessionId).getEstateSubject(ticket.subject_ref_id)
      : null;

  const knownHeirs = [payload.confirmedFields, payload.fields].flatMap((f) => (f?.target === 'PB4_NOTARIZED' ? [f.heirs] : []));
  const knownDeathCertIds = [
    payload.confirmedFields?.target === 'PB4_DEATH_CERT' ? payload.confirmedFields.nationalId : undefined,
    payload.fields.target === 'PB4_DEATH_CERT' ? payload.fields.nationalId : undefined,
    estateSubject?.nationalId,
  ].filter((id): id is string => typeof id === 'string' && id !== '');

  const parsed = ConfirmedOcrFieldsSchema.safeParse(
    restoreMaskedNationalIds(envelope.data.fields, knownHeirs, knownDeathCertIds),
  );
  if (!parsed.success) throw invalidFields(parsed.error);
  const fields: VisionOcrFields = parsed.data;

  if (task.status === 'SUCCEEDED') return { task: replayOrConflict(task, payload, fields), replayed: true };

  if (fields.target !== 'PB2_BILL') assertSubjectMatchesTicket(ticket, fields.subjectRef);
  if (fields.target === 'PB4_DEATH_CERT' && estateSubject) {
    const normName = (v: string) =>
      v
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    if (fields.fullName && normName(fields.fullName) !== normName(estateSubject.fullName)) {
      throw new VisionError(409, 'ERR_OCR_IDENTITY_MISMATCH', 'Họ tên trên giấy chứng tử không khớp với hồ sơ khách hàng.', {
        field: 'fullName',
      });
    }
    if (fields.nationalId && fields.nationalId.trim() !== estateSubject.nationalId.trim()) {
      throw new VisionError(409, 'ERR_OCR_IDENTITY_MISMATCH', 'Số CCCD trên giấy chứng tử không khớp với hồ sơ khách hàng.', {
        field: 'nationalId',
      });
    }
  }

  const commit = db.transaction(() => commitConfirmation(db, actor, run, ticket, taskId, fields)).immediate();
  if (commit.kind === 'replay') return { task: commit.task, replayed: true };

  const audits: AuditLog[] = [commit.audit];
  if (commit.followUpTaskId) {
    try {
      const amountAudit = await runFollowUp(db, actor, run.run_id, taskId, fields, commit.followUpTaskId);
      if (amountAudit) audits.push(amountAudit);
    } catch (err) {
      // The confirmation is committed and the follow-up stays QUEUED for the background worker.
      console.error(`[Vision] Follow-up FinQL task ${commit.followUpTaskId} of ${taskId} did not finish inline:`, err);
    }
  }

  if (fields.target === 'PB4_NOTARIZED') {
    // Same AUDIT evidence, new Phase 2 policy: the ticket brief must not keep its Phase 1 text.
    try {
      requestDecisionResynthesis(db, actor.sessionId, run.run_id, `vision:${taskId}`);
    } catch (err) {
      console.error(`[Vision] Could not queue the Phase 2 brief after confirming ${taskId}:`, err);
    }
  }

  publishTaskUpdated(db, actor.sessionId, run.run_id, taskId);
  for (const audit of audits) publishAudit(actor.sessionId, run.run_id, audit);
  publishRunUpdated(db, actor.sessionId, run.run_id);
  const stored = getTask(db, actor.sessionId, taskId);
  if (!stored) throw taskNotFound();
  return { task: stored, replayed: false };
}
