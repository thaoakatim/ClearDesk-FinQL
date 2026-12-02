import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { verifyAuditChain } from '@server/db/repositories/audit.repo';
import { approve, closeHttp, db, http, inject, newSession, runDetail } from './helpers';

afterEach(() => {
  vi.useRealTimers();
});
afterAll(closeHttp);

function unmaskedViews(sessionId: string, taskId: string) {
  return db()
    .prepare(
      `SELECT detail_json FROM audit_logs
       WHERE session_id = ? AND task_id = ? AND action = 'PII_UNMASKED_VIEW' ORDER BY rowid`,
    )
    .all(sessionId, taskId)
    .map((r) => JSON.parse((r as { detail_json: string }).detail_json) as Record<string, unknown>);
}

describe('H9 — PII_UNMASKED_VIEW is audited once per (task, viewer) per 5 minutes', () => {
  it('20 consecutive Tier 2 reads of a run write one audit row; the hash-chain stays valid', async () => {
    const sid = newSession('pii-throttle');
    const { runId, taskId } = await inject(sid, 'duplicate-clean');

    for (let i = 0; i < 20; i++) {
      const detail = await runDetail(sid, runId, 'RISK_OPS_TIER2');
      expect(JSON.stringify(detail.tasks)).toContain('079201004512'); // audited unmasked view
    }
    const rows = unmaskedViews(sid, taskId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ viewed_by_role: 'RISK_OPS_TIER2', view_count: 1, window_minutes: 5 });
    expect(verifyAuditChain(db(), sid).valid).toBe(true);

    // After the window the next read logs again and carries the 19 reads that were skipped.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    await runDetail(sid, runId, 'RISK_OPS_TIER2');
    const after = unmaskedViews(sid, taskId);
    expect(after).toHaveLength(2);
    expect(after[1].view_count).toBe(20);
    expect(verifyAuditChain(db(), sid).valid).toBe(true);
  });

  it('Tier 1 reads are masked and never write PII_UNMASKED_VIEW', async () => {
    const sid = newSession('pii-tier1');
    const { runId, taskId } = await inject(sid, 'duplicate-clean');
    const detail = await runDetail(sid, runId, 'CSKH_TIER1');
    expect(JSON.stringify(detail.tasks)).not.toContain('079201004512');
    expect(JSON.stringify(detail.tasks)).toContain('079******512');
    expect(unmaskedViews(sid, taskId)).toHaveLength(0);
  });
});

function runViews(sessionId: string, runId: string, source: string) {
  return db()
    .prepare(
      `SELECT detail_json FROM audit_logs
       WHERE session_id = ? AND run_id = ? AND task_id IS NULL AND action = 'PII_UNMASKED_VIEW'
         AND json_extract(detail_json, '$.source') = ? ORDER BY rowid`,
    )
    .all(sessionId, runId, source)
    .map((r) => JSON.parse((r as { detail_json: string }).detail_json) as Record<string, unknown>);
}

describe('PII_UNMASKED_VIEW also covers run-level data (Customer Handoff phone, Outbox)', () => {
  it('Tier 2 reads of an unmasked Handoff phone write one row per window; Tier 1 and PII-free reads write none', async () => {
    const sid = newSession('pii-handoff');
    const { runId } = await inject(sid, 'duplicate-clean');
    const approved = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
    const token = approved.body.demoHandoffToken as string;

    // Before the customer types a phone there is nothing unmasked to show.
    await runDetail(sid, runId, 'RISK_OPS_TIER2');
    const verify = await http()
      .post(`/api/handoff/${token}/verify`)
      .send({ phone: '0977000111', otpCode: '123456', biometricMatch: true });
    expect(verify.status).toBe(200);

    for (let i = 0; i < 6; i++) {
      expect((await runDetail(sid, runId, 'RISK_OPS_TIER2')).customerHandoff?.new_phone_input).toBe('0977000111');
    }
    const rows = runViews(sid, runId, 'CUSTOMER_HANDOFF');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ viewed_by_role: 'RISK_OPS_TIER2', source: 'CUSTOMER_HANDOFF', window_minutes: 5 });
    expect(JSON.stringify(rows[0])).not.toContain('0977000111');

    await runDetail(sid, runId, 'CSKH_TIER1');
    expect(runViews(sid, runId, 'CUSTOMER_HANDOFF')).toHaveLength(1);
    expect(runViews(sid, runId, 'OUTBOX')).toHaveLength(0);
    expect(verifyAuditChain(db(), sid).valid).toBe(true);
  });
});
