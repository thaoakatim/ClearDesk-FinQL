import { describe, expect, it, vi } from 'vitest';
import type { Task } from '@shared/types';
import { answerGroundedCopilotQuestion, sanitizePayloadForLlm } from '@server/ai/copilot-agent';
import { aiRouter } from '@server/ai/provider';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { createTestDb } from '@server/db/client';
import { listAuditLogsByRun } from '@server/db/repositories/audit.repo';
import { ensureSession } from '@server/db/repositories/session.repo';
import { applyRbacPiiMask } from '@server/finql/pii-masker';
import { serializeTaskForActor } from '@server/http/middleware/mask-serializer';

describe('Mask-on-Read & Zero-PII-to-LLM Guards', () => {
  it('preserves raw internal payload while masking on read for Tier 1 and auditing Tier 2 unmasked views', () => {
    const db = createTestDb();
    ensureSession(db, 'sess-mask-1', seedSandboxForSession);

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO tickets (ticket_id, session_id, channel, severity, playbook_type, status, subject_ref_id, title, description, created_at)
       VALUES ('TKT-1', 'sess-mask-1', 'SYSTEM_EVENT', 'P1_CONSOLIDATION', 'PLAYBOOK_1_CONSOLIDATION', 'OPEN', 'CIF-1001', 'Test', 'Test', ?)`,
    ).run(now);
    db.prepare(
      `INSERT INTO runs (run_id, session_id, ticket_id, playbook_type, trigger_source, initiated_role, status, created_at, updated_at)
       VALUES ('RUN-1', 'sess-mask-1', 'TKT-1', 'PLAYBOOK_1_CONSOLIDATION', 'TEST', 'CSKH_TIER1', 'WAITING_HUMAN', ?, ?)`,
    ).run(now, now);

    const rawTask: Task = {
      task_id: 'TSK-1',
      session_id: 'sess-mask-1',
      run_id: 'RUN-1',
      ticket_id: 'TKT-1',
      task_type: 'FINQL_QUERY',
      step_order: 1,
      depends_on_task_id: null,
      status: 'SUCCEEDED',
      requested_by_role: 'CSKH_TIER1',
      sensitivity_level: 'PII_SENSITIVE',
      idempotency_key: 'k-1',
      ai_spec_json: null,
      compiled_finql: null,
      input_payload: null,
      result_payload: {
        accounts: [{ national_id: '079201004512', phone: '0909123456', bank_account_no: '1029388821' }],
      },
      error_code: null,
      error_message: null,
      attempt_count: 1,
      max_retries: 3,
      lease_owner: null,
      lease_expires_at: null,
      latency_ms: 10,
      created_at: now,
      started_at: now,
      completed_at: now,
    };

    const tier1View = serializeTaskForActor(db, rawTask, 'CSKH_TIER1', 'staff-tier1');
    expect(JSON.stringify(tier1View.result_payload)).not.toContain('079201004512');
    expect(JSON.stringify(tier1View.result_payload)).not.toContain('0909123456');

    const tier2View = serializeTaskForActor(db, rawTask, 'RISK_OPS_TIER2', 'staff-tier2');
    expect(JSON.stringify(tier2View.result_payload)).toContain('079201004512');
    expect(JSON.stringify(tier2View.result_payload)).toContain('0909123456');

    const audits = listAuditLogsByRun(db, 'sess-mask-1', 'RUN-1');
    expect(audits.some((a) => a.action === 'PII_UNMASKED_VIEW')).toBe(true);
    db.close();
  });

  it('masks the CCCD echoed in AUDIT ESTATE_CLAIM results and heir OCR, but keeps CIF references readable', () => {
    const byCccd = { nationalIdOrCif: '079160009001', walletBalanceVnd: 1 };
    expect(applyRbacPiiMask(byCccd, 'CSKH_TIER1').nationalIdOrCif).toBe('079******001');
    expect(sanitizePayloadForLlm(byCccd).nationalIdOrCif).toBe('079******001');
    expect(applyRbacPiiMask(byCccd, 'RISK_OPS_TIER2').nationalIdOrCif).toBe('079160009001'); // audited unmasked view
    expect(applyRbacPiiMask(byCccd, 'CUSTOMER_HANDOFF').nationalIdOrCif).toBe('*********001');
    expect(applyRbacPiiMask({ nationalIdOrCif: 'CIF-ESTATE-001' }, 'CSKH_TIER1').nationalIdOrCif).toBe('CIF-ESTATE-001');

    const heirs = { heirs: [{ fullName: 'Người thừa kế A', nationalId: '079165001201', sharePercent: 60 }] };
    const masked = applyRbacPiiMask(heirs, 'CSKH_TIER1');
    expect(masked.heirs[0].nationalId).toBe('079******201');
    expect(masked.heirs[0].sharePercent).toBe(60);
  });

  it('strips PII before sending context to LLM (Zero-PII-to-LLM)', () => {
    const raw = { national_id: '079201004512', phone: '0909123456', device_fingerprint: 'dev_rogue_emulator' };
    const sanitized = sanitizePayloadForLlm(raw);
    expect(sanitized.national_id).toBe('079******512');
    expect(sanitized.phone).toBe('090****456');
    expect(applyRbacPiiMask(raw, 'CUSTOMER_HANDOFF').device_fingerprint).toBe('REDACTED');
  });

  it('redacts biometric_template_hash for Tier 1 and the Handoff, keeps it for audited Tier 2, and never sends it to an LLM', async () => {
    const cluster = {
      matchedCifIds: ['CIF-1001'],
      accounts: [{ account_id: 'ACC-OLD-A', cif_id: 'CIF-1001', national_id: '079201004512', biometric_template_hash: 'bio_hash_1001' }],
    };

    expect(applyRbacPiiMask(cluster, 'CSKH_TIER1').accounts[0].biometric_template_hash).toBe('REDACTED');
    expect(applyRbacPiiMask(cluster, 'CUSTOMER_HANDOFF').accounts[0].biometric_template_hash).toBe('REDACTED');
    expect(applyRbacPiiMask(cluster, 'RISK_OPS_TIER2').accounts[0].biometric_template_hash).toBe('bio_hash_1001');
    expect(sanitizePayloadForLlm(cluster).accounts[0].biometric_template_hash).toBe('REDACTED');

    // The real prompt: the grounded Copilot answer is built from the sanitized context only.
    const synthesize = vi.spyOn(aiRouter, 'synthesizeText').mockResolvedValue({ data: 'Cụm 1 ví.', aiMode: 'bedrock' });
    await answerGroundedCopilotQuestion({
      question: 'Tóm tắt cụm định danh',
      rawFinqlResult: cluster as unknown as Record<string, unknown>,
      citedTaskIds: ['TSK-1'],
    });
    const prompt = synthesize.mock.calls[0][0];
    expect(prompt).not.toContain('bio_hash_1001');
    expect(prompt).not.toContain('079201004512');
    expect(prompt).toContain('REDACTED');
    synthesize.mockRestore();
  });

  it('masks wallet holder_name for Tier 1 while keeping full name for Tier 2', () => {
    const trail = {
      rootAccountId: 'ACC-VICTIM-301',
      depthHops: 2,
      withinMinutes: 30,
      edges: [],
      flaggedAccountIds: ['ACC-MULE-F1'],
      wallets: [
        { account_id: 'ACC-VICTIM-301', holder_name: 'Trần Thị Bình', phone: '0901234789' },
        { account_id: 'ACC-MULE-F1', holder_name: 'Nguyễn An', phone: '0912345678' },
      ],
    };
    const tier1 = applyRbacPiiMask(trail, 'CSKH_TIER1');
    expect(tier1.wallets[0].holder_name).toBe('Trần T** B**');
    expect(tier1.wallets[0].phone).toBe('090****789');
    expect(tier1.wallets[1].holder_name).toBe('Nguyễn A**');

    const tier2 = applyRbacPiiMask(trail, 'RISK_OPS_TIER2');
    expect(tier2.wallets[0].holder_name).toBe('Trần Thị Bình');
    expect(tier2.wallets[0].phone).toBe('0901234789');
  });
});
