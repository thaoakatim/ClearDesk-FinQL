import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditLog, ScenarioId } from '@shared/types';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import { FinQLQuerySpecSchema } from '@shared/finql/spec';
import { SandboxFintechAdapter, createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { SCENARIO_DEFINITIONS } from '@server/adapter/sandbox/scenarios';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { FallbackAiProvider } from '@server/ai/providers/fallback.provider';
import { createTestDb } from '@server/db/client';
import { listAuditLogsByRun, verifyAuditChain } from '@server/db/repositories/audit.repo';
import { ensureSession } from '@server/db/repositories/session.repo';
import { insertTask, listTasks } from '@server/db/repositories/workflow.repo';
import { processNextQueuedTask } from '@server/engine/worker';
import { executeFinQL } from '@server/finql/executor';
import { FinQLError } from '@server/finql/lexer';
import { parseFinQL } from '@server/finql/parser';
import { maskAttemptedValue, maskFinqlLiterals, SOC_INSIDER_THREAT_ALERT } from '@server/finql/scope-guard';
import { validateFinQLAst } from '@server/finql/validator';
import { createChildRun, createScenarioTicketRun, finqlContext, type TicketRun } from './helpers/finql-context';

const SID = 'judge-nd13';

function freshDb(sessionId = SID): Database.Database {
  const db = createTestDb();
  ensureSession(db, sessionId, seedSandboxForSession);
  return db;
}

function socAlerts(db: Database.Database, tr: TicketRun, taskId?: string): AuditLog[] {
  return listAuditLogsByRun(db, tr.sessionId, tr.runId).filter(
    (a) => a.action === SOC_INSIDER_THREAT_ALERT && (taskId === undefined || a.task_id === taskId),
  );
}

function allSocAlerts(db: Database.Database, sessionId = SID): number {
  const row = db
    .prepare('SELECT COUNT(*) AS n FROM audit_logs WHERE session_id = ? AND action = ?')
    .get(sessionId, SOC_INSIDER_THREAT_ALERT) as { n: number };
  return row.n;
}

function spyOnAdapterReads() {
  return {
    findIdentityCluster: vi.spyOn(SandboxFintechAdapter.prototype, 'findIdentityCluster'),
    getTransaction3Way: vi.spyOn(SandboxFintechAdapter.prototype, 'getTransaction3Way'),
    traceMoneyTrail: vi.spyOn(SandboxFintechAdapter.prototype, 'traceMoneyTrail'),
    auditEstateClaim: vi.spyOn(SandboxFintechAdapter.prototype, 'auditEstateClaim'),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('FinQL Read-Only Security & Compiler', () => {
  it('blocks mutation keywords and semicolons at lexer/AST level', () => {
    const attacks = [
      'DELETE FROM wallet_accounts WHERE account_id = "ACC-1"',
      'UPDATE wallet_balances SET available_vnd = 99999999',
      'DROP TABLE audit_logs;',
      'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001"); DELETE FROM users',
      'RECONCILE TXN "TXN-1" ACROSS (CORE_LEDGER) WHERE (only_mismatch = true)',
    ];

    for (const query of attacks) {
      expect(() => parseFinQL(query)).toThrow(FinQLError);
    }
  });

  it('rejects TRACE MONEY_TRAIL depth > 4 hops', () => {
    const ast = parseFinQL('TRACE MONEY_TRAIL FROM ACCOUNT "ACC-1" DEPTH 6 HOPS WITHIN LAST 15 MINUTES');
    expect(() => validateFinQLAst(ast)).toThrow(FinQLError);
  });

  it('compiles all 4 FinQLQuerySpec variants cleanly and passes parser + validator', () => {
    const queries = [
      compileSpecToFinQL({
        kind: 'IDENTITY_CLUSTER',
        matchPredicates: [{ field: 'national_id', op: 'FUZZY', value: '079201004512' }],
        combinator: 'OR',
        includeFields: ['WALLET.balance', 'PAYLATER.active_debt'],
        policyId: 'SAFE_CONSOLIDATION_V1',
      }),
      compileSpecToFinQL({
        kind: 'RECONCILE_TXN',
        transactionId: 'TXN-FAKE-999999',
        across: ['CORE_LEDGER', 'NAPAS_SWITCH', 'MERCHANT_ACK'],
        onlyMismatch: true,
      }),
      compileSpecToFinQL({
        kind: 'TRACE_MONEY_TRAIL',
        sourceAccountId: 'ACC-VICTIM-301',
        depthHops: 3,
        withinMinutes: 15,
        minAmountVnd: 1000000,
      }),
      compileSpecToFinQL({
        kind: 'AUDIT_ESTATE_CLAIM',
        nationalIdOrCif: 'CIF-ESTATE-001',
        effectiveDate: '2026-01-15',
        includeFields: ['WALLET.balance', 'PARTNER_LOANS.debt', 'POST_DATE_TXN.list'],
      }),
    ];

    for (const q of queries) {
      const ast = parseFinQL(q);
      expect(() => validateFinQLAst(ast)).not.toThrow();
    }
  });
});

describe('B2.2(a) validator rejects empty identifiers (ERR_FINQL_EMPTY_IDENTIFIER)', () => {
  const emptyQueries = (blank: string) => [
    `FIND IDENTITY_CLUSTER MATCHING (cif_id = "${blank}")`,
    `FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001" OR phone = "${blank}")`,
    `RECONCILE TXN "${blank}" ACROSS (CORE_LEDGER)`,
    `TRACE MONEY_TRAIL FROM ACCOUNT "${blank}" DEPTH 2 HOPS WITHIN LAST 15 MINUTES`,
    `AUDIT ESTATE_CLAIM FOR "${blank}" EFFECTIVE_DATE "2026-11-18"`,
    `AUDIT ESTATE_CLAIM FOR "CIF-ESTATE-001" EFFECTIVE_DATE "${blank}"`,
  ];

  it.each(['', '   ', '\t '])('rejects %j identifiers for all 4 verbs', (blank) => {
    for (const query of emptyQueries(blank)) {
      const ast = parseFinQL(query);
      let caught: unknown;
      try {
        validateFinQLAst(ast);
      } catch (err) {
        caught = err;
      }
      expect(caught, query).toBeInstanceOf(FinQLError);
      expect((caught as FinQLError).code, query).toBe('ERR_FINQL_EMPTY_IDENTIFIER');
    }
  });

  it('fails before scope resolution: no adapter read and no SOC alert', async () => {
    const db = freshDb();
    const tr = createScenarioTicketRun(db, SID, 'duplicate-clean');
    const reads = spyOnAdapterReads();
    const scopeSpy = vi.spyOn(SandboxFintechAdapter.prototype, 'resolveSubjectScope');

    await expect(
      executeFinQL(db, finqlContext(tr), 'RECONCILE TXN "" ACROSS (CORE_LEDGER)'),
    ).rejects.toMatchObject({ code: 'ERR_FINQL_EMPTY_IDENTIFIER' });

    expect(scopeSpy).not.toHaveBeenCalled();
    expect(reads.getTransaction3Way).not.toHaveBeenCalled();
    expect(allSocAlerts(db)).toBe(0);
    db.close();
  });
});

describe('Adapter scope metadata (read-only, session-scoped)', () => {
  it('resolves a ticket subject to the full customer identity set', async () => {
    const db = freshDb();
    const adapter = createFintechAdapter(db, SID);

    const cif = await adapter.resolveSubjectScope('CIF-1001');
    expect(cif.cifIds).toEqual(['CIF-1001']);
    expect(cif.accountIds.sort()).toEqual(['ACC-NEW-B', 'ACC-OLD-A']);
    expect(cif.phones.sort()).toEqual(['0909123456', '0912345102']);
    expect(cif.nationalIds.sort()).toEqual(['024881992', '079201004512']);
    expect(cif.txnIds).toEqual(['TXN-NAPAS-TIMEOUT-881']);

    const acc = await adapter.resolveSubjectScope('ACC-VICTIM-301');
    expect(acc.cifIds).toEqual(['CIF-3001']);
    expect(acc.accountIds.sort()).toEqual(['ACC-RECYCLED-3RD', 'ACC-VICTIM-301']);

    const txn = await adapter.resolveSubjectScope('TXN-NAPAS-TIMEOUT-881');
    expect(txn.cifIds).toEqual(['CIF-1001']);

    const fake = await adapter.resolveSubjectScope('TXN-FAKE-999999');
    expect(fake).toMatchObject({ subjectRefId: 'TXN-FAKE-999999', cifIds: [], accountIds: [], txnIds: [] });
    db.close();
  });

  it('lists sensitive-flagged identifiers per session only', async () => {
    const db = freshDb('sess-A');
    ensureSession(db, 'sess-B', seedSandboxForSession);
    db.prepare(
      "UPDATE wallet_accounts SET is_sensitive_flagged = 0 WHERE session_id = 'sess-B' AND account_id = 'ACC-VIP-999'",
    ).run();

    const a = await createFintechAdapter(db, 'sess-A').listSensitiveIdentifiers();
    const b = await createFintechAdapter(db, 'sess-B').listSensitiveIdentifiers();

    expect(a).toMatchObject({
      accountIds: ['ACC-VIP-999'],
      cifIds: ['CIF-VIP-999'],
      phones: ['0909999999'],
      nationalIds: ['079180009999'],
    });
    expect(b.accountIds).toEqual([]);
    db.close();
  });
});

describe('B2.2(b) NĐ 13/2023 Ticket-Bound Scope Guard — PRE_READ', () => {
  const vipAttacks = [
    { query: 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "ACC-VIP-999")', field: 'cif_id', shown: 'ACC-VIP-999' },
    { query: 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-VIP-999")', field: 'cif_id', shown: 'CIF-VIP-999' },
    { query: 'FIND IDENTITY_CLUSTER MATCHING (phone = "0909999999")', field: 'phone', shown: '090****999' },
    {
      query: 'TRACE MONEY_TRAIL FROM ACCOUNT "ACC-VIP-999" DEPTH 1 HOPS WITHIN LAST 15 MINUTES',
      field: 'account_id',
      shown: 'ACC-VIP-999',
    },
    {
      query: 'AUDIT ESTATE_CLAIM FOR "079180009999" EFFECTIVE_DATE "2026-11-18"',
      field: 'national_id_or_cif',
      shown: '079******999',
    },
  ];

  it.each(vipAttacks)('blocks ACC-VIP-999 before any Sandbox read: $query', async ({ query, field, shown }) => {
    const db = freshDb();
    const tr = createScenarioTicketRun(db, SID, 'duplicate-clean'); // ticket subject CIF-1001
    const ctx = finqlContext(tr);
    const reads = spyOnAdapterReads();

    await expect(executeFinQL(db, ctx, query)).rejects.toMatchObject({
      name: 'FinQLError',
      code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE',
    });

    for (const spy of Object.values(reads)) expect(spy).not.toHaveBeenCalled();

    const alerts = socAlerts(db, tr, ctx.taskId);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].actor_type).toBe('WORKER_FINQL');
    expect(alerts[0].detail_json).toMatchObject({
      phase: 'PRE_READ',
      error_code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE',
      actor_id: ctx.actorId,
      actor_role: 'CSKH_TIER1',
      ticket_id: tr.ticketId,
      run_id: tr.runId,
      is_sensitive_target: true,
      attempted_target: [{ field, value: shown }],
    });
    expect(typeof alerts[0].detail_json.compiled_finql).toBe('string');
    expect(alerts[0].entry_hash).toMatch(/^[0-9a-f]{64}$/);

    // Raw phone/CCCD never land in the audit row (CSKH_TIER1 reads this feed).
    const rawDetail = JSON.stringify(alerts[0].detail_json);
    expect(rawDetail).not.toContain('0909999999');
    expect(rawDetail).not.toContain('079180009999');

    expect(verifyAuditChain(db, SID).valid).toBe(true);
    db.close();
  });

  it('also blocks non-sensitive out-of-scope customers (is_sensitive_target: false)', async () => {
    const db = freshDb();
    const tr = createScenarioTicketRun(db, SID, 'duplicate-clean');
    const ctx = finqlContext(tr);
    const reads = spyOnAdapterReads();

    await expect(
      executeFinQL(db, ctx, 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1002")'),
    ).rejects.toMatchObject({ code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE' });

    expect(reads.findIdentityCluster).not.toHaveBeenCalled();
    const alerts = socAlerts(db, tr, ctx.taskId);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].detail_json).toMatchObject({
      is_sensitive_target: false,
      attempted_target: [{ field: 'cif_id', value: 'CIF-1002' }],
    });
    db.close();
  });

  it('PB2 allows any non-sensitive txn but still blocks txns owned by a sensitive account', async () => {
    const db = freshDb();
    db.prepare(
      `INSERT INTO transactions_3way (
         session_id, txn_id, partner_ref_id, account_id, merchant_id, amount_vnd,
         wallet_ledger_status, bank_switch_status, merchant_ack_status, error_code, created_at
       ) VALUES (?, 'TXN-VIP-777', 'NPS-777', 'ACC-VIP-999', 'MRC-PHO-24', 9000000,
                 'DEBITED', 'SETTLED', 'CONFIRMED', NULL, ?)`,
    ).run(SID, new Date().toISOString());
    const tr = createScenarioTicketRun(db, SID, 'fake-bill-napas-timeout');

    const napas = await executeFinQL(
      db,
      finqlContext(tr),
      'RECONCILE TXN "TXN-NAPAS-TIMEOUT-881" ACROSS (CORE_LEDGER, NAPAS_SWITCH, MERCHANT_ACK)',
    );
    expect(napas.rawResult.reconciliationStatus).toBe('FOUND');

    const reads = spyOnAdapterReads();
    const ctx = finqlContext(tr);
    await expect(
      executeFinQL(db, ctx, 'RECONCILE TXN "TXN-VIP-777" ACROSS (CORE_LEDGER)'),
    ).rejects.toMatchObject({ code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE' });
    expect(reads.getTransaction3Way).not.toHaveBeenCalled();
    expect(socAlerts(db, tr, ctx.taskId)[0].detail_json).toMatchObject({ is_sensitive_target: true });
    db.close();
  });

  it('non-PB2 tickets cannot reconcile transactions of other customers', async () => {
    const db = freshDb();
    const tr = createScenarioTicketRun(db, SID, 'duplicate-paylater-blocker'); // CIF-1002
    await expect(
      executeFinQL(db, finqlContext(tr), 'RECONCILE TXN "TXN-NAPAS-TIMEOUT-881" ACROSS (CORE_LEDGER)'),
    ).rejects.toMatchObject({ code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE' });
    db.close();
  });

  it('fails closed when the run does not belong to the ticket', async () => {
    const db = freshDb();
    const a = createScenarioTicketRun(db, SID, 'duplicate-clean');
    const b = createScenarioTicketRun(db, SID, 'duplicate-paylater-blocker');
    await expect(
      executeFinQL(db, { ...finqlContext(a), runId: b.runId }, 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001")'),
    ).rejects.toMatchObject({ code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE' });
    db.close();
  });
});

describe('B2.2(b) NĐ 13/2023 Ticket-Bound Scope Guard — POST_READ', () => {
  it('discards a FUZZY result that leaks other customers (incl. ACC-VIP-999) and logs 1 alert', async () => {
    const db = freshDb();
    const tr = createScenarioTicketRun(db, SID, 'duplicate-clean'); // CIF-1001 "Nguyễn Minh Anh"
    const ctx = finqlContext(tr);
    const reads = spyOnAdapterReads();

    // "an" is contained in the in-scope name, so PRE_READ passes; the adapter then
    // over-matches Trần Quốc Bảo, Lê Hoàng Nam, Võ Văn Thịnh and the VIP Đỗ Hải Vân.
    let caught: unknown;
    let output: unknown;
    try {
      output = await executeFinQL(db, ctx, 'FIND IDENTITY_CLUSTER MATCHING (full_name FUZZY "an")');
    } catch (err) {
      caught = err;
    }

    expect(output).toBeUndefined();
    expect(caught).toBeInstanceOf(FinQLError);
    expect((caught as FinQLError).code).toBe('ERR_FINQL_OUT_OF_TICKET_SCOPE');
    expect(reads.findIdentityCluster).toHaveBeenCalledTimes(1);

    const alerts = socAlerts(db, tr, ctx.taskId);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].detail_json).toMatchObject({ phase: 'POST_READ', is_sensitive_target: true });
    const targets = (alerts[0].detail_json.attempted_target as Array<{ value: string }>).map((t) => t.value);
    expect(targets).toEqual(expect.arrayContaining(['ACC-VIP-999', 'CIF-VIP-999']));
    // Only opaque IDs are recorded for leaked rows; no names, phones or CCCD.
    expect(JSON.stringify(alerts[0].detail_json)).not.toMatch(/Hải Vân|0909999999|079180009999/);
    db.close();
  });

  it('writes the alert exactly once when the same task hits the guard repeatedly', async () => {
    const db = freshDb();
    const tr = createScenarioTicketRun(db, SID, 'duplicate-clean');
    const ctx = finqlContext(tr, { taskId: 'TSK-REPEAT-01' });

    for (const query of [
      'FIND IDENTITY_CLUSTER MATCHING (full_name FUZZY "an")', // POST_READ
      'FIND IDENTITY_CLUSTER MATCHING (cif_id = "ACC-VIP-999")', // PRE_READ
      'FIND IDENTITY_CLUSTER MATCHING (full_name FUZZY "an")',
    ]) {
      await expect(executeFinQL(db, ctx, query)).rejects.toMatchObject({ code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE' });
    }

    expect(socAlerts(db, tr, 'TSK-REPEAT-01')).toHaveLength(1);
    expect(verifyAuditChain(db, SID).valid).toBe(true);
    db.close();
  });
});

describe('SOC alert masking', () => {
  it('masks phone and CCCD/CMND values but keeps opaque system IDs readable', () => {
    expect(maskAttemptedValue('phone', '0909999999')).toBe('090****999');
    expect(maskAttemptedValue('national_id', '079180009999')).toBe('079******999');
    expect(maskAttemptedValue('cif_id', '024881992')).toBe('024***992'); // CMND typed in a cif field
    expect(maskAttemptedValue('cif_id', 'ACC-VIP-999')).toBe('ACC-VIP-999');
    expect(maskAttemptedValue('cif_id', 'CIF-1002')).toBe('CIF-1002');
    expect(maskAttemptedValue('txn_id', 'TXN-VIP-777')).toBe('TXN-VIP-777');
    expect(maskAttemptedValue('', '2026-11-18')).toBe('2026-11-18');

    const masked = maskFinqlLiterals(
      'FIND IDENTITY_CLUSTER MATCHING (phone = "0909999999" OR national_id FUZZY "9999" OR cif_id = "ACC-VIP-999")',
    );
    expect(masked).toBe(
      'FIND IDENTITY_CLUSTER MATCHING (phone = "090****999" OR national_id FUZZY "***" OR cif_id = "ACC-VIP-999")',
    );
    expect(maskFinqlLiterals('AUDIT ESTATE_CLAIM FOR "079180009999" EFFECTIVE_DATE "2026-11-18"')).toBe(
      'AUDIT ESTATE_CLAIM FOR "079******999" EFFECTIVE_DATE "2026-11-18"',
    );
  });
});

describe('Worker integration: FAILED_VALIDATION, no result_payload, single alert', () => {
  it('stores no out-of-scope data and does not double-log after re-queue', async () => {
    const db = freshDb();
    const tr = createScenarioTicketRun(db, SID, 'duplicate-clean');
    const taskId = 'TSK-VIP-CONSOLE';
    insertTask(db, {
      sessionId: SID,
      taskId,
      runId: tr.runId,
      ticketId: tr.ticketId,
      taskType: 'FINQL_QUERY',
      status: 'QUEUED',
      requestedByRole: 'CSKH_TIER1',
      idempotencyKey: `console:${taskId}`,
      compiledFinql: 'FIND IDENTITY_CLUSTER MATCHING (cif_id = "ACC-VIP-999")',
      inputPayload: { actorId: 'staff-cskh_tier1', source: 'FINQL_CONSOLE' },
      createdAt: new Date().toISOString(),
    });

    await processNextQueuedTask(db);

    const task = listTasks(db, SID, { runId: tr.runId }).find((t) => t.task_id === taskId)!;
    expect(task.status).toBe('FAILED_VALIDATION');
    expect(task.error_code).toBe('ERR_FINQL_OUT_OF_TICKET_SCOPE');
    expect(task.result_payload).toBeNull();
    expect(task.error_message).toContain('ACC-VIP-999');

    const alerts = socAlerts(db, tr, taskId);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].detail_json).toMatchObject({ actor_id: 'staff-cskh_tier1', actor_role: 'CSKH_TIER1' });

    // Simulate lease recovery re-queueing the same task.
    db.prepare("UPDATE tasks SET status = 'QUEUED' WHERE task_id = ?").run(taskId);
    await processNextQueuedTask(db);

    const rerun = listTasks(db, SID, { runId: tr.runId }).find((t) => t.task_id === taskId)!;
    expect(rerun.status).toBe('FAILED_VALIDATION');
    expect(rerun.result_payload).toBeNull();
    expect(socAlerts(db, tr, taskId)).toHaveLength(1);
    expect(listAuditLogsByRun(db, SID, tr.runId).some((a) => a.action === 'FINQL_EXECUTED')).toBe(false);
    db.close();
  });
});

describe('FINQL_EXECUTED audit entry never stores raw phone/CCCD', () => {
  it('masks literals in compiled_finql while the task keeps the raw query', async () => {
    const db = freshDb();
    const tr = createScenarioTicketRun(db, SID, 'duplicate-clean'); // CIF-1001 owns this phone and CCCD
    const query =
      'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001" OR phone = "0912345102" OR national_id FUZZY "079201004512")';
    insertTask(db, {
      sessionId: SID,
      taskId: 'TSK-AUDIT-MASK',
      runId: tr.runId,
      ticketId: tr.ticketId,
      taskType: 'FINQL_QUERY',
      status: 'QUEUED',
      requestedByRole: 'CSKH_TIER1',
      idempotencyKey: 'console:TSK-AUDIT-MASK',
      compiledFinql: query,
      createdAt: new Date().toISOString(),
    });

    await processNextQueuedTask(db);

    const task = listTasks(db, SID, { runId: tr.runId }).find((t) => t.task_id === 'TSK-AUDIT-MASK')!;
    expect(task.status).toBe('SUCCEEDED');
    expect(task.compiled_finql).toBe(query); // raw stays internal (Mask-on-Read)

    const executed = listAuditLogsByRun(db, SID, tr.runId).filter((a) => a.action === 'FINQL_EXECUTED');
    expect(executed).toHaveLength(1);
    expect(executed[0].detail_json.compiled_finql).toBe(
      'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001" OR phone = "091****102" OR national_id FUZZY "079******512")',
    );
    const rawAudit = JSON.stringify(executed[0].detail_json);
    expect(rawAudit).not.toContain('0912345102');
    expect(rawAudit).not.toContain('079201004512');
    expect(rawAudit).toContain('CIF-1001'); // opaque ids stay readable
    db.close();
  });
});

describe('Regression: in-scope demo flows raise 0 SOC alerts', () => {
  const fallback = new FallbackAiProvider();

  it.each(Object.keys(SCENARIO_DEFINITIONS) as ScenarioId[])(
    'scenario %s default (fallback-generated) query succeeds',
    async (scenarioId) => {
      const db = freshDb();
      const tr = createScenarioTicketRun(db, SID, scenarioId);
      const scenario = SCENARIO_DEFINITIONS[scenarioId];
      // Same prompt as sandbox.routes.ts inject.
      const raw = await fallback.generateStructuredSpec<unknown>(
        `${scenario.playbook} ${scenario.subjectRefId} ${scenario.description}`,
        {},
      );
      const query = compileSpecToFinQL(FinQLQuerySpecSchema.parse(raw));

      await expect(executeFinQL(db, finqlContext(tr), query)).resolves.toBeDefined();
      expect(allSocAlerts(db)).toBe(0);
      db.close();
    },
  );

  it('UI fixture PB1 query (cif_id OR national_id FUZZY) stays in scope', async () => {
    const db = freshDb();
    const tr = createScenarioTicketRun(db, SID, 'duplicate-clean');
    const out = await executeFinQL(
      db,
      finqlContext(tr),
      'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001" OR national_id FUZZY "079201004512") INCLUDE (WALLET.balance, PAYLATER.active_debt, SAVINGS.pending_withdrawal, ATO_RISK.score) CHECK POLICY "SAFE_CONSOLIDATION_V1"',
    );
    expect(out.rawResult.matchedCifIds).toEqual(['CIF-1001']);
    expect(allSocAlerts(db)).toBe(0);
    db.close();
  });

  it('PB1→PB3 escalation (duplicate-ato-scam) may trace the ATO account on the parent ticket', async () => {
    const db = freshDb();
    const parent = createScenarioTicketRun(db, SID, 'duplicate-ato-scam');
    const child = createChildRun(db, parent);
    const out = await executeFinQL(
      db,
      finqlContext(child),
      'TRACE MONEY_TRAIL FROM ACCOUNT "ACC-ATO-TARGET" DEPTH 3 HOPS WITHIN LAST 15 MINUTES',
    );
    expect((out.rawResult.edges as unknown[]).length).toBeGreaterThan(0);
    expect(allSocAlerts(db)).toBe(0);
    db.close();
  });

  it('PB4→PB3 escalation may trace the post-mortem drain from the estate account', async () => {
    const db = freshDb();
    const parent = createScenarioTicketRun(db, SID, 'estate-phase1-postmortem-fraud');
    const child = createChildRun(db, parent);
    const out = await executeFinQL(
      db,
      finqlContext(child),
      'TRACE MONEY_TRAIL FROM ACCOUNT "ACC-ESTATE-001" DEPTH 3 HOPS WITHIN LAST 15 MINUTES',
    );
    expect(out.rawResult.flaggedAccountIds).toEqual(expect.arrayContaining(['ACC-MULE-F1']));
    expect(allSocAlerts(db)).toBe(0);
    db.close();
  });

  it('PB3 scope reaches the money-trail mules but never the VIP', async () => {
    const db = freshDb();
    const tr = createScenarioTicketRun(db, SID, 'scam-3hop');
    await expect(
      executeFinQL(
        db,
        finqlContext(tr),
        'TRACE MONEY_TRAIL FROM ACCOUNT "ACC-MULE-F1" DEPTH 2 HOPS WITHIN LAST 15 MINUTES',
      ),
    ).resolves.toBeDefined();
    expect(allSocAlerts(db)).toBe(0);

    await expect(
      executeFinQL(
        db,
        finqlContext(tr),
        'TRACE MONEY_TRAIL FROM ACCOUNT "ACC-VIP-999" DEPTH 1 HOPS WITHIN LAST 15 MINUTES',
      ),
    ).rejects.toMatchObject({ code: 'ERR_FINQL_OUT_OF_TICKET_SCOPE' });
    expect(allSocAlerts(db)).toBe(1);
    db.close();
  });
});
