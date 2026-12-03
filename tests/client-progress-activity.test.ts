import { describe, expect, it } from 'vitest';
import type { AuditLog, SagaStep, SagaStepStatus } from '@shared/types';
// Client unit tests test pure client modules on purpose (same approach as tests/client-navigation.test.ts): relative
// imports because the server/test tsconfig has no `@client/*` path.
// eslint-disable-next-line no-restricted-imports
import {
  auditIntegrity,
  describeIntegrity,
  olderRowsText,
  sealPrefix,
  visibleAuditRows,
} from '../src/client/components/case/activity-log-logic';
// eslint-disable-next-line no-restricted-imports
import {
  displayedStepStatus,
  orderedSteps,
  progressChip,
  summarizeSagaProgress,
  walletStatusOf,
} from '../src/client/components/case/saga-progress';

function step(index: number, status: SagaStepStatus, over: Partial<SagaStep> = {}): SagaStep {
  return {
    step_id: `STP-${index}`,
    session_id: 'SES-1',
    run_id: 'RUN-1',
    step_index: index,
    action_name: 'LOCK_ACCOUNT_A',
    compensate_action: null,
    status,
    task_id: null,
    idempotency_key: `saga:RUN-1:step:${index}`,
    result_json: null,
    error_code: null,
    started_at: null,
    completed_at: null,
    ...over,
  };
}

function row(n: number, over: Partial<AuditLog> = {}): AuditLog {
  return {
    audit_id: `AUD-${n}`,
    session_id: 'SES-1',
    run_id: 'RUN-1',
    task_id: null,
    actor_type: 'HUMAN_STAFF',
    actor_id: 'staff-cskh_tier1',
    action: 'HUMAN_APPROVED',
    detail_json: {},
    prev_hash: `hash-${n - 1}`,
    entry_hash: `hash-${n}`.padEnd(64, '0'),
    created_at: `2026-01-01T07:00:${String(n).padStart(2, '0')}.000Z`,
    ...over,
  };
}

describe('"Tiến độ thực hiện": how far the steps got', () => {
  it('counts the finished steps while the run goes on', () => {
    const steps = [step(1, 'SUCCEEDED'), step(2, 'RUNNING'), step(3, 'PENDING')];
    const progress = summarizeSagaProgress(steps);
    expect(progress).toEqual({ total: 3, done: 1, failed: false, undoing: false, undone: false, halted: false });
    expect(progressChip(progress)).toEqual({ label: '1/3 bước xong', tone: 'info' });
    expect(progressChip(summarizeSagaProgress([step(1, 'SUCCEEDED'), step(2, 'SUCCEEDED')]))).toEqual({
      label: '2/2 bước xong',
      tone: 'success',
    });
  });

  it('keeps waiting steps as "Chờ đến lượt" while the run goes on (the customer has not answered yet)', () => {
    const waiting = step(5, 'PENDING');
    expect(displayedStepStatus(waiting, summarizeSagaProgress([step(4, 'SUCCEEDED'), waiting]).halted)).toBe('PENDING');
  });

  it('shows steps that never started as "Không thực hiện" once a step failed', () => {
    const steps = [step(1, 'COMPENSATED'), step(2, 'COMPENSATED'), step(3, 'FAILED', { error_code: 'ERR_BANK_TOKEN_REVOKE_TIMEOUT' }), step(4, 'PENDING')];
    const progress = summarizeSagaProgress(steps);
    expect(progress).toMatchObject({ failed: true, undone: true, halted: true, done: 0 });
    expect(displayedStepStatus(steps[3], progress.halted)).toBe('SKIPPED');
    // Steps that ran keep their own status: a failed step is not "skipped" and an undone one stays undone.
    expect(displayedStepStatus(steps[2], progress.halted)).toBe('FAILED');
    expect(displayedStepStatus(steps[0], progress.halted)).toBe('COMPENSATED');
    expect(progressChip(progress)).toEqual({ label: 'Đã dừng và hoàn lại', tone: 'danger' });
  });

  it('reads an expired customer link as undone, not failed, and its unfinished steps as not run', () => {
    const steps = [step(1, 'COMPENSATED'), step(4, 'COMPENSATED'), step(5, 'PENDING'), step(6, 'PENDING')];
    const progress = summarizeSagaProgress(steps);
    expect(progress).toMatchObject({ failed: false, undone: true, halted: true });
    expect(progressChip(progress)).toEqual({ label: 'Đã hoàn lại', tone: 'warning' });
    expect(displayedStepStatus(steps[2], progress.halted)).toBe('SKIPPED');
  });

  it('says when a step is being undone, and when a step failed with nothing to undo', () => {
    expect(progressChip(summarizeSagaProgress([step(1, 'COMPENSATING'), step(2, 'FAILED')]))).toEqual({
      label: 'Đang hoàn lại',
      tone: 'warning',
    });
    expect(progressChip(summarizeSagaProgress([step(1, 'FAILED'), step(2, 'PENDING')]))).toEqual({
      label: 'Đã dừng do sự cố',
      tone: 'danger',
    });
  });

  it('puts the steps in the order they run', () => {
    expect(orderedSteps([step(3, 'PENDING'), step(1, 'SUCCEEDED'), step(2, 'RUNNING')]).map((s) => s.step_index)).toEqual([1, 2, 3]);
  });
});

