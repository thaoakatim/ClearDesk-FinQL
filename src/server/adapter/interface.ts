import type {
  CustomerDirectoryItem,
  EstateAuditResult,
  EstateSettlementPayload,
  IdentityClusterFilter,
  IdentityClusterResult,
  MoneyTrailGraph,
  Transaction3WayRecord,
  WalletDirectoryItem,
} from '@shared/types';

/**
 * Every identifier owned by the customer behind a ticket's `subject_ref_id`.
 * Used by the NĐ 13/2023 ticket-scope guard; never returned to callers.
 * An unknown subject resolves to empty lists (only `subjectRefId` itself is in scope).
 */
export interface SubjectScope {
  subjectRefId: string;
  cifIds: string[];
  accountIds: string[];
  phones: string[];
  nationalIds: string[]; // CCCD 12 digits and legacy CMND 9 digits
  fullNames: string[];
  txnIds: string[];
}

/** What a Phase 2 settlement actually executed (amounts in VND). */
export interface EstateSettlementOutcome {
  totalEstateAssetsVnd: number;
  deductedDebtVnd: number;
  /** Open Group 4 disputes left in `wallet_balances.hold_vnd`. */
  holdVnd: number;
  netPayoutVnd: number;
  /** Auto-debit / subscription links cancelled plus bank tokens revoked. */
  cancelledLinksCount: number;
}

/** Identifiers of `is_sensitive_flagged = 1` accounts (VIP / UNDER_INVESTIGATION). */
export interface SensitiveIdentifiers {
  accountIds: string[];
  cifIds: string[];
  phones: string[];
  nationalIds: string[];
  txnIds: string[];
}

export interface IFintechCoreAdapter {
  // === READ-ONLY METHODS (Available to FinQL Worker & Investigator Agent) ===
  // Scope metadata for the NĐ 13/2023 Ticket-Bound Scope Guard
  resolveSubjectScope(subjectRefId: string): Promise<SubjectScope>;
  listSensitiveIdentifiers(): Promise<SensitiveIdentifiers>;
  findIdentityCluster(query: IdentityClusterFilter): Promise<IdentityClusterResult>;
  getTransaction3Way(txnId: string): Promise<Transaction3WayRecord | null>;
  traceMoneyTrail(accountId: string, depth: number, withinMinutes: number): Promise<MoneyTrailGraph>;
  // Balances, savings, 4-category estate_obligations, postDateTransactions[]
  auditEstateClaim(nationalIdOrCif: string, effectiveDate: string): Promise<EstateAuditResult>;
  getEstateSubject(subjectRefId: string): Promise<{ cifId: string; fullName: string; nationalId: string } | null>;
  listWalletDirectory(): Promise<WalletDirectoryItem[]>;
  listCustomerDirectory(): Promise<CustomerDirectoryItem[]>;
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
  ): Promise<EstateSettlementOutcome>;
}
