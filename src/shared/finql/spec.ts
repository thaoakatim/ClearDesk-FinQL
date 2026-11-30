import { z } from 'zod';

export const IdentityIncludeFieldSchema = z.enum([
  'WALLET.balance',
  'PAYLATER.active_debt',
  'SAVINGS.pending_withdrawal',
  'PENDING_TXN.count',
  'ATO_RISK.score',
]);

export const IdentityClusterSpecSchema = z.object({
  kind: z.literal('IDENTITY_CLUSTER'),
  matchPredicates: z
    .array(
      z.object({
        field: z.enum(['national_id', 'phone', 'full_name', 'cif_id']),
        op: z.enum(['FUZZY', '=']),
        value: z.string().min(1).max(120),
      }),
    )
    .min(1)
    .max(6),
  combinator: z.enum(['OR', 'AND']),
  includeFields: z.array(IdentityIncludeFieldSchema).default([]),
  policyId: z.literal('SAFE_CONSOLIDATION_V1'),
});

export const ReconcileTxnSpecSchema = z.object({
  kind: z.literal('RECONCILE_TXN'),
  transactionId: z.string().min(1).max(80),
  across: z
    .array(z.enum(['CORE_LEDGER', 'NAPAS_SWITCH', 'MERCHANT_ACK']))
    .min(1)
    .max(3),
  onlyMismatch: z.boolean().optional(),
});

export const TraceMoneyTrailSpecSchema = z.object({
  kind: z.literal('TRACE_MONEY_TRAIL'),
  sourceAccountId: z.string().min(1).max(80),
  depthHops: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  withinMinutes: z.number().int().min(1).max(1440),
  minAmountVnd: z.number().int().nonnegative().optional(),
  minTargetRiskScore: z.number().int().min(0).max(100).optional(),
});

export const EstateIncludeFieldSchema = z.enum([
  'WALLET.balance',
  'SAVINGS.balance',
  'PARTNER_LOANS.debt',
  'AUTO_DEBITS.active',
  'RECURRING_BILLS.active',
  'PENDING_DISPUTES.hold',
  'POST_DATE_TXN.list',
]);

export const AuditEstateClaimSpecSchema = z.object({
  kind: z.literal('AUDIT_ESTATE_CLAIM'),
  nationalIdOrCif: z.string().min(1).max(80),
  /** death_date of the account holder, YYYY-MM-DD */
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  includeFields: z.array(EstateIncludeFieldSchema).default([]),
});

export const FinQLQuerySpecSchema = z.discriminatedUnion('kind', [
  IdentityClusterSpecSchema,
  ReconcileTxnSpecSchema,
  TraceMoneyTrailSpecSchema,
  AuditEstateClaimSpecSchema,
]);

export type FinQLQuerySpec = z.infer<typeof FinQLQuerySpecSchema>;