describe('"Tiến độ thực hiện": the wallet state a step left behind', () => {
  it('reads an explicit state, and a scam freeze from the frozen wallets', () => {
    expect(walletStatusOf(step(1, 'SUCCEEDED', { result_json: { accountStatus: 'FROZEN_ESTATE_HOLD' } }))).toBe('FROZEN_ESTATE_HOLD');
    expect(walletStatusOf(step(4, 'SUCCEEDED', { result_json: { accountStatus: 'CLOSED_ESTATE_SETTLED' } }))).toBe('CLOSED_ESTATE_SETTLED');
    expect(walletStatusOf(step(1, 'SUCCEEDED', { result_json: { frozenIds: ['ACC-1'] } }))).toBe('FROZEN_OUTBOUND');
  });

  it('says nothing for a step that did not finish, has no result or names a state that is not a wallet state', () => {
    expect(walletStatusOf(step(1, 'RUNNING', { result_json: { accountStatus: 'FROZEN_ESTATE_HOLD' } }))).toBeNull();
    expect(walletStatusOf(step(1, 'COMPENSATED', { result_json: { frozenIds: ['ACC-1'] } }))).toBeNull();
    expect(walletStatusOf(step(1, 'SUCCEEDED'))).toBeNull();
    expect(walletStatusOf(step(1, 'SUCCEEDED', { result_json: { accountStatus: 'NOT_A_STATE', frozenIds: [] } }))).toBeNull();
  });
});

