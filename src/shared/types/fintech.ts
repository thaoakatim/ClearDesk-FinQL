export type WalletAccountStatus =
  | 'ACTIVE'
  | 'LOCKED_FOR_MIGRATION'
  | 'PENDING_PHONE_BINDING'
  | 'CLOSED_CONSOLIDATED'
  | 'FROZEN_OUTBOUND';

export type LedgerDirection = 'DEBIT' | 'CREDIT';

export type BankTokenStatus = 'ACTIVE' | 'REVOKED';

export interface MasterCif {
  session_id: string;
  cif_id: string;
  full_name: string;
  national_id_12: string;
  legacy_cmnd_9: string | null;
  biometric_template_hash: string;
  kyc_tier: 'BASIC' | 'VERIFIED_CHIP';
}

export interface WalletAccount {
  session_id: string;
  account_id: string;
  cif_id: string;
  merged_into_account_id: string | null;
  phone: string;
  status: WalletAccountStatus;
  device_fingerprint: string;
  is_recycled_sim: boolean;
}

export interface WalletBalance {
  session_id: string;
  account_id: string;
  available_vnd: number;
  hold_vnd: number;
}

export interface LedgerEntry {
  session_id: string;
  entry_id: string;
  account_id: string;
  direction: LedgerDirection;
  amount_vnd: number;
  ref_idempotency_key: string;
  created_at: string;
}

export interface PaylaterContract {
  session_id: string;
  contract_id: string;
  account_id: string;
  active_debt_vnd: number;
  cic_status: 'NORMAL' | 'OVERDUE' | 'CLOSED';
}

export interface SavingsBag {
  session_id: string;
  bag_id: string;
  account_id: string;
  balance_vnd: number;
  pending_withdrawal_vnd: number;
}

export interface BankToken {
  session_id: string;
  token_id: string;
  account_id: string;
  bank_code: string;
  bank_account_no: string;
  status: BankTokenStatus;
}

export interface Transaction3WayRecord {
  session_id: string;
  txn_id: string;
  partner_ref_id: string;
  account_id: string;
  merchant_id: string;
  amount_vnd: number;
  wallet_ledger_status: 'DEBITED' | 'REFUNDED' | 'NOT_CHARGED';
  bank_switch_status: 'SETTLED' | 'TIMEOUT_68' | 'FAILED';
  merchant_ack_status: 'CONFIRMED' | 'UNNOTIFIED';
  error_code: string | null;
  created_at: string;
}

export type Transaction3WayResult =
  | { reconciliationStatus: 'FOUND'; record: Transaction3WayRecord }
  | { reconciliationStatus: 'NOT_FOUND_IN_LEDGER'; txn_id: string };

export interface MoneyTrailEdge {
  session_id: string;
  edge_id: string;
  from_account_id: string;
  to_account_id: string;
  amount_vnd: number;
  timestamp: string;
  device_shared: boolean;
  target_risk_score: number;
}

export interface MoneyTrailGraph {
  rootAccountId: string;
  depthHops: number;
  withinMinutes: number;
  edges: MoneyTrailEdge[];
  flaggedAccountIds: string[];
}

export interface MerchantKybRecord {
  session_id: string;
  merchant_id: string;
  business_name: string;
  owner_name: string;
  owner_cccd: string;
  tax_code: string;
  address: string;
  storefront_image_ref: string;
  shared_device_accounts: number;
  kyb_status: 'PENDING' | 'APPROVED' | 'FLAGGED_GHOST';
  assigned_devices: 'NONE' | 'QR' | 'QR_AND_SOUNDBOX';
}

export interface IdentityClusterFilter {
  matchPredicates: Array<{
    field: 'national_id' | 'phone' | 'full_name' | 'cif_id';
    op: 'FUZZY' | '=';
    value: string;
  }>;
  combinator: 'OR' | 'AND';
}

export interface IdentityClusterAccount {
  account_id: string;
  cif_id: string;
  full_name: string;
  national_id: string;
  legacy_cmnd_9: string | null;
  phone: string;
  status: WalletAccountStatus;
  available_vnd: number;
  paylater_active_debt_vnd: number;
  savings_pending_withdrawal_vnd: number;
  pending_txn_count: number;
  bank_tokens: Array<{ token_id: string; bank_code: string; bank_account_no: string; status: BankTokenStatus }>;
  device_fingerprint: string;
  is_recycled_sim: boolean;
  ato_risk_score: number;
}

export interface IdentityClusterResult {
  matchedCifIds: string[];
  accounts: IdentityClusterAccount[];
}

export interface MerchantProvisionPayload {
  merchantId: string;
  businessName: string;
  ownerName: string;
  ownerCccd: string;
  taxCode: string;
  address: string;
  assignSoundbox: boolean;
}
