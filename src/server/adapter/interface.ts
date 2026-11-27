import type {
  IdentityClusterFilter,
  IdentityClusterResult,
  MerchantKybRecord,
  MerchantProvisionPayload,
  MoneyTrailGraph,
  Transaction3WayRecord,
} from '@shared/types';

export interface IFintechCoreAdapter {
  // === READ-ONLY METHODS (Available to FinQL Worker & Investigator Agent) ===
  findIdentityCluster(query: IdentityClusterFilter): Promise<IdentityClusterResult>;
  getTransaction3Way(txnId: string): Promise<Transaction3WayRecord | null>;
  traceMoneyTrail(accountId: string, depth: number, withinMinutes: number): Promise<MoneyTrailGraph>;
  getMerchantKybRecord(merchantId: string): Promise<MerchantKybRecord | null>;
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
  provisionMerchantAndDevices(
    payload: MerchantProvisionPayload,
    idempotencyKey: string,
  ): Promise<{ merchantId: string; qrPayload: string; soundboxSerial: string }>;
}