describe('Audit log: is it intact', () => {
  it('is intact when every row has its seal and the seal of the row before', () => {
    const logs = [row(1, { prev_hash: '0'.repeat(64) }), row(2), row(3)];
    expect(auditIntegrity(logs)).toBe('INTACT');
    expect(describeIntegrity(logs)).toMatchObject({ state: 'INTACT', chip: 'Audit log toàn vẹn', tone: 'success' });
    expect(describeIntegrity(logs).sentence).toBe('Mỗi dòng được niêm phong với dòng trước nên không ai sửa được mà không để lại dấu vết.');
  });

  it('is still intact when rows of another ticket sit between two rows of this one', () => {
    // Row 3 points at a row that is not in this list: the chain is per session, so that is not a break.
    const logs = [row(1), row(2), row(3, { prev_hash: 'hash-of-a-row-of-another-ticket' })];
    expect(auditIntegrity(logs)).toBe('INTACT');
  });

  it('says a row lacks its seal when a hash is missing', () => {
    expect(auditIntegrity([row(1), row(2, { entry_hash: '' })])).toBe('MISSING_SEAL');
    expect(auditIntegrity([row(1, { prev_hash: '' })])).toBe('MISSING_SEAL');
    expect(describeIntegrity([row(1), row(2, { entry_hash: '' })])).toMatchObject({
      state: 'MISSING_SEAL',
      chip: 'Có dòng thiếu dấu xác thực',
      tone: 'warning',
    });
  });

  it('the answer of the server wins over the local check of the seals', () => {
    const noSeal = [row(1), row(2, { entry_hash: '' })];
    expect(describeIntegrity(noSeal, { valid: true, count: 14 })).toMatchObject({ state: 'INTACT', chip: 'Audit log toàn vẹn', tone: 'success' });
    expect(describeIntegrity(noSeal, { valid: true, count: 14 }).sentence).toContain('14 dòng');
    // A local check that looks fine does not hide a chain the server found broken.
    expect(describeIntegrity([row(1), row(2)], { valid: false, count: 14 })).toMatchObject({
      state: 'BROKEN',
      chip: 'Audit log bị sửa',
      tone: 'danger',
    });
    // No answer from the server (null or not asked): the local check as before.
    expect(describeIntegrity(noSeal, null).state).toBe('MISSING_SEAL');
    expect(describeIntegrity(noSeal).state).toBe('MISSING_SEAL');
    // Nothing to judge: no chip, whatever the server says.
    expect(describeIntegrity([], { valid: false, count: 0 })).toMatchObject({ state: 'EMPTY', chip: '' });
  });
  it('has no chip when there is no row', () => {
    expect(auditIntegrity([])).toBe('EMPTY');
    expect(describeIntegrity([])).toMatchObject({ state: 'EMPTY', chip: '' });
    expect(describeIntegrity([]).sentence).toContain('chưa có dòng Audit log nào');
  });
});

describe('Audit log: which rows are shown', () => {
  const logs = Array.from({ length: 10 }, (_, i) => row(i + 1));

  it('shows every row when there is no limit or the log is not longer than the limit', () => {
    expect(visibleAuditRows(logs, undefined, false)).toEqual({ rows: logs, hiddenCount: 0, collapsible: false });
    expect(visibleAuditRows(logs, 10, false)).toEqual({ rows: logs, hiddenCount: 0, collapsible: false });
    expect(visibleAuditRows(logs, 25, false).rows).toHaveLength(10);
    expect(visibleAuditRows(logs, 0, false).rows).toHaveLength(10);
    expect(visibleAuditRows([], 6, false)).toEqual({ rows: [], hiddenCount: 0, collapsible: false });
  });

  it('shows the newest rows, oldest of them first, and counts the rows left out', () => {
    const view = visibleAuditRows(logs, 6, false);
    expect(view.rows.map((r) => r.audit_id)).toEqual(['AUD-5', 'AUD-6', 'AUD-7', 'AUD-8', 'AUD-9', 'AUD-10']);
    expect(view).toMatchObject({ hiddenCount: 4, collapsible: true });
    expect(olderRowsText(view.hiddenCount)).toBe('Xem 4 dòng trước đó');
  });

  it('shows all rows again when the person asks for the earlier ones, and stays collapsible', () => {
    expect(visibleAuditRows(logs, 6, true)).toEqual({ rows: logs, hiddenCount: 0, collapsible: true });
  });
});

describe('Audit log: the technical code of a row', () => {
  it('shows the first 8 characters of the seal, or a dash', () => {
    expect(sealPrefix('3fa9c21b77d0aa0000000000000000000000000000000000000000000000beef')).toBe('3fa9c21b');
    expect(sealPrefix('abc')).toBe('abc');
    expect(sealPrefix('')).toBe('—');
    expect(sealPrefix(null)).toBe('—');
  });
});
