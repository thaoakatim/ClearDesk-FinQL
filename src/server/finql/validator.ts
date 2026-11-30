import { FinQLError } from './lexer';
import type { FinQLAst } from './parser';
import { EstateIncludeFieldSchema } from '@shared/finql/spec';

const ESTATE_INCLUDE_FIELDS: ReadonlySet<string> = new Set(EstateIncludeFieldSchema.options);

const ALLOWED_INCLUDE_FIELDS = new Set([
  'WALLET.balance',
  'PAYLATER.active_debt',
  'SAVINGS.pending_withdrawal',
  'PENDING_TXN.count',
  'ATO_RISK.score',
]);

export function validateFinQLAst(ast: FinQLAst): void {
  switch (ast.kind) {
    case 'IDENTITY_CLUSTER':
      if (ast.matchPredicates.length > 6) {
        throw new FinQLError('ERR_FINQL_AST_REJECTED', 'Too many MATCHING predicates (max 6).');
      }
      for (const field of ast.includeFields) {
        if (!ALLOWED_INCLUDE_FIELDS.has(field)) {
          throw new FinQLError('ERR_FINQL_AST_REJECTED', `Disallowed INCLUDE field "${field}".`);
        }
      }
      return;

    case 'RECONCILE_TXN':
      if (ast.where.length > 6) {
        throw new FinQLError('ERR_FINQL_AST_REJECTED', 'Too many WHERE predicates (max 6).');
      }
      return;

    case 'TRACE_MONEY_TRAIL':
      if (!Number.isInteger(ast.depthHops) || ast.depthHops < 1 || ast.depthHops > 4) {
        throw new FinQLError(
          'ERR_FINQL_AST_REJECTED',
          `TRACE DEPTH must be between 1 and 4 HOPS (got ${ast.depthHops}).`,
        );
      }
      if (ast.withinMinutes < 1 || ast.withinMinutes > 1440) {
        throw new FinQLError('ERR_FINQL_AST_REJECTED', 'TRACE time window must be within 1..1440 minutes.');
      }
      return;

    case 'AUDIT_ESTATE_CLAIM':
      // NĐ 13/2023 ticket-scope guard is owned by B2.
      for (const field of ast.includeFields) {
        if (!ESTATE_INCLUDE_FIELDS.has(field)) {
          throw new FinQLError('ERR_FINQL_AST_REJECTED', `Disallowed estate INCLUDE field "${field}".`);
        }
      }
      return;
  }
}
