import type {
  EstateObligationCategory,
  EstateObligationStatus,
  Transaction3WayRecord,
  WalletAccountStatus,
} from '@shared/types';

/**
 * Plain-Vietnamese words for the statuses and groups that appear inside sentences the server writes (policy
 * texts, decision briefs, assistant answers) and inside the facts handed to a model. A model that is given
 * `TIMEOUT_68` tends to repeat it; a model that is given "ngân hàng (NAPAS) chưa phản hồi" does not.
 *
 * Pure strings, no I/O and no imports from the engine, so both `policy-engine.ts` and `copilot-agent.ts` can use it.
 * tests/brief-plain-language.test.ts checks these words against the banned technical terms.
 */

/** Words for a value the tables below do not know (the Core may add a status before this file learns it). */
export const UNKNOWN_WORDS = 'chưa rõ';

export function wordsOf<K extends string>(table: Readonly<Record<K, string>>, key: string): string {
  return Object.hasOwn(table, key) ? table[key as K] : UNKNOWN_WORDS;
}

/* ------------------------------------------------------------------ reconciliation of one payment */

export const WALLET_LEDGER_WORDS: Readonly<Record<Transaction3WayRecord['wallet_ledger_status'], string>> = {
  DEBITED: 'tiền đã bị trừ khỏi ví khách',
  REFUNDED: 'tiền đã được hoàn về ví khách',
  NOT_CHARGED: 'ví khách chưa bị trừ tiền',
};

export const BANK_SWITCH_WORDS: Readonly<Record<Transaction3WayRecord['bank_switch_status'], string>> = {
  SETTLED: 'ngân hàng đã thanh toán xong',
  TIMEOUT_68: 'ngân hàng (NAPAS) chưa phản hồi',
  FAILED: 'ngân hàng (NAPAS) báo giao dịch không thành công',
};

export const MERCHANT_ACK_WORDS: Readonly<Record<Transaction3WayRecord['merchant_ack_status'], string>> = {
  CONFIRMED: 'cửa hàng đã nhận được tiền',
  UNNOTIFIED: 'cửa hàng chưa nhận được tiền',
};

/** "tiền đã bị trừ khỏi ví khách, ngân hàng (NAPAS) chưa phản hồi, cửa hàng chưa nhận được tiền". */
export function describeReconcileState(
  record: Pick<Transaction3WayRecord, 'wallet_ledger_status' | 'bank_switch_status' | 'merchant_ack_status'>,
): string {
  return [
    wordsOf(WALLET_LEDGER_WORDS, record.wallet_ledger_status),
    wordsOf(BANK_SWITCH_WORDS, record.bank_switch_status),
    wordsOf(MERCHANT_ACK_WORDS, record.merchant_ack_status),
  ].join(', ');
}

/* ------------------------------------------------------------------ wallets */

export const WALLET_STATUS_WORDS: Readonly<Record<WalletAccountStatus, string>> = {
  ACTIVE: 'đang hoạt động',
  LOCKED_FOR_MIGRATION: 'đang tạm khóa để chuyển số dư',
  PENDING_PHONE_BINDING: 'chờ gắn số điện thoại mới',
  CLOSED_CONSOLIDATED: 'đã đóng sau khi hợp nhất',
  FROZEN_OUTBOUND: 'đã khóa chiều tiền ra',
  FROZEN_ESTATE_HOLD: 'đang tạm khóa để bảo vệ di sản',
  CLOSED_ESTATE_SETTLED: 'đã đóng sau khi chi trả thừa kế',
};

/** The Tier 1 mask reduces a device to "NEW_DEVICE: true (ANOMALY)" or "NEW_DEVICE: false". */
export function describeMaskedDevice(maskedDevice: string): string {
  return /true|ANOMALY/.test(maskedDevice) ? 'thiết bị lạ' : 'thiết bị quen';
}

/* ------------------------------------------------------------------ inheritance */

export const OBLIGATION_GROUP_NAMES: Readonly<Record<EstateObligationCategory, string>> = {
  PARTNER_LOAN: 'Khoản vay đối tác',
  AUTO_DEBIT_BANK: 'Trích nợ tự động ngân hàng',
  RECURRING_SUBSCRIPTION: 'Thu hộ và đăng ký định kỳ',
  PENDING_DISPUTE_FEE: 'Phí và giao dịch đang tranh chấp',
};

export const OBLIGATION_STATUS_WORDS: Readonly<Record<EstateObligationStatus, string>> = {
  ACTIVE: 'đang hiệu lực',
  SUSPENDED_ESTATE: 'đang tạm dừng',
  HELD_FOR_DISPUTE: 'đang tạm giữ vì tranh chấp',
  DEDUCTED: 'đã khấu trừ',
  CANCELLED: 'đã hủy',
};

/** Direction of a ledger entry as a person reads it. */
export function describeMoneyDirection(direction: string): string {
  return direction === 'DEBIT' ? 'tiền ra' : direction === 'CREDIT' ? 'tiền vào' : UNKNOWN_WORDS;
}
