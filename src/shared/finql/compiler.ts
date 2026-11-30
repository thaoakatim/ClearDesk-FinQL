import { FinQLQuerySpecSchema, type FinQLQuerySpec } from './spec';

/** Thrown when a string literal is empty or whitespace-only after sanitization. */
export class FinQLCompileError extends Error {
  readonly code = 'ERR_FINQL_EMPTY_IDENTIFIER' as const;

  constructor(fieldName: string) {
    super(`ERR_FINQL_EMPTY_IDENTIFIER: "${fieldName}" is empty after removing '"', '\\r', '\\n' and ';'.`);
    this.name = 'FinQLCompileError';
  }
}

function quoteStringLiteral(raw: string, fieldName: string): string {
  const sanitized = raw.replace(/["\r\n;]/g, ' ').trim();
  if (sanitized.length === 0) {
    throw new FinQLCompileError(fieldName);
  }
  return `"${sanitized}"`;
}

export function compileSpecToFinQL(inputSpec: FinQLQuerySpec): string {
  const spec = FinQLQuerySpecSchema.parse(inputSpec);

  switch (spec.kind) {
    case 'IDENTITY_CLUSTER': {
      const matchExpr = spec.matchPredicates
        .map((p) => {
          const op = p.field === 'full_name' ? 'FUZZY' : p.field === 'phone' || p.field === 'cif_id' ? '=' : p.op;
          return `${p.field} ${op} ${quoteStringLiteral(p.value, `matchPredicates.${p.field}`)}`;
        })
        .join(` ${spec.combinator} `);

      const includeClause =
        spec.includeFields.length > 0 ? ` INCLUDE (${spec.includeFields.join(', ')})` : '';
      return `FIND IDENTITY_CLUSTER MATCHING (${matchExpr})${includeClause} CHECK POLICY ${quoteStringLiteral(spec.policyId, 'policyId')}`;
    }

    case 'RECONCILE_TXN': {
      const systems = spec.across.join(', ');
      const whereClause = spec.onlyMismatch ? ' WHERE only_mismatch = true' : '';
      return `RECONCILE TXN ${quoteStringLiteral(spec.transactionId, 'transactionId')} ACROSS (${systems})${whereClause}`;
    }

    case 'TRACE_MONEY_TRAIL': {
      const predicates: string[] = [];
      if (typeof spec.minAmountVnd === 'number') {
        predicates.push(`amount_vnd >= ${spec.minAmountVnd}`);
      }
      if (typeof spec.minTargetRiskScore === 'number') {
        predicates.push(`target_risk_score >= ${spec.minTargetRiskScore}`);
      }
      const whereClause = predicates.length > 0 ? ` WHERE ${predicates.join(' AND ')}` : '';
      return `TRACE MONEY_TRAIL FROM ACCOUNT ${quoteStringLiteral(spec.sourceAccountId, 'sourceAccountId')} DEPTH ${spec.depthHops} HOPS WITHIN LAST ${spec.withinMinutes} MINUTES${whereClause}`;
    }

    case 'AUDIT_ESTATE_CLAIM': {
      const includeClause =
        spec.includeFields.length > 0 ? ` INCLUDE (${spec.includeFields.join(', ')})` : '';
      return `AUDIT ESTATE_CLAIM FOR ${quoteStringLiteral(spec.nationalIdOrCif, 'nationalIdOrCif')} EFFECTIVE_DATE ${quoteStringLiteral(spec.effectiveDate, 'effectiveDate')}${includeClause}`;
    }

    default: {
      const _exhaustive: never = spec;
      throw new Error(`Unsupported FinQLQuerySpec kind: ${JSON.stringify(_exhaustive)}`);
    }
  }
}
