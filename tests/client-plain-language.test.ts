import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { PERMISSION_MATRIX } from '@shared/permissions';
import type { AuditLog } from '@shared/types';
import { buildSagaPlan, type SagaPlanId } from '@server/engine/saga-orchestrator';
import { bannedTermsIn } from './helpers/banned-terms';
// Client unit tests test pure client modules on purpose (same approach as tests/client-navigation.test.ts): relative
// imports because the server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import {
  auditActorName,
  describeAuditEntry,
  isKnownAuditAction,
  UNKNOWN_AUDIT_SENTENCE,
} from '../src/client/lib/copy/audit-sentences';
// eslint-disable-next-line no-restricted-imports
import {
  DEFAULT_ERROR_EXPLANATION,
  explainErrorCode,
  findErrorCode,
  isKnownErrorCode,
} from '../src/client/lib/copy/error-explainer';
// eslint-disable-next-line no-restricted-imports
import {
  compensationLabel,
  isKnownCompensation,
  isKnownSagaStep,
  sagaStepLabel,
  UNKNOWN_STEP_LABEL,
} from '../src/client/lib/copy/saga-labels';
// eslint-disable-next-line no-restricted-imports
import {
  AI_MODE_INFO,
  HANDOFF_STATUS_INFO,
  OBLIGATION_STATUS_INFO,
  RUN_STATUS_INFO,
  RUN_STATUS_LABELS,
  SAGA_STEP_STATUS_INFO,
  TASK_STATUS_INFO,
  TICKET_STATUS_INFO,
  UNKNOWN_STATUS,
  WALLET_STATUS_INFO,
  aiModeInfo,
  handoffStatusInfo,
  runStatusInfo,
  sagaStepStatusInfo,
  taskStatusInfo,
  ticketStatusInfo,
  walletStatusInfo,
  type StatusInfo,
} from '../src/client/lib/copy/status-labels';
// eslint-disable-next-line no-restricted-imports
import { TICKET_STATUS_LABELS } from '../src/client/lib/copy/terms';
// eslint-disable-next-line no-restricted-imports
import {
  DECISION_LABELS,
  OBLIGATION_CATEGORY_LABELS,
  OCR_MODE_LABELS,
  OUTBOX_KIND_LABELS,
  PLAYBOOK_LABELS,
  VISION_TARGET_LABELS,
} from '../src/client/lib/run-rules';

/**
 * Plain language of progress and the Audit log (plan 05, task 3). What it guards:
 * - every action the server writes to the Audit log, and every step and undo name of a saga plan, has a plain label;
 * - every `ERR_*` code the server throws has a plain explanation;
 * - none of the labels, sentences or explanations holds a word the plan replaced.
 */

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

function toRepoPath(absolute: string): string {
  return relative(REPO_ROOT, absolute).split(sep).join('/');
}

function listTsFiles(dir: string): string[] {
  const absolute = join(REPO_ROOT, dir);
  if (!existsSync(absolute)) return [];
  return readdirSync(absolute)
    .sort()
    .flatMap((name) => {
      const child = join(absolute, name);
      if (statSync(child).isDirectory()) return listTsFiles(toRepoPath(child));
      return /\.ts$/.test(name) && !name.endsWith('.d.ts') ? [toRepoPath(child)] : [];
    });
}

function read(file: string): string {
  return readFileSync(join(REPO_ROOT, file), 'utf8');
}

/* --------------------------------------------------------------------------------------- audit actions of the server */

interface FoundAction {
  action: string;
  file: string;
  line: number;
}

/**
 * The four staff decisions, read from `Approval['decision']` in the shared contract: `approval-service.ts` writes
 * `HUMAN_<decision>` with a template string, which the scan cannot expand by itself.
 */
function approvalDecisions(): string[] {
  const approval = /export interface Approval \{[\s\S]*?\n\}/.exec(read('src/shared/types/workflow.ts'))?.[0] ?? '';
  const union = /decision:\s*([^;]+);/.exec(approval)?.[1] ?? '';
  return [...union.matchAll(/'([A-Z_]+)'/g)].map((match) => match[1]);
}

/**
 * Every audit action written by `src/server`, found with the TypeScript parser:
 * - an object literal that has both `actorType` and `action` (the shape of `AppendAuditInput`, whichever function it is
 *   passed to: `appendAuditLog(...)` or the vision store);
 * - the 4th argument of `sagaAudit(db, sessionId, runId, '<ACTION>', ...)`.
 * An action given as a string, a constant of some server file, a two-way `a ? 'X' : 'Y'` or `HUMAN_${decision}` is
 * resolved; any other way to write it is reported in `unresolved`, so a new pattern cannot slip past the test.
 */
