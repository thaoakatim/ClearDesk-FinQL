import { describe, expect, it } from 'vitest';
import type { ChildRunSummary, RunDetailResponse, RunStatus } from '../src/shared/types';
// Client unit tests import the pure client modules on purpose (relative path: no `@client/*` in the test tsconfig).
// eslint-disable-next-line no-restricted-imports
import {
  evidenceRerunNotice,
  OPEN_RETRY_LABEL,
  RERUN_EVIDENCE_LABEL,
  rerunResultMessage,
  retryNotice,
  SEE_PREVIOUS_LABEL,
} from '../src/client/lib/run-notices';

function detail(opts: {
  status?: RunStatus;
  retryOf?: string | null;
  retryRun?: ChildRunSummary | null;
  evidenceRerunAvailable?: boolean;
}): RunDetailResponse {
  return {
    run: {
      run_id: 'RUN-1',
      session_id: 'S1',
      ticket_id: 'TCK-1',
      playbook_type: 'PLAYBOOK_1_CONSOLIDATION',
      trigger_source: 'TEST',
      initiated_role: 'CSKH_TIER1',
      status: opts.status ?? 'WAITING_HUMAN',
      parent_run_id: null,
      retry_of_run_id: opts.retryOf ?? null,
      created_at: '2026-11-20T00:00:00.000Z',
      updated_at: '2026-11-20T00:00:00.000Z',
    },
    retryRun: opts.retryRun,
    evidenceRerunAvailable: opts.evidenceRerunAvailable,
  } as unknown as RunDetailResponse;
}

const RETRY: ChildRunSummary = {
  run_id: 'RUN-2',
  playbook_type: 'PLAYBOOK_1_CONSOLIDATION',
  status: 'WAITING_HUMAN',
  trigger_source: 'RETRY_AFTER_ROLLBACK',
  created_at: '2026-11-20T00:01:00.000Z',
};

describe('retryNotice', () => {
  it('shows nothing for a run that neither rolled back nor is a retry', () => {
    expect(retryNotice(detail({}))).toBeNull();
    expect(retryNotice(detail({ status: 'COMPLETED' }))).toBeNull();
  });
  it('a rolled-back run with a retry run offers to open it', () => {
    const notice = retryNotice(detail({ status: 'ROLLED_BACK', retryRun: RETRY }));
    expect(notice).toMatchObject({ title: 'Lần xử lý này đã dừng', open: { label: OPEN_RETRY_LABEL, runId: 'RUN-2' }, previous: null });
    expect(notice?.body).toContain('mở sẵn lần thử mới');
  });
  it('a rolled-back run without a retry run says so and offers nothing to open', () => {
    const notice = retryNotice(detail({ status: 'ROLLED_BACK', retryRun: null }));
    expect(notice?.open).toBeNull();
    expect(notice?.body).toContain('chưa có lần thử mới');
  });
  it('a retry run points back to the run that stopped', () => {
    const notice = retryNotice(detail({ retryOf: 'RUN-0' }));
    expect(notice).toMatchObject({ title: 'Đây là lần thử mới', open: null, previous: { label: SEE_PREVIOUS_LABEL, runId: 'RUN-0' } });
  });
  it('a retry run that rolled back too points both ways', () => {
    const notice = retryNotice(detail({ status: 'ROLLED_BACK', retryOf: 'RUN-0', retryRun: RETRY }));
    expect(notice?.open?.runId).toBe('RUN-2');
    expect(notice?.previous?.runId).toBe('RUN-0');
  });
  it('holds none of the technical words of the staff screens', () => {
    const notice = retryNotice(detail({ status: 'ROLLED_BACK', retryOf: 'RUN-0', retryRun: RETRY }));
    const text = [notice?.title, notice?.body].join(' ');
    expect(text).not.toMatch(/Saga|Rollback|Playbook|ERR_|\bRun\b/);
  });
});

describe('evidenceRerunNotice', () => {
  it('shows only when the server says the evidence query can be run again', () => {
    expect(evidenceRerunNotice(detail({}))).toBeNull();
    expect(evidenceRerunNotice(detail({ evidenceRerunAvailable: false }))).toBeNull();
    expect(evidenceRerunNotice(detail({ evidenceRerunAvailable: true }))).toMatchObject({
      title: 'Tra cứu dữ liệu bị lỗi',
      actionLabel: RERUN_EVIDENCE_LABEL,
    });
  });
});

describe('rerunResultMessage', () => {
  it('tells whether the new query already worked, failed again, or is still running', () => {
    expect(rerunResultMessage('SUCCEEDED').title).toBe('Đã chạy lại tra cứu');
    expect(rerunResultMessage('DEAD_LETTERED').title).toBe('Tra cứu vẫn bị lỗi');
    expect(rerunResultMessage('FAILED_VALIDATION').title).toBe('Tra cứu vẫn bị lỗi');
    expect(rerunResultMessage('QUEUED').title).toBe('Đã gửi yêu cầu chạy lại');
    expect(rerunResultMessage('RUNNING').title).toBe('Đã gửi yêu cầu chạy lại');
  });
});
