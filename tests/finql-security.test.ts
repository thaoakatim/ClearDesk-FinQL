import { describe, expect, it } from 'vitest';
import { compileSpecToFinQL } from '@shared/finql/compiler';
import { FinQLError } from '@server/finql/lexer';
import { parseFinQL } from '@server/finql/parser';
import { validateFinQLAst } from '@server/finql/validator';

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
        kind: 'VERIFY_MERCHANT_KYB',
        merchantId: 'MRC-GHOST-401',
        crossCheck: ['OWNER_CCCD', 'TAX_REGISTRY', 'DEVICE_CLUSTER'],
        minSimilarity: 0.85,
        maxSharedDeviceAccounts: 3,
      }),
    ];

    for (const q of queries) {
      const ast = parseFinQL(q);
      expect(() => validateFinQLAst(ast)).not.toThrow();
    }
  });
});
