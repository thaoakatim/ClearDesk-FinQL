import type {
  EstateAuditResult,
  EstateSettlementPayload,
  IdentityClusterFilter,
  IdentityClusterResult,
  MoneyTrailGraph,
  Transaction3WayRecord,
} from '@shared/types';

export interface IFintechCoreAdapter {
  // === READ-ONLY METHODS (Available to FinQL Worker & Investigator Agent) ===
  findIdentityCluster(query: IdentityClusterFilter): Promise<IdentityClusterResult>;
  getTransaction3Way(txnId: string): Promise<Transaction3WayRecord | null>;
  traceMoneyTrail(accountId: string, depth: number, withinMinutes: number): Promise<MoneyTrailGraph>;
  // Balances, savings, 4-category estate_obligations, postDateTransactions[]
  auditEstateClaim(nationalIdOrCif: string, effectiveDate: string): Promise<EstateAuditResult>;
  checkPhoneAvailability(
    phone: string,
  ): Promise<{ available: boolean; conflictAccountId?: string; isRecycledSim?: boolean }>;

  // === GOVERNED WRITE METHODS (Available ONLY to Safe Saga Executor with Idempotency-Key) ===
  lockAccountForMigration(accountId: string, idempotencyKey: string): Promise<void>;
  unlockAccount(accountId: string, idempotencyKey: string): Promise<void>;
  executeInternalTransfer(
    fromId: string,
    toId: string,
    amountVnd: number,
    idempotencyKey: string,
  ): Promise<{ ledgerEntryId: string }>;
  reverseInternalTransfer(ledgerEntryId: string, idempotencyKey: string): Promise<void>;
  revokeBankTokens(accountId: string, idempotencyKey: string): Promise<{ revokedCount: number }>;
  stageAccountPendingPhone(accountId: string, idempotencyKey: string): Promise<void>;
  bindNewPhoneAndActivate(accountId: string, newPhone: string, idempotencyKey: string): Promise<void>;
  softCloseConsolidatedAccount(sourceId: string, targetId: string, idempotencyKey: string): Promise<void>;
  executeRefundOrSettlementRetry(
    txnId: string,
    action: 'REFUND' | 'RETRY_SETTLEMENT',
    idempotencyKey: string,
  ): Promise<{ receiptId: string }>;
  freezeAccountsEmergency(
    accountIds: string[],
    reason: string,
    idempotencyKey: string,
  ): Promise<{ frozenIds: string[] }>;
  // Phase 1 — reversible
  freezeEstateHoldAndSuspendAutoDebits(
    accountId: string,
    idempotencyKey: string,
  ): Promise<{ suspendedCount: number; heldObligationsCount: number }>;
  // Phase 1 compensate
  revertEstateHoldAndRestoreAutoDebits(accountId: string, idempotencyKey: string): Promise<void>;
  // Phase 2 — debt capped per Điều 615 BLDS 2015, account → CLOSED_ESTATE_SETTLED
  settleEstateAndSoftClose(
    payload: EstateSettlementPayload,
    idempotencyKey: string,
  ): Promise<{ netPayoutVnd: number; deductedDebtVnd: number; cancelledLinksCount: number }>;
}
