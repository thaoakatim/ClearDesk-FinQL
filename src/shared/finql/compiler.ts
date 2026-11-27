import { FinQLQuerySpecSchema, type FinQLQuerySpec } from './spec';

function quoteStringLiteral(raw: string): string {
  const sanitized = raw.replace(/["\r\n;]/g, ' ').trim();
  return `"${sanitized}"`;
}

export function compileSpecToFinQL(inputSpec: FinQLQuerySpec): string {
  const spec = FinQLQuerySpecSchema.parse(inputSpec);

  switch (spec.kind) {
    case 'IDENTITY_CLUSTER': {
      const matchExpr = spec.matchPredicates
        .map((p) => {
          const op = p.field === 'full_name' ? 'FUZZY' : p.field === 'phone' || p.field === 'cif_id' ? '=' : p.op;
          return `${p.field} ${op} ${quoteStringLiteral(p.value)}`;
        })
        .join(` ${spec.combinator} `);

      const includeClause =
        spec.includeFields.length > 0 ? ` INCLUDE (${spec.includeFields.join(', ')})` : '';
      return `FIND IDENTITY_CLUSTER MATCHING (${matchExpr})${includeClause} CHECK POLICY ${quoteStringLiteral(spec.policyId)}`;
    }

    case 'RECONCILE_TXN': {
      const systems = spec.across.join(', ');
      const whereClause = spec.onlyMismatch ? ' WHERE only_mismatch = true' : '';
      return `RECONCILE TXN ${quoteStringLiteral(spec.transactionId)} ACROSS (${systems})${whereClause}`;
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
      return `TRACE MONEY_TRAIL FROM ACCOUNT ${quoteStringLiteral(spec.sourceAccountId)} DEPTH ${spec.depthHops} HOPS WITHIN LAST ${spec.withinMinutes} MINUTES${whereClause}`;
    }

    case 'VERIFY_MERCHANT_KYB': {
      const sources = spec.crossCheck.join(', ');
      const predicates: string[] = [];
      if (typeof spec.minSimilarity === 'number') {
        predicates.push(`similarity < ${spec.minSimilarity}`);
      }
      if (typeof spec.maxSharedDeviceAccounts === 'number') {
        predicates.push(`shared_device_accounts > ${spec.maxSharedDeviceAccounts}`);
      }
      const flagClause = predicates.length > 0 ? ` FLAG IF ${predicates.join(' AND ')}` : '';
      return `VERIFY MERCHANT_KYB ${quoteStringLiteral(spec.merchantId)} CROSS_CHECK (${sources})${flagClause}`;
    }
  }
}
