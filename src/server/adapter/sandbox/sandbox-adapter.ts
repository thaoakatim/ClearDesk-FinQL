import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  BankToken,
  CustomerDirectoryItem,
  EstateAuditResult,
  EstateObligation,
  EstateObligationStatus,
  EstateSettlementPayload,
  IdentityClusterAccount,
  IdentityClusterFilter,
  IdentityClusterResult,
  MoneyTrailEdge,
  MoneyTrailGraph,
  PostDateTransaction,
  Transaction3WayRecord,
  WalletAccountStatus,
  WalletDirectoryItem,
} from '@shared/types';
import { maskHolderName, maskPhone } from '@server/finql/pii-masker';
import type {
  EstateSettlementOutcome,
  IFintechCoreAdapter,
  SensitiveIdentifiers,
  SubjectScope,
} from '../interface';

function normalizeVietnamese(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export class SandboxFintechAdapter implements IFintechCoreAdapter {
  constructor(
    private readonly db: Database.Database,
    private readonly sessionId: string,
  ) {}

  private runIdempotent<T>(idempotencyKey: string, operation: string, fn: () => T): T {
    const existing = this.db
      .prepare(
        `SELECT result_json FROM executed_idempotency_keys
         WHERE session_id = ? AND idempotency_key = ?`,
      )
      .get(this.sessionId, idempotencyKey) as { result_json: string } | undefined;

    if (existing) {
      return JSON.parse(existing.result_json) as T;
    }

    const tx = this.db.transaction((): T => {
      const value = fn();
      this.db
        .prepare(
          `INSERT INTO executed_idempotency_keys (session_id, idempotency_key, operation, result_json, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          this.sessionId,
          idempotencyKey,
          operation,
          JSON.stringify(value ?? { ok: true }),
          new Date().toISOString(),
        );
      return value;
    });

    return tx.immediate();
  }

  // ---------------------------------------------------------------------------
  // NĐ 13/2023 scope metadata (read-only, session-scoped)
  // ---------------------------------------------------------------------------

  private placeholders(count: number): string {
    return Array.from({ length: count }, () => '?').join(', ');
  }

  async resolveSubjectScope(subjectRefId: string): Promise<SubjectScope> {
    const key = subjectRefId.trim();
    const cifIds = new Set<string>();

    const fromCif = this.db
      .prepare(
        `SELECT cif_id FROM master_cifs
         WHERE session_id = ? AND (cif_id = ? OR national_id_12 = ? OR legacy_cmnd_9 = ?)`,
      )
      .all(this.sessionId, key, key, key) as Array<{ cif_id: string }>;
    const fromAccount = this.db
      .prepare('SELECT cif_id FROM wallet_accounts WHERE session_id = ? AND (account_id = ? OR phone = ?)')
      .all(this.sessionId, key, key) as Array<{ cif_id: string }>;
    const fromTxn = this.db
      .prepare(
        `SELECT a.cif_id FROM transactions_3way t
         JOIN wallet_accounts a ON a.session_id = t.session_id AND a.account_id = t.account_id
         WHERE t.session_id = ? AND t.txn_id = ?`,
      )
      .all(this.sessionId, key) as Array<{ cif_id: string }>;
    for (const row of [...fromCif, ...fromAccount, ...fromTxn]) cifIds.add(row.cif_id);

    const scope: SubjectScope = {
      subjectRefId: key,
      cifIds: [...cifIds],
      accountIds: [],
      phones: [],
      nationalIds: [],
      fullNames: [],
      txnIds: [],
    };
    if (cifIds.size === 0) return scope;

    const cifList = [...cifIds];
    const cifRows = this.db
      .prepare(
        `SELECT full_name, national_id_12, legacy_cmnd_9 FROM master_cifs
         WHERE session_id = ? AND cif_id IN (${this.placeholders(cifList.length)})`,
      )
      .all(this.sessionId, ...cifList) as Array<{
      full_name: string;
      national_id_12: string;
      legacy_cmnd_9: string | null;
    }>;
    for (const c of cifRows) {
      scope.fullNames.push(c.full_name);
      scope.nationalIds.push(c.national_id_12);
      if (c.legacy_cmnd_9) scope.nationalIds.push(c.legacy_cmnd_9);
    }

    const accRows = this.db
      .prepare(
        `SELECT account_id, phone FROM wallet_accounts
         WHERE session_id = ? AND cif_id IN (${this.placeholders(cifList.length)})`,
      )
      .all(this.sessionId, ...cifList) as Array<{ account_id: string; phone: string }>;
    for (const a of accRows) {
      scope.accountIds.push(a.account_id);
      scope.phones.push(a.phone);
    }

    if (scope.accountIds.length > 0) {
      const txnRows = this.db
        .prepare(
          `SELECT txn_id FROM transactions_3way
           WHERE session_id = ? AND account_id IN (${this.placeholders(scope.accountIds.length)})`,
        )
        .all(this.sessionId, ...scope.accountIds) as Array<{ txn_id: string }>;
      scope.txnIds = txnRows.map((t) => t.txn_id);
    }
    return scope;
  }

  async listSensitiveIdentifiers(): Promise<SensitiveIdentifiers> {
    const accRows = this.db
      .prepare(
        `SELECT a.account_id, a.cif_id, a.phone, c.national_id_12, c.legacy_cmnd_9
         FROM wallet_accounts a
         JOIN master_cifs c ON c.session_id = a.session_id AND c.cif_id = a.cif_id
         WHERE a.session_id = ? AND a.is_sensitive_flagged = 1`,
      )
      .all(this.sessionId) as Array<{
      account_id: string;
      cif_id: string;
      phone: string;
      national_id_12: string;
      legacy_cmnd_9: string | null;
    }>;

    const result: SensitiveIdentifiers = { accountIds: [], cifIds: [], phones: [], nationalIds: [], txnIds: [] };
    for (const r of accRows) {
      result.accountIds.push(r.account_id);
      if (!result.cifIds.includes(r.cif_id)) result.cifIds.push(r.cif_id);
      result.phones.push(r.phone);
      if (!result.nationalIds.includes(r.national_id_12)) result.nationalIds.push(r.national_id_12);
      if (r.legacy_cmnd_9 && !result.nationalIds.includes(r.legacy_cmnd_9)) result.nationalIds.push(r.legacy_cmnd_9);
    }
    if (result.accountIds.length > 0) {
      const txnRows = this.db
        .prepare(
          `SELECT txn_id FROM transactions_3way
           WHERE session_id = ? AND account_id IN (${this.placeholders(result.accountIds.length)})`,
        )
        .all(this.sessionId, ...result.accountIds) as Array<{ txn_id: string }>;
      result.txnIds = txnRows.map((t) => t.txn_id);
    }
    return result;
  }

  async findIdentityCluster(query: IdentityClusterFilter): Promise<IdentityClusterResult> {
    const cifs = this.db
      .prepare('SELECT * FROM master_cifs WHERE session_id = ?')
      .all(this.sessionId) as Array<{
      cif_id: string;
      full_name: string;
      national_id_12: string;
      legacy_cmnd_9: string | null;
      biometric_template_hash: string;
    }>;

    const allAccounts = this.db
      .prepare('SELECT * FROM wallet_accounts WHERE session_id = ?')
      .all(this.sessionId) as Array<{
      account_id: string;
      cif_id: string;
      phone: string;
      status: WalletAccountStatus;
      device_fingerprint: string;
      is_recycled_sim: number;
      ato_risk_score: number;
    }>;

    const cifById = new Map(cifs.map((c) => [c.cif_id, c]));

    const matchedCifs = new Set<string>();
    for (const acc of allAccounts) {
      const cif = cifById.get(acc.cif_id);
      if (!cif) continue;

      const checks = query.matchPredicates.map((pred) => {
        const val = pred.value.trim();
        switch (pred.field) {
          case 'cif_id':
            return cif.cif_id === val;
          case 'phone':
            return acc.phone === val;
          case 'national_id':
            if (pred.op === '=') {
              return cif.national_id_12 === val || cif.legacy_cmnd_9 === val;
            }
            return (
              cif.national_id_12.includes(val) ||
              (cif.legacy_cmnd_9?.includes(val) ?? false) ||
              val.includes(cif.national_id_12.slice(-4))
            );
          case 'full_name':
            return normalizeVietnamese(cif.full_name).includes(normalizeVietnamese(val));
        }
      });

      const matched = query.combinator === 'AND' ? checks.every(Boolean) : checks.some(Boolean);
      if (matched) {
        matchedCifs.add(cif.cif_id);
      }
    }

    const clusterAccounts: IdentityClusterAccount[] = [];
    for (const acc of allAccounts) {
      if (!matchedCifs.has(acc.cif_id)) continue;
      const cif = cifById.get(acc.cif_id)!;
      const bal = this.db
        .prepare('SELECT available_vnd FROM wallet_balances WHERE session_id = ? AND account_id = ?')
        .get(this.sessionId, acc.account_id) as { available_vnd: number } | undefined;
      const pl = this.db
        .prepare('SELECT active_debt_vnd FROM paylater_contracts WHERE session_id = ? AND account_id = ?')
        .get(this.sessionId, acc.account_id) as { active_debt_vnd: number } | undefined;
      const sav = this.db
        .prepare('SELECT pending_withdrawal_vnd FROM savings_bags WHERE session_id = ? AND account_id = ?')
        .get(this.sessionId, acc.account_id) as { pending_withdrawal_vnd: number } | undefined;
      const tokens = this.db
        .prepare(
          'SELECT token_id, bank_code, bank_account_no, status FROM bank_tokens WHERE session_id = ? AND account_id = ?',
        )
        .all(this.sessionId, acc.account_id) as Array<
        Pick<BankToken, 'token_id' | 'bank_code' | 'bank_account_no' | 'status'>
      >;

      clusterAccounts.push({
        account_id: acc.account_id,
        cif_id: acc.cif_id,
        full_name: cif.full_name,
        national_id: cif.national_id_12,
        legacy_cmnd_9: cif.legacy_cmnd_9,
        phone: acc.phone,
        status: acc.status,
        available_vnd: bal?.available_vnd ?? 0,
        paylater_active_debt_vnd: pl?.active_debt_vnd ?? 0,
        savings_pending_withdrawal_vnd: sav?.pending_withdrawal_vnd ?? 0,
        pending_txn_count: 0,
        bank_tokens: tokens,
        device_fingerprint: acc.device_fingerprint,
        is_recycled_sim: Boolean(acc.is_recycled_sim),
        ato_risk_score: acc.ato_risk_score,
        biometric_template_hash: cif.biometric_template_hash,
      });
    }

    return {
      matchedCifIds: Array.from(matchedCifs),
      accounts: clusterAccounts,
    };
  }

  async getTransaction3Way(txnId: string): Promise<Transaction3WayRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM transactions_3way WHERE session_id = ? AND txn_id = ?')
      .get(this.sessionId, txnId) as Transaction3WayRecord | undefined;

    return row ?? null;
  }

  async traceMoneyTrail(accountId: string, depth: number, withinMinutes: number): Promise<MoneyTrailGraph> {
    const visited = new Set<string>([accountId]);
    let frontier = [accountId];
    const collectedEdges: MoneyTrailEdge[] = [];

    for (let hop = 0; hop < depth && frontier.length > 0; hop++) {
      const nextFrontier: string[] = [];
      for (const src of frontier) {
        const edges = this.db
          .prepare('SELECT * FROM money_trail_edges WHERE session_id = ? AND from_account_id = ?')
          .all(this.sessionId, src) as Array<
          Omit<MoneyTrailEdge, 'device_shared'> & { device_shared: number }
        >;
        for (const e of edges) {
          collectedEdges.push({ ...e, device_shared: Boolean(e.device_shared) });
          if (!visited.has(e.to_account_id)) {
            visited.add(e.to_account_id);
            nextFrontier.push(e.to_account_id);
          }
        }
      }
      frontier = nextFrontier;
    }

    const flaggedAccountIds = Array.from(
      new Set(collectedEdges.filter((e) => e.target_risk_score >= 75).map((e) => e.to_account_id)),
    );

    const accountIds = Array.from(visited);
    const wallets =
      accountIds.length > 0
        ? (this.db
            .prepare(
              `SELECT w.account_id, c.full_name AS holder_name, w.phone
               FROM wallet_accounts w
               JOIN master_cifs c ON w.session_id = c.session_id AND w.cif_id = c.cif_id
               WHERE w.session_id = ?
                 AND w.is_sensitive_flagged = 0
                 AND w.account_id IN (${accountIds.map(() => '?').join(', ')})`,
            )
            .all(this.sessionId, ...accountIds) as Array<{ account_id: string; holder_name: string; phone: string }>)
        : [];

    return {
      rootAccountId: accountId,
      depthHops: depth,
      withinMinutes,
      edges: collectedEdges,
      flaggedAccountIds,
      wallets,
    };
  }

  async listWalletDirectory(): Promise<WalletDirectoryItem[]> {
    const rows = this.db
      .prepare(
        `SELECT w.account_id, c.full_name AS holder_name, w.phone, w.status,
                EXISTS (
                  SELECT 1 FROM money_trail_edges e
                  WHERE e.session_id = w.session_id AND e.from_account_id = w.account_id
                ) AS has_recent_outbound
         FROM wallet_accounts w
         JOIN master_cifs c ON w.session_id = c.session_id AND w.cif_id = c.cif_id
         WHERE w.session_id = ? AND w.is_sensitive_flagged = 0
         ORDER BY has_recent_outbound DESC, w.account_id ASC`,
      )
      .all(this.sessionId) as Array<{
      account_id: string;
      holder_name: string;
      phone: string;
      status: string;
      has_recent_outbound: number;
    }>;

    return rows.map((r) => ({
      account_id: r.account_id,
      holder_name: maskHolderName(r.holder_name),
      phone: maskPhone(r.phone),
      status: r.status,
      has_recent_outbound: Boolean(r.has_recent_outbound),
    }));
  }

  async listCustomerDirectory(): Promise<CustomerDirectoryItem[]> {
    const rows = this.db
      .prepare(
        `SELECT c.cif_id, c.full_name, c.national_id_12, c.kyc_tier,
                w.account_id, w.phone, w.status, w.device_fingerprint, w.is_recycled_sim, w.ato_risk_score,
                COALESCE(b.available_vnd, 0) AS available_vnd,
                COALESCE((SELECT SUM(p.active_debt_vnd) FROM paylater_contracts p
                          WHERE p.session_id = w.session_id AND p.account_id = w.account_id), 0) AS paylater_debt_vnd,
                COALESCE((SELECT SUM(s.pending_withdrawal_vnd) FROM savings_bags s
                          WHERE s.session_id = w.session_id AND s.account_id = w.account_id), 0) AS savings_pending_withdrawal_vnd
         FROM master_cifs c
         JOIN wallet_accounts w ON w.session_id = c.session_id AND w.cif_id = c.cif_id
         LEFT JOIN wallet_balances b ON b.session_id = w.session_id AND b.account_id = w.account_id
         WHERE c.session_id = ? AND w.is_sensitive_flagged = 0
         ORDER BY c.cif_id ASC, w.account_id ASC`,
      )
      .all(this.sessionId) as Array<{
      cif_id: string;
      full_name: string;
      national_id_12: string;
      kyc_tier: string;
      account_id: string;
      phone: string;
      status: string;
      device_fingerprint: string;
      is_recycled_sim: number;
      ato_risk_score: number;
      available_vnd: number;
      paylater_debt_vnd: number;
      savings_pending_withdrawal_vnd: number;
    }>;

    const byCif = new Map<string, CustomerDirectoryItem>();
    for (const r of rows) {
      let item = byCif.get(r.cif_id);
      if (!item) {
        item = {
          cif_id: r.cif_id,
          full_name: r.full_name,
          national_id_12: r.national_id_12,
          kyc_tier: r.kyc_tier,
          wallets: [],
        };
        byCif.set(r.cif_id, item);
      }
      item.wallets.push({
        account_id: r.account_id,
        phone: r.phone,
        status: r.status,
        device_fingerprint: r.device_fingerprint,
        is_recycled_sim: r.is_recycled_sim === 1,
        ato_risk_score: r.ato_risk_score,
        available_vnd: r.available_vnd,
        paylater_debt_vnd: r.paylater_debt_vnd,
        savings_pending_withdrawal_vnd: r.savings_pending_withdrawal_vnd,
      });
    }
    return Array.from(byCif.values());
  }

  async getEstateSubject(subjectRefId: string): Promise<{ cifId: string; fullName: string; nationalId: string } | null> {
    const cifId = this.resolveEstateCif(subjectRefId);
    const row = this.db
      .prepare(
        `SELECT c.cif_id, c.full_name, c.national_id_12
         FROM master_cifs c
         WHERE c.session_id = ? AND c.cif_id = ?
           AND NOT EXISTS (
             SELECT 1 FROM wallet_accounts w
             WHERE w.session_id = c.session_id AND w.cif_id = c.cif_id AND w.is_sensitive_flagged = 1
           )
         LIMIT 1`,
      )
      .get(this.sessionId, cifId) as { cif_id: string; full_name: string; national_id_12: string } | undefined;
    if (!row) return null;
    return {
      cifId: row.cif_id,
      fullName: row.full_name,
      nationalId: row.national_id_12,
    };
  }

  // ---------------------------------------------------------------------------
  // PB4 Estate helpers (session-scoped)
  // ---------------------------------------------------------------------------

  private resolveEstateCif(nationalIdOrCif: string): string {
    const key = nationalIdOrCif.trim();
    const row = this.db
      .prepare(
        `SELECT cif_id FROM master_cifs
         WHERE session_id = ? AND (cif_id = ? OR national_id_12 = ? OR legacy_cmnd_9 = ?)`,
      )
      .get(this.sessionId, key, key, key) as { cif_id: string } | undefined;
    if (!row) {
      throw new Error('ERR_ESTATE_SUBJECT_NOT_FOUND');
    }
    return row.cif_id;
  }

  private getEstateAccount(accountId: string): { account_id: string; status: WalletAccountStatus } {
    const row = this.db
      .prepare('SELECT account_id, status FROM wallet_accounts WHERE session_id = ? AND account_id = ?')
      .get(this.sessionId, accountId) as { account_id: string; status: WalletAccountStatus } | undefined;
    if (!row) {
      throw new Error('ERR_ACCOUNT_NOT_FOUND');
    }
    return row;
  }

  private latestEstateHold(accountId: string): EstateHoldRecord | null {
    const row = this.db
      .prepare(
        `SELECT result_json FROM executed_idempotency_keys
         WHERE session_id = ? AND operation = ?
         ORDER BY rowid DESC LIMIT 1`,
      )
      .get(this.sessionId, `${ESTATE_HOLD_OPERATION}:${accountId}`) as { result_json: string } | undefined;
    return row ? (JSON.parse(row.result_json) as EstateHoldRecord) : null;
  }

  private listEstateObligations(accountIds: string[]): EstateObligation[] {
    if (accountIds.length === 0) return [];
    const rows = this.db
      .prepare(
        `SELECT * FROM estate_obligations
         WHERE session_id = ? AND account_id IN (${accountIds.map(() => '?').join(', ')})
         ORDER BY obligation_id ASC`,
      )
      .all(this.sessionId, ...accountIds) as Array<
      Omit<EstateObligation, 'has_debit_authorization'> & { has_debit_authorization: number }
    >;
    return rows.map((r) => ({ ...r, has_debit_authorization: Boolean(r.has_debit_authorization) }));
  }

  /** Wallet (available + hold) and Savings bag balances for the given accounts. */
  private sumEstateAssets(accountIds: string[]): { walletBalanceVnd: number; savingsBalanceVnd: number } {
    if (accountIds.length === 0) return { walletBalanceVnd: 0, savingsBalanceVnd: 0 };
    const placeholders = accountIds.map(() => '?').join(', ');
    const wallet = this.db
      .prepare(
        `SELECT COALESCE(SUM(available_vnd + hold_vnd), 0) AS total FROM wallet_balances
         WHERE session_id = ? AND account_id IN (${placeholders})`,
      )
      .get(this.sessionId, ...accountIds) as { total: number };
    const savings = this.db
      .prepare(
        `SELECT COALESCE(SUM(balance_vnd), 0) AS total FROM savings_bags
         WHERE session_id = ? AND account_id IN (${placeholders})`,
      )
      .get(this.sessionId, ...accountIds) as { total: number };
    return { walletBalanceVnd: wallet.total, savingsBalanceVnd: savings.total };
  }

  async auditEstateClaim(nationalIdOrCif: string, effectiveDate: string): Promise<EstateAuditResult> {
    if (!ISO_DATE.test(effectiveDate)) {
      throw new Error('ERR_ESTATE_INVALID_EFFECTIVE_DATE');
    }
    const cifId = this.resolveEstateCif(nationalIdOrCif);
    const accountIds = (
      this.db
        .prepare('SELECT account_id FROM wallet_accounts WHERE session_id = ? AND cif_id = ? ORDER BY account_id')
        .all(this.sessionId, cifId) as Array<{ account_id: string }>
    ).map((r) => r.account_id);

    const { walletBalanceVnd, savingsBalanceVnd } = this.sumEstateAssets(accountIds);
    const obligations = this.listEstateObligations(accountIds);

    // Anything recorded after the end of the effective (death) date is post-mortem activity.
    const postDateTransactions: PostDateTransaction[] =
      accountIds.length === 0
        ? []
        : (this.db
            .prepare(
              `SELECT entry_id AS txn_id, account_id, amount_vnd, direction, created_at
               FROM ledger_entries
               WHERE session_id = ? AND account_id IN (${accountIds.map(() => '?').join(', ')})
                 AND substr(created_at, 1, 10) > ?
               ORDER BY created_at ASC, entry_id ASC`,
            )
            .all(this.sessionId, ...accountIds, effectiveDate) as PostDateTransaction[]);

    const breakdown = computeEstateSettlement(walletBalanceVnd + savingsBalanceVnd, obligations);

    return {
      nationalIdOrCif: nationalIdOrCif.trim(),
      effectiveDate,
      walletBalanceVnd,
      savingsBalanceVnd,
      obligations,
      postDateTransactions,
      projectedNetEstateVnd: breakdown.netPayoutVnd,
    };
  }

  async checkPhoneAvailability(
    phone: string,
  ): Promise<{ available: boolean; conflictAccountId?: string; isRecycledSim?: boolean }> {
    const row = this.db
      .prepare('SELECT account_id, is_recycled_sim FROM wallet_accounts WHERE session_id = ? AND phone = ?')
      .get(this.sessionId, phone) as { account_id: string; is_recycled_sim: number } | undefined;

    if (!row) {
      return { available: true };
    }
    return {
      available: false,
      conflictAccountId: row.account_id,
      isRecycledSim: Boolean(row.is_recycled_sim),
    };
  }

  async lockAccountForMigration(accountId: string, idempotencyKey: string): Promise<void> {
    this.runIdempotent(idempotencyKey, 'LOCK_ACCOUNT', () => {
      this.db
        .prepare("UPDATE wallet_accounts SET status = 'LOCKED_FOR_MIGRATION' WHERE session_id = ? AND account_id = ?")
        .run(this.sessionId, accountId);
    });
  }

  async unlockAccount(accountId: string, idempotencyKey: string): Promise<void> {
    this.runIdempotent(idempotencyKey, 'UNLOCK_ACCOUNT', () => {
      this.db
        .prepare("UPDATE wallet_accounts SET status = 'ACTIVE' WHERE session_id = ? AND account_id = ?")
        .run(this.sessionId, accountId);
    });
  }

  async executeInternalTransfer(
    fromId: string,
    toId: string,
    amountVnd: number,
    idempotencyKey: string,
  ): Promise<{ ledgerEntryId: string }> {
    return this.runIdempotent(idempotencyKey, 'INTERNAL_TRANSFER', () => {
      const fromBal = this.db
        .prepare('SELECT available_vnd FROM wallet_balances WHERE session_id = ? AND account_id = ?')
        .get(this.sessionId, fromId) as { available_vnd: number } | undefined;

      if (!fromBal || fromBal.available_vnd < amountVnd) {
        throw new Error('ERR_INSUFFICIENT_BALANCE');
      }

      this.db
        .prepare('UPDATE wallet_balances SET available_vnd = available_vnd - ? WHERE session_id = ? AND account_id = ?')
        .run(amountVnd, this.sessionId, fromId);
      this.db
        .prepare('UPDATE wallet_balances SET available_vnd = available_vnd + ? WHERE session_id = ? AND account_id = ?')
        .run(amountVnd, this.sessionId, toId);

      const entryId = `LED-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO ledger_entries (session_id, entry_id, account_id, direction, amount_vnd, ref_idempotency_key, created_at)
           VALUES (?, ?, ?, 'DEBIT', ?, ?, ?)`,
        )
        .run(this.sessionId, `${entryId}-D`, fromId, amountVnd, `${idempotencyKey}:DEBIT`, now);
      this.db
        .prepare(
          `INSERT INTO ledger_entries (session_id, entry_id, account_id, direction, amount_vnd, ref_idempotency_key, created_at)
           VALUES (?, ?, ?, 'CREDIT', ?, ?, ?)`,
        )
        .run(this.sessionId, `${entryId}-C`, toId, amountVnd, `${idempotencyKey}:CREDIT`, now);

      return { ledgerEntryId: entryId };
    });
  }

  async reverseInternalTransfer(ledgerEntryId: string, idempotencyKey: string): Promise<void> {
    this.runIdempotent(idempotencyKey, 'REVERSE_INTERNAL_TRANSFER', () => {
      const debitRow = this.db
        .prepare('SELECT account_id, amount_vnd FROM ledger_entries WHERE session_id = ? AND entry_id = ?')
        .get(this.sessionId, `${ledgerEntryId}-D`) as { account_id: string; amount_vnd: number } | undefined;
      const creditRow = this.db
        .prepare('SELECT account_id, amount_vnd FROM ledger_entries WHERE session_id = ? AND entry_id = ?')
        .get(this.sessionId, `${ledgerEntryId}-C`) as { account_id: string; amount_vnd: number } | undefined;

      if (!debitRow || !creditRow) {
        return;
      }

      this.db
        .prepare('UPDATE wallet_balances SET available_vnd = available_vnd - ? WHERE session_id = ? AND account_id = ?')
        .run(creditRow.amount_vnd, this.sessionId, creditRow.account_id);
      this.db
        .prepare('UPDATE wallet_balances SET available_vnd = available_vnd + ? WHERE session_id = ? AND account_id = ?')
        .run(debitRow.amount_vnd, this.sessionId, debitRow.account_id);

      const now = new Date().toISOString();
      const revId = `REV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      this.db
        .prepare(
          `INSERT INTO ledger_entries (session_id, entry_id, account_id, direction, amount_vnd, ref_idempotency_key, created_at)
           VALUES (?, ?, ?, 'CREDIT', ?, ?, ?)`,
        )
        .run(this.sessionId, `${revId}-C`, debitRow.account_id, debitRow.amount_vnd, `${idempotencyKey}:REV_C`, now);
    });
  }

  async revokeBankTokens(accountId: string, idempotencyKey: string): Promise<{ revokedCount: number }> {
    return this.runIdempotent(idempotencyKey, 'REVOKE_BANK_TOKENS', () => {
      const info = this.db
        .prepare("UPDATE bank_tokens SET status = 'REVOKED' WHERE session_id = ? AND account_id = ? AND status = 'ACTIVE'")
        .run(this.sessionId, accountId);
      return { revokedCount: info.changes };
    });
  }

  async stageAccountPendingPhone(accountId: string, idempotencyKey: string): Promise<void> {
    this.runIdempotent(idempotencyKey, 'STAGE_PENDING_PHONE', () => {
      this.db
        .prepare("UPDATE wallet_accounts SET status = 'PENDING_PHONE_BINDING' WHERE session_id = ? AND account_id = ?")
        .run(this.sessionId, accountId);
    });
  }

  async bindNewPhoneAndActivate(accountId: string, newPhone: string, idempotencyKey: string): Promise<void> {
    this.runIdempotent(idempotencyKey, 'BIND_NEW_PHONE', () => {
      this.db
        .prepare("UPDATE wallet_accounts SET phone = ?, status = 'ACTIVE' WHERE session_id = ? AND account_id = ?")
        .run(newPhone, this.sessionId, accountId);
    });
  }

  async softCloseConsolidatedAccount(sourceId: string, targetId: string, idempotencyKey: string): Promise<void> {
    this.runIdempotent(idempotencyKey, 'SOFT_CLOSE_CONSOLIDATED', () => {
      this.db
        .prepare(
          "UPDATE wallet_accounts SET status = 'CLOSED_CONSOLIDATED', merged_into_account_id = ? WHERE session_id = ? AND account_id = ?",
        )
        .run(targetId, this.sessionId, sourceId);
    });
  }

  async executeRefundOrSettlementRetry(
    txnId: string,
    action: 'REFUND' | 'RETRY_SETTLEMENT',
    idempotencyKey: string,
  ): Promise<{ receiptId: string }> {
    return this.runIdempotent(idempotencyKey, `RECONCILE_${action}`, () => {
      const nextWallet = action === 'REFUND' ? 'REFUNDED' : 'DEBITED';
      const nextSwitch = action === 'RETRY_SETTLEMENT' ? 'SETTLED' : 'FAILED';
      const nextMerchant = action === 'RETRY_SETTLEMENT' ? 'CONFIRMED' : 'UNNOTIFIED';

      this.db
        .prepare(
          `UPDATE transactions_3way
           SET wallet_ledger_status = ?, bank_switch_status = ?, merchant_ack_status = ?
           WHERE session_id = ? AND txn_id = ?`,
        )
        .run(nextWallet, nextSwitch, nextMerchant, this.sessionId, txnId);

      return { receiptId: `RCP-${crypto.randomUUID().slice(0, 8).toUpperCase()}` };
    });
  }

  async freezeAccountsEmergency(
    accountIds: string[],
    _reason: string,
    idempotencyKey: string,
  ): Promise<{ frozenIds: string[] }> {
    return this.runIdempotent(idempotencyKey, 'EMERGENCY_FREEZE', () => {
      const stmt = this.db.prepare(
        "UPDATE wallet_accounts SET status = 'FROZEN_OUTBOUND' WHERE session_id = ? AND account_id = ?",
      );
      for (const accId of accountIds) {
        stmt.run(this.sessionId, accId);
      }
      return { frozenIds: accountIds };
    });
  }

  /**
   * Phase 1 (reversible): FROZEN_ESTATE_HOLD on the wallet, SUSPENDED_ESTATE on
   * AUTO_DEBIT_BANK / RECURRING_SUBSCRIPTION (suspendedCount) and on PARTNER_LOAN
   * collection, HELD_FOR_DISPUTE on PENDING_DISPUTE_FEE (heldObligationsCount).
   * The prior statuses are kept in the idempotency record so the hold can be reverted.
   */
  async freezeEstateHoldAndSuspendAutoDebits(
    accountId: string,
    idempotencyKey: string,
  ): Promise<{ suspendedCount: number; heldObligationsCount: number }> {
    const record = this.runIdempotent<EstateHoldRecord>(
      idempotencyKey,
      `${ESTATE_HOLD_OPERATION}:${accountId}`,
      () => {
        const account = this.getEstateAccount(accountId);
        if (account.status === 'CLOSED_ESTATE_SETTLED' || account.status === 'CLOSED_CONSOLIDATED') {
          throw new Error('ERR_ESTATE_ACCOUNT_CLOSED');
        }
        if (account.status === 'FROZEN_ESTATE_HOLD') {
          // Already on hold under another key: re-record the active hold so a later
          // revert still restores the statuses from before the FIRST hold.
          const active = this.latestEstateHold(accountId);
          if (active) return active;
        }

        const changed: EstateHoldRecord['changedObligations'] = [];
        let suspendedCount = 0;
        let heldObligationsCount = 0;
        const setStatus = this.db.prepare(
          'UPDATE estate_obligations SET status = ? WHERE session_id = ? AND obligation_id = ?',
        );

        for (const ob of this.listEstateObligations([accountId])) {
          if (ob.status !== 'ACTIVE') continue;
          const next: EstateObligationStatus =
            ob.category === 'PENDING_DISPUTE_FEE' ? 'HELD_FOR_DISPUTE' : 'SUSPENDED_ESTATE';
          setStatus.run(next, this.sessionId, ob.obligation_id);
          changed.push({ obligationId: ob.obligation_id, from: ob.status, to: next });
          if (ob.category === 'AUTO_DEBIT_BANK' || ob.category === 'RECURRING_SUBSCRIPTION') {
            suspendedCount++;
          } else {
            heldObligationsCount++;
          }
        }

        this.db
          .prepare("UPDATE wallet_accounts SET status = 'FROZEN_ESTATE_HOLD' WHERE session_id = ? AND account_id = ?")
          .run(this.sessionId, accountId);

        return {
          accountId,
          previousAccountStatus: account.status,
          changedObligations: changed,
          suspendedCount,
          heldObligationsCount,
        };
      },
    );
    return { suspendedCount: record.suspendedCount, heldObligationsCount: record.heldObligationsCount };
  }

  /**
   * Phase 1 compensation: restores the account status and obligation statuses that the
   * latest hold changed. Rows a later step already moved on are left untouched. Fails
   * after Phase 2 because settlement is irreversible.
   */
  async revertEstateHoldAndRestoreAutoDebits(accountId: string, idempotencyKey: string): Promise<void> {
    this.runIdempotent(idempotencyKey, `REVERT_${ESTATE_HOLD_OPERATION}:${accountId}`, () => {
      const account = this.getEstateAccount(accountId);
      if (account.status === 'CLOSED_ESTATE_SETTLED') {
        throw new Error('ERR_ESTATE_ALREADY_SETTLED');
      }

      const hold = this.latestEstateHold(accountId);

      const restore = this.db.prepare(
        'UPDATE estate_obligations SET status = ? WHERE session_id = ? AND obligation_id = ? AND status = ?',
      );
      let restoredObligations = 0;
      for (const ch of hold?.changedObligations ?? []) {
        restoredObligations += restore.run(ch.from, this.sessionId, ch.obligationId, ch.to).changes;
      }

      if (account.status === 'FROZEN_ESTATE_HOLD') {
        this.db
          .prepare('UPDATE wallet_accounts SET status = ? WHERE session_id = ? AND account_id = ?')
          .run(hold?.previousAccountStatus ?? 'ACTIVE', this.sessionId, accountId);
      }
      return { accountId, restoredObligations };
    });
  }

  /**
   * Phase 2 (irreversible): liquidates Savings into the estate, deducts authorized
   * PARTNER_LOAN debt capped at min(authorized_partner_loans, total_estate_assets)
   * (Điều 615 BLDS 2015), keeps unresolved PENDING_DISPUTE_FEE amounts on hold,
   * cancels AUTO_DEBIT_BANK / RECURRING_SUBSCRIPTION links and revokes bank tokens,
   * pays out the net estate and soft-closes the wallet as CLOSED_ESTATE_SETTLED.
   * Notice-period and heir-share rules are enforced by the Policy Engine (B3).
   */
  async settleEstateAndSoftClose(
    payload: EstateSettlementPayload,
    idempotencyKey: string,
  ): Promise<EstateSettlementOutcome> {
    return this.runIdempotent<EstateSettlementOutcome>(idempotencyKey, `SETTLE_ESTATE:${payload.accountId}`, () => {
      const accountId = payload.accountId;
      const account = this.getEstateAccount(accountId);
      if (account.status === 'CLOSED_ESTATE_SETTLED') {
        throw new Error('ERR_ESTATE_ALREADY_SETTLED');
      }
      if (account.status === 'CLOSED_CONSOLIDATED') {
        throw new Error('ERR_ESTATE_ACCOUNT_CLOSED');
      }

      const { walletBalanceVnd, savingsBalanceVnd } = this.sumEstateAssets([accountId]);
      const obligations = this.listEstateObligations([accountId]);
      const plan = computeEstateSettlement(walletBalanceVnd + savingsBalanceVnd, obligations);
      const now = new Date().toISOString();

      // 1. Liquidate Savings bags into the estate pool.
      this.db
        .prepare('UPDATE savings_bags SET balance_vnd = 0, pending_withdrawal_vnd = 0 WHERE session_id = ? AND account_id = ?')
        .run(this.sessionId, accountId);

      // 2. Obligations: capped loan deduction, permanent cancellation, dispute hold.
      const setOb = this.db.prepare(
        'UPDATE estate_obligations SET status = ?, note = ? WHERE session_id = ? AND obligation_id = ?',
      );
      let cancelledLinksCount = 0;
      for (const ob of obligations) {
        const deducted = plan.deductionsByObligation.get(ob.obligation_id);
        if (deducted !== undefined) {
          setOb.run(
            'DEDUCTED',
            `Khấu trừ ${deducted}/${ob.amount_vnd} VND trong phạm vi di sản (Điều 615 BLDS 2015).`,
            this.sessionId,
            ob.obligation_id,
          );
        } else if (ob.category === 'PENDING_DISPUTE_FEE' && isOpenObligation(ob.status)) {
          setOb.run('HELD_FOR_DISPUTE', ob.note, this.sessionId, ob.obligation_id);
        } else if (isOpenObligation(ob.status)) {
          // Auto-debit / subscription links, and partner loans without debit authorization
          // (the partner settles with the heirs directly).
          setOb.run('CANCELLED', ob.note, this.sessionId, ob.obligation_id);
          cancelledLinksCount++;
        }
      }

      const revoked = this.db
        .prepare("UPDATE bank_tokens SET status = 'REVOKED' WHERE session_id = ? AND account_id = ? AND status = 'ACTIVE'")
        .run(this.sessionId, accountId);
      cancelledLinksCount += revoked.changes;

      // 3. Ledger: debt deduction + net payout; only the disputed part stays on hold.
      const insertLedger = this.db.prepare(
        `INSERT INTO ledger_entries (session_id, entry_id, account_id, direction, amount_vnd, ref_idempotency_key, created_at)
         VALUES (?, ?, ?, 'DEBIT', ?, ?, ?)`,
      );
      const entryBase = `EST-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      if (plan.deductedDebtVnd > 0) {
        insertLedger.run(this.sessionId, `${entryBase}-DEBT`, accountId, plan.deductedDebtVnd, `${idempotencyKey}:DEBT`, now);
      }
      if (plan.netPayoutVnd > 0) {
        insertLedger.run(this.sessionId, `${entryBase}-PAYOUT`, accountId, plan.netPayoutVnd, `${idempotencyKey}:PAYOUT`, now);
      }
      this.db
        .prepare('UPDATE wallet_balances SET available_vnd = 0, hold_vnd = ? WHERE session_id = ? AND account_id = ?')
        .run(plan.disputedHoldVnd, this.sessionId, accountId);

      // 4. Soft close.
      this.db
        .prepare("UPDATE wallet_accounts SET status = 'CLOSED_ESTATE_SETTLED' WHERE session_id = ? AND account_id = ?")
        .run(this.sessionId, accountId);

      return {
        totalEstateAssetsVnd: plan.totalEstateAssetsVnd,
        deductedDebtVnd: plan.deductedDebtVnd,
        holdVnd: plan.disputedHoldVnd,
        netPayoutVnd: plan.netPayoutVnd,
        cancelledLinksCount,
      };
    });
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ESTATE_HOLD_OPERATION = 'ESTATE_FREEZE_HOLD';

interface EstateHoldRecord {
  accountId: string;
  previousAccountStatus: WalletAccountStatus;
  changedObligations: Array<{ obligationId: string; from: EstateObligationStatus; to: EstateObligationStatus }>;
  suspendedCount: number;
  heldObligationsCount: number;
}

/** Obligations that are still live (not yet DEDUCTED or CANCELLED). */
function isOpenObligation(status: EstateObligationStatus): boolean {
  return status === 'ACTIVE' || status === 'SUSPENDED_ESTATE' || status === 'HELD_FOR_DISPUTE';
}

/** Điều 615 BLDS 2015: obligations are paid only within the estate, never beyond it. */
export function capEstateDebt(authorizedPartnerLoansVnd: number, totalEstateAssetsVnd: number): number {
  return Math.max(0, Math.min(authorizedPartnerLoansVnd, totalEstateAssetsVnd));
}

export interface EstateSettlementBreakdown {
  totalEstateAssetsVnd: number;
  authorizedPartnerLoansVnd: number;
  deductedDebtVnd: number;
  disputedHoldVnd: number;
  netPayoutVnd: number;
  /** obligation_id → amount deducted, for authorized PARTNER_LOAN rows only. */
  deductionsByObligation: Map<string, number>;
}

/**
 * Pure settlement maths shared by auditEstateClaim (projection) and settleEstateAndSoftClose:
 * - deducted = min(open PARTNER_LOAN with debit authorization, total estate), allocated by obligation_id order
 * - disputed hold = open PENDING_DISPUTE_FEE amounts, bounded by what is left
 * - net payout = total estate − deducted − disputed hold (never negative)
 * AUTO_DEBIT_BANK / RECURRING_SUBSCRIPTION are cancelled, not deducted.
 */
export function computeEstateSettlement(
  totalEstateAssetsVnd: number,
  obligations: ReadonlyArray<Pick<EstateObligation, 'obligation_id' | 'category' | 'amount_vnd' | 'has_debit_authorization' | 'status'>>,
): EstateSettlementBreakdown {
  const authorizedLoans = obligations
    .filter((o) => o.category === 'PARTNER_LOAN' && o.has_debit_authorization && isOpenObligation(o.status))
    .sort((a, b) => a.obligation_id.localeCompare(b.obligation_id));
  const authorizedPartnerLoansVnd = authorizedLoans.reduce((sum, o) => sum + o.amount_vnd, 0);
  const deductedDebtVnd = capEstateDebt(authorizedPartnerLoansVnd, totalEstateAssetsVnd);

  const deductionsByObligation = new Map<string, number>();
  let remainingCap = deductedDebtVnd;
  for (const loan of authorizedLoans) {
    const part = Math.min(loan.amount_vnd, remainingCap);
    deductionsByObligation.set(loan.obligation_id, part);
    remainingCap -= part;
  }

  const openDisputesVnd = obligations
    .filter((o) => o.category === 'PENDING_DISPUTE_FEE' && isOpenObligation(o.status))
    .reduce((sum, o) => sum + o.amount_vnd, 0);
  const disputedHoldVnd = Math.max(0, Math.min(openDisputesVnd, totalEstateAssetsVnd - deductedDebtVnd));

  return {
    totalEstateAssetsVnd,
    authorizedPartnerLoansVnd,
    deductedDebtVnd,
    disputedHoldVnd,
    netPayoutVnd: Math.max(0, totalEstateAssetsVnd - deductedDebtVnd - disputedHoldVnd),
    deductionsByObligation,
  };
}

export function createFintechAdapter(db: Database.Database, sessionId: string): IFintechCoreAdapter {
  return new SandboxFintechAdapter(db, sessionId);
}
