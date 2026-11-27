import type Database from 'better-sqlite3';
import type { SensitivityLevel, Transaction3WayResult } from '@shared/types';
import { createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { parseFinQL, type FinQLAst } from './parser';
import { validateFinQLAst } from './validator';

export interface FinQLExecutionOutput {
  ast: FinQLAst;
  sensitivityLevel: SensitivityLevel;
  rawResult: Record<string, unknown>;
}

export async function executeFinQL(
  db: Database.Database,
  sessionId: string,
  finqlQuery: string,
): Promise<FinQLExecutionOutput> {
  const ast = parseFinQL(finqlQuery);
  validateFinQLAst(ast);

  const adapter = createFintechAdapter(db, sessionId);

  switch (ast.kind) {
    case 'IDENTITY_CLUSTER': {
      const result = await adapter.findIdentityCluster({
        matchPredicates: ast.matchPredicates,
        combinator: ast.combinator,
      });
      const highRisk = result.accounts.some((a) => a.ato_risk_score > 80);
      return {
        ast,
        sensitivityLevel: highRisk ? 'HIGH_RISK_ATO' : 'PII_SENSITIVE',
        rawResult: result as unknown as Record<string, unknown>,
      };
    }

    case 'RECONCILE_TXN': {
      const record = await adapter.getTransaction3Way(ast.transactionId);
      const wrapped: Transaction3WayResult = record
        ? { reconciliationStatus: 'FOUND', record }
        : { reconciliationStatus: 'NOT_FOUND_IN_LEDGER', txn_id: ast.transactionId };
      return {
        ast,
        sensitivityLevel: 'PUBLIC_OPS',
        rawResult: wrapped as unknown as Record<string, unknown>,
      };
    }

    case 'TRACE_MONEY_TRAIL': {
      const graph = await adapter.traceMoneyTrail(
        ast.sourceAccountId,
        ast.depthHops,
        ast.withinMinutes,
      );
      return {
        ast,
        sensitivityLevel: 'HIGH_RISK_ATO',
        rawResult: graph as unknown as Record<string, unknown>,
      };
    }

    case 'VERIFY_MERCHANT_KYB': {
      const record = await adapter.getMerchantKybRecord(ast.merchantId);
      return {
        ast,
        sensitivityLevel: 'PII_SENSITIVE',
        rawResult: record
          ? (record as unknown as Record<string, unknown>)
          : { status: 'MERCHANT_NOT_FOUND', merchant_id: ast.merchantId },
      };
    }
  }
}
