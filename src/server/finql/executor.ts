import type Database from 'better-sqlite3';
import type { SensitivityLevel, Transaction3WayResult } from '@shared/types';
import type { IFintechCoreAdapter } from '@server/adapter/interface';
import { createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { parseFinQL, type FinQLAst } from './parser';
import {
  checkPostRead,
  checkPreRead,
  raiseScopeViolation,
  resolveTicketScope,
  type FinQLExecutionContext,
  type FinQLReadResult,
} from './scope-guard';
import { validateFinQLAst } from './validator';

export type { FinQLExecutionContext } from './scope-guard';

export interface FinQLExecutionOutput {
  ast: FinQLAst;
  sensitivityLevel: SensitivityLevel;
  rawResult: Record<string, unknown>;
}

async function readThroughAdapter(adapter: IFintechCoreAdapter, ast: FinQLAst): Promise<FinQLReadResult> {
  switch (ast.kind) {
    case 'IDENTITY_CLUSTER':
      return {
        kind: ast.kind,
        result: await adapter.findIdentityCluster({
          matchPredicates: ast.matchPredicates,
          combinator: ast.combinator,
        }),
      };

    case 'RECONCILE_TXN': {
      const record = await adapter.getTransaction3Way(ast.transactionId);
      const wrapped: Transaction3WayResult = record
        ? { reconciliationStatus: 'FOUND', record }
        : { reconciliationStatus: 'NOT_FOUND_IN_LEDGER', txn_id: ast.transactionId };
      return { kind: ast.kind, result: wrapped };
    }

    case 'TRACE_MONEY_TRAIL':
      return {
        kind: ast.kind,
        result: await adapter.traceMoneyTrail(ast.sourceAccountId, ast.depthHops, ast.withinMinutes),
      };

    case 'AUDIT_ESTATE_CLAIM':
      // Field projection by includeFields is not applied yet; the full audit is returned.
      return {
        kind: ast.kind,
        result: await adapter.auditEstateClaim(ast.nationalIdOrCif, ast.effectiveDate),
      };

    default: {
      const _exhaustive: never = ast;
      throw new Error(`Unsupported FinQL AST kind: ${JSON.stringify(_exhaustive)}`);
    }
  }
}

function sensitivityOf(read: FinQLReadResult): SensitivityLevel {
  switch (read.kind) {
    case 'IDENTITY_CLUSTER':
      return read.result.accounts.some((a) => a.ato_risk_score > 80) ? 'HIGH_RISK_ATO' : 'PII_SENSITIVE';
    case 'RECONCILE_TXN':
      return 'PUBLIC_OPS';
    case 'TRACE_MONEY_TRAIL':
      return 'HIGH_RISK_ATO';
    case 'AUDIT_ESTATE_CLAIM':
      return 'PII_SENSITIVE';
  }
}

/**
 * Parse → validate → NĐ 13/2023 pre-read scope check → adapter read → post-read scope check.
 * A scope violation logs one SOC_INSIDER_THREAT_ALERT and throws ERR_FINQL_OUT_OF_TICKET_SCOPE;
 * the raw read result is dropped, so it can never reach `tasks.result_payload`.
 */
export async function executeFinQL(
  db: Database.Database,
  ctx: FinQLExecutionContext,
  finqlQuery: string,
): Promise<FinQLExecutionOutput> {
  const ast = parseFinQL(finqlQuery);
  validateFinQLAst(ast);

  const adapter = createFintechAdapter(db, ctx.sessionId);
  const scope = await resolveTicketScope(db, adapter, ctx);

  const pre = checkPreRead(ast, scope);
  if (!pre.ok) {
    raiseScopeViolation(db, { ctx, scope, ast, compiledFinql: finqlQuery, violation: pre, phase: 'PRE_READ' });
  }

  const read = await readThroughAdapter(adapter, ast);

  const post = checkPostRead(read, scope);
  if (!post.ok) {
    raiseScopeViolation(db, { ctx, scope, ast, compiledFinql: finqlQuery, violation: post, phase: 'POST_READ' });
  }

  return {
    ast,
    sensitivityLevel: sensitivityOf(read),
    rawResult: read.result as unknown as Record<string, unknown>,
  };
}
