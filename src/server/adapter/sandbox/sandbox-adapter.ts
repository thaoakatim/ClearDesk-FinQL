import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  BankToken,
  IdentityClusterAccount,
  IdentityClusterFilter,
  IdentityClusterResult,
  MerchantKybRecord,
  MerchantProvisionPayload,
  MoneyTrailEdge,
  MoneyTrailGraph,
  Transaction3WayRecord,
  WalletAccountStatus,
} from '@shared/types';
import type { IFintechCoreAdapter } from '../interface';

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

  async findIdentityCluster(query: IdentityClusterFilter): Promise<IdentityClusterResult> {
    const cifs = this.db
      .prepare('SELECT * FROM master_cifs WHERE session_id = ?')
      .all(this.sessionId) as Array<{
      cif_id: string;
      full_name: string;
      national_id_12: string;
      legacy_cmnd_9: string | null;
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

    return {
      rootAccountId: accountId,
      depthHops: depth,
      withinMinutes,
      edges: collectedEdges,
      flaggedAccountIds,
    };
  }

  async getMerchantKybRecord(merchantId: string): Promise<MerchantKybRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM merchants_kyb WHERE session_id = ? AND merchant_id = ?')
      .get(this.sessionId, merchantId) as MerchantKybRecord | undefined;
    return row ?? null;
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

  async provisionMerchantAndDevices(
    payload: MerchantProvisionPayload,
    idempotencyKey: string,
  ): Promise<{ merchantId: string; qrPayload: string; soundboxSerial: string }> {
    return this.runIdempotent(idempotencyKey, 'PROVISION_MERCHANT', () => {
      const devices = payload.assignSoundbox ? 'QR_AND_SOUNDBOX' : 'QR';
      this.db
        .prepare(
          `UPDATE merchants_kyb SET kyb_status = 'APPROVED', assigned_devices = ?
           WHERE session_id = ? AND merchant_id = ?`,
        )
        .run(devices, this.sessionId, payload.merchantId);

      return {
        merchantId: payload.merchantId,
        qrPayload: `MOMOQR:${payload.merchantId}:${payload.taxCode}`,
        soundboxSerial: payload.assignSoundbox ? `SBX-${payload.merchantId}` : 'N/A',
      };
    });
  }
}

export function createFintechAdapter(db: Database.Database, sessionId: string): IFintechCoreAdapter {
  return new SandboxFintechAdapter(db, sessionId);
}