function collectServerAuditActions(): { found: FoundAction[]; unresolved: string[] } {
  const files = listTsFiles('src/server');
  const sources = files.map((file) => ({
    file,
    source: ts.createSourceFile(file, read(file), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS),
  }));

  const constants = new Map<string, string>();
  for (const { source } of sources) {
    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const declaration of statement.declarationList.declarations) {
        const init = declaration.initializer;
        if (ts.isIdentifier(declaration.name) && init && (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init))) {
          constants.set(declaration.name.text, init.text);
        }
      }
    }
  }

  const decisions = approvalDecisions();
  const resolve = (expression: ts.Expression): string[] | null => {
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) return [expression.text];
    if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression)) return resolve(expression.expression);
    if (ts.isIdentifier(expression)) {
      const value = constants.get(expression.text);
      return value === undefined ? null : [value];
    }
    if (ts.isConditionalExpression(expression)) {
      const whenTrue = resolve(expression.whenTrue);
      const whenFalse = resolve(expression.whenFalse);
      return whenTrue && whenFalse ? [...whenTrue, ...whenFalse] : null;
    }
    if (ts.isTemplateExpression(expression) && expression.head.text === 'HUMAN_' && expression.templateSpans.length === 1) {
      return expression.templateSpans[0].literal.text === '' ? decisions.map((decision) => `HUMAN_${decision}`) : null;
    }
    return null;
  };

  const found: FoundAction[] = [];
  const unresolved: string[] = [];
  for (const { file, source } of sources) {
    // audit.repo.ts only passes the action through to the hash; it never decides one.
    if (file.endsWith('db/repositories/audit.repo.ts')) continue;
    const record = (expression: ts.Expression) => {
      const line = source.getLineAndCharacterOfPosition(expression.getStart(source)).line + 1;
      const actions = resolve(expression);
      if (actions === null) unresolved.push(`${file}:${line} ${expression.getText(source)}`);
      else for (const action of actions) found.push({ action, file, line });
    };
    const visit = (node: ts.Node): void => {
      if (ts.isObjectLiteralExpression(node)) {
        const named = (name: string) =>
          node.properties.find(
            (p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === name,
          );
        const action = named('action');
        if (named('actorType') && action) record(action.initializer);
      } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'sagaAudit') {
        if (node.arguments.length >= 4) record(node.arguments[3]);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { found, unresolved };
}

const SCANNED = collectServerAuditActions();
const SERVER_ACTIONS: readonly string[] = [...new Set(SCANNED.found.map((f) => f.action))].sort();

/* --------------------------------------------------------------------------------------------------- fixtures */

function entry(action: string, detail: Record<string, unknown> = {}, over: Partial<AuditLog> = {}): AuditLog {
  return {
    audit_id: 'AUD-TEST0001',
    session_id: 'SES-1',
    run_id: 'RUN-1',
    task_id: null,
    actor_type: 'HUMAN_STAFF',
    actor_id: 'staff-cskh_tier1',
    action,
    detail_json: detail,
    prev_hash: '0'.repeat(64),
    entry_hash: 'a'.repeat(64),
    created_at: '2026-01-01T07:00:00.000Z',
    ...over,
  };
}

/** A realistic `detail_json` for the actions whose sentence depends on it. */
const SAMPLE_DETAILS: Readonly<Record<string, Record<string, unknown>>> = {
  FINQL_EXECUTED: { compiled_finql: 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001")', latency_ms: 812 },
  SOC_INSIDER_THREAT_ALERT: {
    actor_id: 'staff-cskh_tier1',
    phase: 'PRE_READ',
    attempted_target: [{ field: 'account_id', value: 'ACC-VIP-999' }],
    is_sensitive_target: true,
  },
  PII_UNMASKED_VIEW: { viewed_by_role: 'RISK_OPS_TIER2', sensitivity_level: 'PII_SENSITIVE', view_count: 4, window_minutes: 5 },
  ROLE_SWITCHED: {
    from_persona_id: 'staff-cskh_tier1',
    to_persona_id: 'staff-risk_ops_tier2',
    from_role: 'CSKH_TIER1',
    to_role: 'RISK_OPS_TIER2',
    switch_count: 3,
    window_seconds: 5,
  },
  OCR_CONFIRMED_BY_HUMAN: { target: 'PB2_BILL', changed_fields: ['claimedAmountVnd'] },
  VISION_OK: { target: 'PB2_BILL', ocr_mode: 'MODEL' },
  VISION_FALLBACK: { target: 'PB4_DEATH_CERT', ocr_mode: 'SAMPLE_CANNED' },
  AMOUNT_MISMATCH: { claimed_amount_vnd: 500_000, ledger_amount_vnd: 450_000 },
  DECISION_BRIEF_READY: { ai_mode: 'bedrock' },
  HUMAN_APPROVED: { permission: 'APPROVE_PB1_PHASE1', role: 'CSKH_TIER1', approved_plan: ['LOCK_ACCOUNT_A'] },
  ESCALATED_TO_PLAYBOOK_3: { trigger: 'POST_MORTEM_DRAINING_ALERT', auto: false },
  SAGA_ROLLED_BACK: {
    reason: 'ERR_BANK_TOKEN_REVOKE_TIMEOUT at step 3',
    failed_step: 3,
    compensatedSteps: ['INTERNAL_LEDGER_TRANSFER', 'LOCK_ACCOUNT_A'],
  },
  SAGA_FINALIZATION_FAILED: { error_code: 'ERR_SAGA_STEP_FAILED' },
  RECONCILE_CASE_CLOSED: { outcome: 'REFUND' },
  EMERGENCY_FREEZE_EXECUTED: { frozen_ids: ['ACC-1', 'ACC-2'] },
  ESTATE_PHASE1_COMPLETED: { suspended_count: 2, held_obligations_count: 3 },
  ESTATE_SETTLED: { net_payout_vnd: 36_500_000, deducted_debt_vnd: 5_000_000, hold_vnd: 1_000_000, heir_count: 2 },
};

/** The technical shapes no sentence may hold: an UPPER_SNAKE code, or a run of hash characters. */
const CODE_SHAPE = /[A-Z]{2,}_[A-Z0-9_]+|[0-9a-f]{16,}/;

/* ------------------------------------------------------------------------------------- the Audit log, every action */

describe('every audit action the server writes has a plain sentence', () => {
  it('finds the actions with the scan (a scan that finds nothing cannot pass)', () => {
    expect(SCANNED.unresolved).toEqual([]);
    expect(SERVER_ACTIONS.length).toBeGreaterThanOrEqual(25);
    for (const known of [
      'FINQL_EXECUTED',
      'SOC_INSIDER_THREAT_ALERT',
      'PII_UNMASKED_VIEW',
      'ROLE_SWITCHED',
      'OCR_CONFIRMED_BY_HUMAN',
      'VISION_OK',
      'VISION_FALLBACK',
      'SAGA_ROLLED_BACK',
      'HANDOFF_TTL_EXPIRED',
      'SIMULATE_TTL_EXPIRY',
      'EMERGENCY_FREEZE_EXECUTED',
      'ESTATE_SETTLED',
      'HUMAN_APPROVED',
      'HUMAN_REJECTED',
      'HUMAN_SUBMIT_TO_HQ_LEGAL',
      'HUMAN_ESCALATE_TO_RISK',
    ]) {
      expect(SERVER_ACTIONS, `scan did not find ${known}`).toContain(known);
    }
  });

  it('reads the staff decisions from the shared contract', () => {
    expect(approvalDecisions().sort()).toEqual(['APPROVED', 'ESCALATE_TO_RISK', 'REJECTED', 'SUBMIT_TO_HQ_LEGAL']);
  });

  it.each(SERVER_ACTIONS.map((action) => [action]))('%s has its own sentence', (action) => {
    expect(isKnownAuditAction(action), `${action} is written by the server but has no sentence in audit-sentences.ts`).toBe(true);
    for (const detail of [{}, SAMPLE_DETAILS[action] ?? {}]) {
      const sentence = describeAuditEntry(entry(action, detail));
      expect(sentence.title.length).toBeGreaterThan(0);
      expect(sentence.detail.length).toBeGreaterThan(0);
      expect(sentence.title).not.toBe(UNKNOWN_AUDIT_SENTENCE.title);
    }
  });

  it('gives a general sentence to an action it does not know, and always shows a staff decision as a decision', () => {
    expect(describeAuditEntry(entry('SOMETHING_NEW'))).toEqual(UNKNOWN_AUDIT_SENTENCE);
    expect(describeAuditEntry(entry('HUMAN_SOMETHING_NEW')).title).toBe('Nhân viên ra quyết định');
    expect(isKnownAuditAction('SOMETHING_NEW')).toBe(false);
  });
});

describe('describeAuditEntry: the cases of the plan', () => {
  it('a role change names both people and both roles, and says how many changes were merged', () => {
    const sentence = describeAuditEntry(entry('ROLE_SWITCHED', SAMPLE_DETAILS.ROLE_SWITCHED));
    expect(sentence.title).toBe('Đổi người thao tác');
    expect(sentence.detail).toContain('Nguyễn Thu Trang');
    expect(sentence.detail).toContain('HTKH tuyến dưới');
    expect(sentence.detail).toContain('Hoàng Đức Minh');
    expect(sentence.detail).toContain('Risk Ops Hội sở');
    expect(sentence.detail).toContain('3 lần');
    expect(sentence.tone).toBe('info');
  });

  it('an OCR confirmation says which boxes the staff member changed, or that nothing changed', () => {
    const edited = describeAuditEntry(entry('OCR_CONFIRMED_BY_HUMAN', SAMPLE_DETAILS.OCR_CONFIRMED_BY_HUMAN));
    expect(edited.title).toBe('Xác nhận kết quả OCR');
    expect(edited.detail).toContain('Ảnh bill chuyển khoản');
    expect(edited.detail).toContain('số tiền');
    const kept = describeAuditEntry(entry('OCR_CONFIRMED_BY_HUMAN', { target: 'PB4_DEATH_CERT', changed_fields: [] }));
    expect(kept.detail).toContain('giữ nguyên kết quả OCR');
    const heir = describeAuditEntry(
      entry('OCR_CONFIRMED_BY_HUMAN', { target: 'PB4_NOTARIZED', changed_fields: ['heirs[1].sharePercent', 'notarizedDate'] }),
    );
    expect(heir.detail).toContain('tỷ lệ hưởng người thừa kế 2');
    expect(heir.detail).toContain('ngày công chứng');
  });

  it('a search outside the ticket says who, what was looked for, and that it was blocked', () => {
    const sentence = describeAuditEntry(
      entry('SOC_INSIDER_THREAT_ALERT', SAMPLE_DETAILS.SOC_INSIDER_THREAT_ALERT, { actor_id: 'finql-scope-guard', actor_type: 'WORKER_FINQL' }),
    );
    expect(sentence.title).toBe('Chặn truy cập ngoài phạm vi ticket');
    expect(sentence.detail).toContain('Nguyễn Thu Trang');
    expect(sentence.detail).toContain('ACC-VIP-999');
    expect(sentence.detail).toContain('được bảo vệ đặc biệt');
    expect(sentence.detail).toContain('Nghị định 13/2023');
    expect(sentence.tone).toBe('danger');
  });

  it('an unmasked view names the role and counts the views', () => {
    const sentence = describeAuditEntry(entry('PII_UNMASKED_VIEW', SAMPLE_DETAILS.PII_UNMASKED_VIEW, { actor_type: 'SERIALIZER_RBAC' }));
    expect(sentence.title).toBe('Xem thông tin khách không che');
    expect(sentence.detail).toContain('Risk Ops Hội sở');
    expect(sentence.detail).toContain('4 lượt trong 5 phút');
    expect(sentence.tone).toBe('brand');
  });

  it('a rollback gives the cause in words and lists what was undone in plain step names', () => {
    const sentence = describeAuditEntry(entry('SAGA_ROLLED_BACK', SAMPLE_DETAILS.SAGA_ROLLED_BACK, { actor_type: 'AGENT_2_SAGA' }));
    expect(sentence.title).toBe('Hoàn lại các bước đã làm');
    expect(sentence.detail).toContain(explainErrorCode('ERR_BANK_TOKEN_REVOKE_TIMEOUT').cause);
    expect(sentence.detail).toContain(sagaStepLabel('INTERNAL_LEDGER_TRANSFER'));
    expect(sentence.detail).toContain(sagaStepLabel('LOCK_ACCOUNT_A'));
    expect(sentence.tone).toBe('danger');
    // The reason of a simulated fault or of an expired link carries no ERR code.
    expect(describeAuditEntry(entry('SAGA_ROLLED_BACK', { reason: 'Simulated fault at Step 3', failed_step: 3, compensatedSteps: [] })).detail).toBe(
      'Bước 3 gặp sự cố. Chưa có bước nào cần hoàn lại.',
    );
    expect(describeAuditEntry(entry('SAGA_ROLLED_BACK', { reason: 'Customer Handoff TTL expired', failed_step: 5, compensatedSteps: ['LOCK_ACCOUNT_A'] })).detail).toContain(
      'Khách không xác thực kịp trong 30 phút.',
    );
  });

  it('an expired customer link says so, whether the clock ran out or the button simulated it', () => {
    const reaped = describeAuditEntry(entry('HANDOFF_TTL_EXPIRED', { handoff_id: 'HND-1' }, { actor_type: 'TTL_REAPER', actor_id: 'ttl-reaper' }));
    expect(reaped.title).toBe('Liên kết của khách hết hạn');
    expect(reaped.detail).toContain('30 phút');
    expect(reaped.tone).toBe('warning');
    const simulated = describeAuditEntry(entry('SIMULATE_TTL_EXPIRY', { handoff_id: 'HND-1' }, { actor_type: 'CUSTOMER_HANDOFF', actor_id: 'judge-demo-trigger' }));
    expect(simulated.title).toBe('Mô phỏng hết hạn liên kết của khách');
  });

  it('a signature says which decision was signed and what the system does next', () => {
    const cases: ReadonlyArray<readonly [string, string, string]> = [
      ['APPROVE_PB1_PHASE1', 'Ký duyệt hợp nhất ví', 'hợp nhất hai ví'],
      ['APPROVE_PB2', 'Ký duyệt kết quả tra soát', 'đối chiếu 3 bên'],
      ['APPROVE_PB3_EMERGENCY_FREEZE', 'Ký duyệt khóa chiều tiền ra', 'khóa chiều tiền ra'],
      ['APPROVE_PB4_PHASE1', 'Ký duyệt tạm khóa ví của người đã mất', 'Có thể mở lại'],
      ['SIGN_PB4_PHASE2_PAYOUT', 'Ký duyệt chi trả thừa kế', 'Không hoàn lại được'],
    ];
    for (const [permission, title, effect] of cases) {
      const sentence = describeAuditEntry(entry('HUMAN_APPROVED', { permission, role: 'RISK_OPS_TIER2' }));
      expect(sentence.title).toBe(title);
      expect(sentence.detail).toContain(effect);
      expect(sentence.tone).toBe('success');
    }
    expect(describeAuditEntry(entry('HUMAN_APPROVED')).title).toBe('Ký duyệt');
    expect(describeAuditEntry(entry('HUMAN_REJECTED')).tone).toBe('warning');
    expect(describeAuditEntry(entry('HUMAN_SUBMIT_TO_HQ_LEGAL')).title).toBe('Trình Hội sở duyệt chi trả');
    expect(describeAuditEntry(entry('HUMAN_ESCALATE_TO_RISK')).title).toBe('Chuyển lên Risk Ops Hội sở');
  });

  it('results of a task and of a saga carry the numbers in words', () => {
    expect(describeAuditEntry(entry('FINQL_EXECUTED', SAMPLE_DETAILS.FINQL_EXECUTED)).title).toBe('Tìm các ví cùng một chủ');
    expect(describeAuditEntry(entry('FINQL_EXECUTED', SAMPLE_DETAILS.FINQL_EXECUTED)).detail).toContain('0,8 giây');
    expect(describeAuditEntry(entry('AMOUNT_MISMATCH', SAMPLE_DETAILS.AMOUNT_MISMATCH)).detail).toBe(
      'Ảnh ghi 500.000đ nhưng sổ cái ghi 450.000đ.',
    );
    expect(describeAuditEntry(entry('EMERGENCY_FREEZE_EXECUTED', SAMPLE_DETAILS.EMERGENCY_FREEZE_EXECUTED)).detail).toContain('2 ví');
    expect(describeAuditEntry(entry('ESTATE_SETTLED', SAMPLE_DETAILS.ESTATE_SETTLED)).detail).toContain('36.500.000đ cho 2 người thừa kế');
    expect(describeAuditEntry(entry('ESTATE_SETTLED', SAMPLE_DETAILS.ESTATE_SETTLED)).detail).toContain('trừ nợ 5.000.000đ');
  });

  it('says who wrote a brief with the same names as the badge', () => {
    expect(describeAuditEntry(entry('DECISION_BRIEF_READY', { ai_mode: 'bedrock' })).detail).toContain('Nova Lite');
    expect(describeAuditEntry(entry('DECISION_BRIEF_READY', { ai_mode: 'fallback' })).detail).toContain('không dùng AI');
  });

  it('never puts an action code, an ERR code or a hash inside a sentence', () => {
    for (const action of SERVER_ACTIONS) {
      for (const detail of [{}, SAMPLE_DETAILS[action] ?? {}]) {
        const sentence = describeAuditEntry(entry(action, detail));
        expect(`${sentence.title} ${sentence.detail}`, action).not.toMatch(CODE_SHAPE);
      }
    }
  });
});

describe('auditActorName', () => {
  it('uses the name of a staff member, else the kind of actor, and never the id of a worker', () => {
    expect(auditActorName({ actor_id: 'staff-risk_ops_tier2', actor_type: 'HUMAN_STAFF' })).toBe('Hoàng Đức Minh');
    expect(auditActorName({ actor_id: 'saga-orchestrator', actor_type: 'AGENT_2_SAGA' })).toBe('Hệ thống');
    expect(auditActorName({ actor_id: 'worker-01', actor_type: 'WORKER_FINQL' })).toBe('Hệ thống');
    expect(auditActorName({ actor_id: 'ttl-reaper', actor_type: 'TTL_REAPER' })).toBe('Hệ thống');
    expect(auditActorName({ actor_id: 'vision-agent', actor_type: 'AGENT_1' })).toBe('Trợ lý AI');
    expect(auditActorName({ actor_id: 'judge-demo-trigger', actor_type: 'CUSTOMER_HANDOFF' })).toBe('Người dùng thử');
    expect(auditActorName({ actor_id: 'someone', actor_type: 'HUMAN_STAFF' })).toBe('Nhân viên');
  });
});

/* ----------------------------------------------------------------------------------------- the steps of a saga */

describe('every step and undo name of a saga plan has a plain label', () => {
  const PLAN_IDS: readonly SagaPlanId[] = [
    'PB1_CONSOLIDATION',
    'PB2_RETRY_OR_REFUND',
    'PB2_FAKE_BILL',
    'PB3_EMERGENCY_FREEZE',
    'PB4_PHASE1_HOLD',
    'PB4_PHASE2_SETTLE',
  ];
  const fromPlans = PLAN_IDS.flatMap((id) => buildSagaPlan(id));
  const stepNames = [...new Set(fromPlans.map((s) => s.actionName))];
  const undoNames = [...new Set(fromPlans.flatMap((s) => (s.compensateAction ? [s.compensateAction] : [])))];

  it('lists the same names as the source of SAGA_PLANS (a plan that is missing here cannot hide a name)', () => {
    const source = read('src/server/engine/saga-orchestrator.ts');
    const sourceSteps = [...source.matchAll(/actionName:\s*'([A-Z0-9_]+)'/g)].map((m) => m[1]);
    const sourceUndos = [...source.matchAll(/compensateAction:\s*'([A-Z0-9_]+)'/g)].map((m) => m[1]);
    expect(new Set(sourceSteps)).toEqual(new Set(stepNames));
    expect(new Set(sourceUndos)).toEqual(new Set(undoNames));
    expect(stepNames.length).toBeGreaterThanOrEqual(19);
    expect(undoNames.length).toBe(7);
  });

  it.each(stepNames.map((name) => [name]))('step %s', (name) => {
    expect(isKnownSagaStep(name), `${name} has no label in saga-labels.ts`).toBe(true);
    expect(sagaStepLabel(name)).not.toBe(UNKNOWN_STEP_LABEL);
    expect(sagaStepLabel(name)).not.toMatch(CODE_SHAPE);
  });

  it.each(undoNames.map((name) => [name]))('undo %s', (name) => {
    expect(isKnownCompensation(name), `${name} has no label in saga-labels.ts`).toBe(true);
    expect(compensationLabel(name)).not.toBe(UNKNOWN_STEP_LABEL);
    expect(compensationLabel(name)).not.toMatch(CODE_SHAPE);
  });

  it('calls a name it does not know "Bước xử lý", and an empty name too', () => {
    expect(sagaStepLabel('SOMETHING_NEW')).toBe('Bước xử lý');
    expect(compensationLabel('SOMETHING_NEW')).toBe('Bước xử lý');
    expect(sagaStepLabel(null)).toBe('Bước xử lý');
    expect(compensationLabel(undefined)).toBe('Bước xử lý');
  });
});

/* ------------------------------------------------------------------------------------------------ error codes */

/** `'ERR_...'` written as a whole string in the places where a task, a saga step or a decision can fail. */
function serverErrorCodes(): string[] {
  const dirs = ['src/server/engine', 'src/server/finql', 'src/server/http', 'src/server/adapter'];
  const codes = new Set<string>();
  for (const file of dirs.flatMap(listTsFiles)) {
    for (const match of read(file).matchAll(/['"](ERR_[A-Z0-9_]+)['"]/g)) codes.add(match[1]);
  }
  return [...codes].sort();
}

describe('explainErrorCode', () => {
  const SERVER_CODES = serverErrorCodes();

  it('finds the codes with the scan', () => {
    expect(SERVER_CODES.length).toBeGreaterThanOrEqual(50);
    for (const known of [
      'ERR_FINQL_MUTATION_FORBIDDEN',
      'ERR_FINQL_OUT_OF_TICKET_SCOPE',
      'ERR_BANK_TOKEN_REVOKE_TIMEOUT',
      'ERR_ESTATE_HOLD_TIMEOUT',
      'ERR_POLICY_BLOCKED',
      'ERR_RUN_NOT_APPROVABLE',
    ]) {
      expect(SERVER_CODES, `scan did not find ${known}`).toContain(known);
    }
  });

  it.each(SERVER_CODES.map((code) => [code]))('%s has its own explanation', (code) => {
    expect(isKnownErrorCode(code), `${code} is thrown by the server but has no entry in error-explainer.ts`).toBe(true);
    const { cause, nextStep } = explainErrorCode(code);
    expect(cause.length).toBeGreaterThan(10);
    expect(nextStep.length).toBeGreaterThan(10);
    expect(`${cause} ${nextStep}`).not.toMatch(CODE_SHAPE);
  });

  it('gives the general text to a code it does not know, and to no code at all', () => {
    expect(explainErrorCode('ERR_SOMETHING_NEW')).toBe(DEFAULT_ERROR_EXPLANATION);
    expect(explainErrorCode(null)).toBe(DEFAULT_ERROR_EXPLANATION);
    expect(explainErrorCode('')).toBe(DEFAULT_ERROR_EXPLANATION);
    expect(isKnownErrorCode('ERR_SOMETHING_NEW')).toBe(false);
    expect(DEFAULT_ERROR_EXPLANATION.nextStep).toContain('báo bộ phận kỹ thuật kèm mã lỗi');
  });

  it('tells the staff that a rolled back run cannot be signed again: check the cause, open a new ticket or report it', () => {
    for (const code of ['ERR_BANK_TOKEN_REVOKE_TIMEOUT', 'ERR_ESTATE_HOLD_TIMEOUT', 'ERR_SAGA_STEP_FAILED', 'ERR_INSUFFICIENT_BALANCE']) {
      const { nextStep } = explainErrorCode(code);
      expect(nextStep, code).toContain('không ký duyệt lại được');
      expect(nextStep, code).toContain('mở ticket mới');
      expect(nextStep, code).toContain('báo bộ phận kỹ thuật kèm mã lỗi');
    }
    expect(explainErrorCode('ERR_RUN_NOT_APPROVABLE').nextStep).toContain('không ký duyệt lại được');
  });

  it('finds the code inside a reason such as "ERR_X at step 3"', () => {
    expect(findErrorCode('ERR_BANK_TOKEN_REVOKE_TIMEOUT at step 3')).toBe('ERR_BANK_TOKEN_REVOKE_TIMEOUT');
    expect(findErrorCode('Simulated fault at Step 3')).toBeNull();
    expect(findErrorCode(null)).toBeNull();
  });
});

/* ------------------------------------------------------------------------------------------ status labels */

describe('status labels', () => {
  const TABLES: ReadonlyArray<readonly [string, Readonly<Record<string, StatusInfo>>]> = [
    ['run', RUN_STATUS_INFO],
    ['ticket', TICKET_STATUS_INFO],
    ['task', TASK_STATUS_INFO],
    ['saga step', SAGA_STEP_STATUS_INFO],
    ['customer link', HANDOFF_STATUS_INFO],
    ['wallet', WALLET_STATUS_INFO],
    ['obligation', OBLIGATION_STATUS_INFO],
    ['AI', AI_MODE_INFO],
  ];

  it('covers every value of each status type of the shared contract', () => {
    const workflow = read('src/shared/types/workflow.ts');
    const fintech = read('src/shared/types/fintech.ts');
    const union = (source: string, name: string): string[] => {
      const body = new RegExp(`export type ${name} =([^;]+);`).exec(source)?.[1] ?? '';
      return [...body.matchAll(/'([A-Za-z_]+)'/g)].map((m) => m[1]).sort();
    };
    expect(Object.keys(RUN_STATUS_INFO).sort()).toEqual(union(workflow, 'RunStatus'));
    expect(Object.keys(TICKET_STATUS_INFO).sort()).toEqual(union(workflow, 'TicketStatus'));
    expect(Object.keys(TASK_STATUS_INFO).sort()).toEqual(union(workflow, 'TaskStatus'));
    expect(Object.keys(SAGA_STEP_STATUS_INFO).sort()).toEqual(union(workflow, 'SagaStepStatus'));
    expect(Object.keys(HANDOFF_STATUS_INFO).sort()).toEqual(union(workflow, 'HandoffStatus'));
    expect(Object.keys(AI_MODE_INFO).sort()).toEqual(union(workflow, 'AiMode'));
    expect(Object.keys(WALLET_STATUS_INFO).sort()).toEqual(union(fintech, 'WalletAccountStatus'));
    expect(Object.keys(OBLIGATION_STATUS_INFO).sort()).toEqual(union(fintech, 'EstateObligationStatus'));
  });

  it.each(TABLES.flatMap(([name, table]) => Object.entries(table).map(([key, info]) => [name, key, info] as const)))(
    '%s status %s has a label, a tone and one sentence, and none shows its own code',
    (_name, key, info) => {
      expect(info.label.length).toBeGreaterThan(0);
      expect(info.explanation.length).toBeGreaterThan(10);
      expect(['success', 'warning', 'danger', 'info', 'brand', 'neutral']).toContain(info.tone);
      expect(info.label).not.toBe(key);
      expect(info.label).not.toMatch(CODE_SHAPE);
      expect(info.explanation).not.toMatch(CODE_SHAPE);
    },
  );

  it('shows the wallet states in words, never as FROZEN_OUTBOUND, FROZEN_ESTATE_HOLD or CLOSED_ESTATE_SETTLED', () => {
    expect(walletStatusInfo('FROZEN_OUTBOUND')).toMatchObject({ label: 'Đã khóa chiều tiền ra', tone: 'danger' });
    expect(walletStatusInfo('FROZEN_ESTATE_HOLD')).toMatchObject({ label: 'Tạm khóa để bảo vệ di sản', tone: 'warning' });
    expect(walletStatusInfo('CLOSED_ESTATE_SETTLED')).toMatchObject({ label: 'Đã đóng sau khi chi trả thừa kế', tone: 'success' });
    expect(walletStatusInfo('FROZEN_ESTATE_HOLD').explanation).toContain('Có thể mở lại');
    expect(walletStatusInfo('CLOSED_ESTATE_SETTLED').explanation).toContain('Không mở lại được');
  });

  it('reads a rolled back run and a step that was undone in plain words', () => {
    expect(runStatusInfo('ROLLED_BACK').label).toBe('Đã hoàn lại');
    expect(runStatusInfo('ROLLED_BACK').explanation).toContain('không ký duyệt lại được');
    expect(sagaStepStatusInfo('COMPENSATED').label).toBe('Đã hoàn lại');
    expect(sagaStepStatusInfo('FAILED').label).toBe('Gặp sự cố');
    expect(handoffStatusInfo('EXPIRED').explanation).toContain('30 phút');
    expect(taskStatusInfo('FAILED_VALIDATION').label).toBe('Bị từ chối');
  });

  it('keeps one list of ticket words: the labels of terms.ts and the chips of the Home page', () => {
    for (const status of Object.keys(TICKET_STATUS_LABELS) as Array<keyof typeof TICKET_STATUS_LABELS>) {
      expect(ticketStatusInfo(status).label).toBe(TICKET_STATUS_LABELS[status]);
    }
    expect(RUN_STATUS_LABELS.WAITING_HUMAN).toBe(RUN_STATUS_INFO.WAITING_HUMAN.label);
  });

  it('answers a status it does not know with "Chưa rõ", and an unknown AI as the template, never as an AI', () => {
    expect(runStatusInfo('SOMETHING_NEW')).toBe(UNKNOWN_STATUS);
    expect(walletStatusInfo(null)).toBe(UNKNOWN_STATUS);
    expect(aiModeInfo('something-new')).toBe(AI_MODE_INFO.fallback);
    expect(aiModeInfo('bedrock').label).toBe('Nova Lite');
    expect(aiModeInfo('gemini').label).toBe('Gemini');
    expect(aiModeInfo('fallback').label).toBe('Soạn theo mẫu');
  });
});

/* ----------------------------------------------------------------------------------------- banned words */

describe('no label, sentence or explanation holds a word that plan 05 section 2 replaced', () => {
  function everyText(): Array<{ where: string; text: string }> {
    const texts: Array<{ where: string; text: string }> = [];
    const add = (where: string, text: string) => texts.push({ where, text });

    for (const [name, table] of [
      ['run', RUN_STATUS_INFO],
      ['ticket', TICKET_STATUS_INFO],
      ['task', TASK_STATUS_INFO],
      ['saga step', SAGA_STEP_STATUS_INFO],
      ['customer link', HANDOFF_STATUS_INFO],
      ['wallet', WALLET_STATUS_INFO],
      ['obligation', OBLIGATION_STATUS_INFO],
      ['AI', AI_MODE_INFO],
    ] as const) {
      for (const [key, info] of Object.entries(table as Readonly<Record<string, StatusInfo>>)) {
        add(`${name} status ${key} label`, info.label);
        add(`${name} status ${key} explanation`, info.explanation);
      }
    }
    for (const step of listPlanStepNames().steps) add(`step ${step}`, sagaStepLabel(step));
    for (const undo of listPlanStepNames().undos) add(`undo ${undo}`, compensationLabel(undo));
    for (const action of SERVER_ACTIONS) {
      for (const detail of [{}, SAMPLE_DETAILS[action] ?? {}]) {
        const sentence = describeAuditEntry(entry(action, detail));
        add(`audit ${action} title`, sentence.title);
        add(`audit ${action} detail`, sentence.detail);
      }
    }
    add('audit unknown title', UNKNOWN_AUDIT_SENTENCE.title);
    add('audit unknown detail', UNKNOWN_AUDIT_SENTENCE.detail);
    for (const code of serverErrorCodes()) {
      const { cause, nextStep } = explainErrorCode(code);
      add(`error ${code} cause`, cause);
      add(`error ${code} next step`, nextStep);
    }
    add('error default cause', DEFAULT_ERROR_EXPLANATION.cause);
    add('error default next step', DEFAULT_ERROR_EXPLANATION.nextStep);
    for (const [action, rule] of Object.entries(PERMISSION_MATRIX)) {
      add(`permission ${action} label`, rule.label);
      add(`permission ${action} refusal`, rule.deniedReason);
    }
    for (const [name, table] of [
      ['decision', DECISION_LABELS],
      ['obligation group', OBLIGATION_CATEGORY_LABELS],
      ['family document', OUTBOX_KIND_LABELS],
      ['scanned document', VISION_TARGET_LABELS],
      ['OCR mode', OCR_MODE_LABELS],
      ['workflow', PLAYBOOK_LABELS],
    ] as const) {
      for (const [key, text] of Object.entries(table as Readonly<Record<string, string>>)) add(`${name} ${key}`, text);
    }
    return texts;
  }

  function listPlanStepNames(): { steps: string[]; undos: string[] } {
    const source = read('src/server/engine/saga-orchestrator.ts');
    return {
      steps: [...new Set([...source.matchAll(/actionName:\s*'([A-Z0-9_]+)'/g)].map((m) => m[1]))],
      undos: [...new Set([...source.matchAll(/compensateAction:\s*'([A-Z0-9_]+)'/g)].map((m) => m[1]))],
    };
  }

  it('checks a few hundred texts, so a broken collector cannot pass', () => {
    expect(everyText().length).toBeGreaterThanOrEqual(250);
  });

  it('holds none of the banned words', () => {
    const offenders = everyText().flatMap(({ where, text }) => {
      const terms = bannedTermsIn(text);
      return terms.length > 0 ? [`${where}: "${text}" holds ${terms.join(', ')}`] : [];
    });
    expect(offenders).toEqual([]);
  });

  it('keeps the words the plan keeps: ticket, Audit log, OCR, Nova Lite', () => {
    expect(bannedTermsIn('Ticket đã xử lý xong. Xem trong Tasks & Audit log, quét OCR, Nova Lite soạn.')).toEqual([]);
    expect(bannedTermsIn('Chạy Saga rồi Rollback qua Outbox')).toEqual(['Saga', 'Outbox', 'Rollback']);
    expect(bannedTermsIn('xem hash-chain của ticket')).toEqual(['Hash-chain']);
  });
});
