import type Database from 'better-sqlite3';

export function seedSandboxForSession(db: Database.Database, sessionId: string): void {
  const now = new Date().toISOString();

  // 1. Master CIFs (100% synthetic data)
  const insertCif = db.prepare(
    `INSERT INTO master_cifs (
       session_id, cif_id, full_name, national_id_12, legacy_cmnd_9, biometric_template_hash, kyc_tier
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  insertCif.run(sessionId, 'CIF-1001', 'Nguyễn Minh Anh', '079201004512', '024881992', 'bio_hash_1001', 'VERIFIED_CHIP');
  insertCif.run(sessionId, 'CIF-1002', 'Trần Quốc Bảo', '079195008321', '023441109', 'bio_hash_1002', 'VERIFIED_CHIP');
  insertCif.run(sessionId, 'CIF-1003', 'Lê Hoàng Nam', '079198002777', null, 'bio_hash_1003', 'VERIFIED_CHIP');
  insertCif.run(sessionId, 'CIF-3001', 'Phạm Thu Hà', '079199006543', null, 'bio_hash_3001', 'VERIFIED_CHIP');

  // 2. Wallet Accounts
  const insertAcc = db.prepare(
    `INSERT INTO wallet_accounts (
       session_id, account_id, cif_id, merged_into_account_id, phone, status,
       device_fingerprint, is_recycled_sim, ato_risk_score
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insertAcc.run(sessionId, 'ACC-OLD-A', 'CIF-1001', null, '0912345102', 'ACTIVE', 'dev_old_iphone_12', 1, 14);
  insertAcc.run(sessionId, 'ACC-NEW-B', 'CIF-1001', null, '0909123456', 'ACTIVE', 'dev_new_iphone_15', 0, 14);
  insertAcc.run(sessionId, 'ACC-PAYLATER-A', 'CIF-1002', null, '0938111222', 'ACTIVE', 'dev_android_a54', 0, 18);
  insertAcc.run(sessionId, 'ACC-PAYLATER-B', 'CIF-1002', null, '0938999000', 'ACTIVE', 'dev_android_a54', 0, 18);
  insertAcc.run(sessionId, 'ACC-ATO-TARGET', 'CIF-1003', null, '0988777666', 'ACTIVE', 'dev_trusted_hcm', 0, 94);
  insertAcc.run(sessionId, 'ACC-ATO-ROGUE', 'CIF-1003', null, '0399000111', 'ACTIVE', 'dev_rogue_emulator_hn', 0, 94);
  insertAcc.run(sessionId, 'ACC-RECYCLED-3RD', 'CIF-3001', null, '0901112233', 'ACTIVE', 'dev_third_party', 1, 20);

  // Scam 3-hop chain accounts
  insertAcc.run(sessionId, 'ACC-VICTIM-301', 'CIF-3001', null, '0908000301', 'ACTIVE', 'dev_victim_301', 0, 10);
  insertAcc.run(sessionId, 'ACC-MULE-F1', 'CIF-1003', null, '0908000901', 'ACTIVE', 'dev_mule_shared', 0, 88);
  insertAcc.run(sessionId, 'ACC-MULE-F2A', 'CIF-1003', null, '0908000902', 'ACTIVE', 'dev_mule_shared', 0, 95);
  insertAcc.run(sessionId, 'ACC-MULE-F2B', 'CIF-1003', null, '0908000903', 'ACTIVE', 'dev_mule_shared', 0, 92);

  // 3. Balances
  const insertBal = db.prepare(
    'INSERT INTO wallet_balances (session_id, account_id, available_vnd, hold_vnd) VALUES (?, ?, ?, ?)',
  );
  insertBal.run(sessionId, 'ACC-OLD-A', 2450000, 0);
  insertBal.run(sessionId, 'ACC-NEW-B', 150000, 0);
  insertBal.run(sessionId, 'ACC-PAYLATER-A', 500000, 0);
  insertBal.run(sessionId, 'ACC-PAYLATER-B', 100000, 0);
  insertBal.run(sessionId, 'ACC-ATO-TARGET', 18000000, 0);
  insertBal.run(sessionId, 'ACC-ATO-ROGUE', 0, 0);
  insertBal.run(sessionId, 'ACC-RECYCLED-3RD', 350000, 0);
  insertBal.run(sessionId, 'ACC-VICTIM-301', 1200000, 0);
  insertBal.run(sessionId, 'ACC-MULE-F1', 5000000, 0);
  insertBal.run(sessionId, 'ACC-MULE-F2A', 25000000, 0);
  insertBal.run(sessionId, 'ACC-MULE-F2B', 15000000, 0);

  // 4. PayLater & Savings & Bank Tokens
  db.prepare(
    'INSERT INTO paylater_contracts (session_id, contract_id, account_id, active_debt_vnd, cic_status) VALUES (?, ?, ?, ?, ?)',
  ).run(sessionId, 'PL-1002', 'ACC-PAYLATER-A', 1250000, 'NORMAL');

  db.prepare(
    'INSERT INTO savings_bags (session_id, bag_id, account_id, balance_vnd, pending_withdrawal_vnd) VALUES (?, ?, ?, ?, ?)',
  ).run(sessionId, 'SAV-1001', 'ACC-OLD-A', 0, 0);

  db.prepare(
    'INSERT INTO bank_tokens (session_id, token_id, account_id, bank_code, bank_account_no, status) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(sessionId, 'BTK-OLD-1', 'ACC-OLD-A', 'VCB', '1029388821', 'ACTIVE');

  // 5. Merchants (minimal PB2 lookup for transactions_3way FK)
  db.prepare(
    `INSERT INTO merchants (session_id, merchant_id, business_name) VALUES (?, ?, ?)`,
  ).run(sessionId, 'MRC-PHO-24', 'Quán Phở 24');

  // 6. 3-Way Transactions (NAPAS Timeout case; Fake TXN-FAKE-999999 intentionally absent!)
  db.prepare(
    `INSERT INTO transactions_3way (
       session_id, txn_id, partner_ref_id, account_id, merchant_id, amount_vnd,
       wallet_ledger_status, bank_switch_status, merchant_ack_status, error_code, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    sessionId,
    'TXN-NAPAS-TIMEOUT-881',
    'NPS-881002',
    'ACC-NEW-B',
    'MRC-PHO-24',
    320000,
    'DEBITED',
    'TIMEOUT_68',
    'UNNOTIFIED',
    'TIMEOUT_68',
    now,
  );

  // 7. Money Trail Edges (3-Hop Scam + ATO)
  const insertEdge = db.prepare(
    `INSERT INTO money_trail_edges (
       session_id, edge_id, from_account_id, to_account_id, amount_vnd, timestamp, device_shared, target_risk_score
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insertEdge.run(sessionId, 'EDG-1', 'ACC-VICTIM-301', 'ACC-MULE-F1', 45000000, now, 0, 88);
  insertEdge.run(sessionId, 'EDG-2', 'ACC-MULE-F1', 'ACC-MULE-F2A', 25000000, now, 1, 95);
  insertEdge.run(sessionId, 'EDG-3', 'ACC-MULE-F1', 'ACC-MULE-F2B', 20000000, now, 1, 92);
  insertEdge.run(sessionId, 'EDG-4', 'ACC-ATO-TARGET', 'ACC-ATO-ROGUE', 15000000, now, 1, 94);

  seedEstateCase(db, sessionId);
  seedSensitiveVipAccount(db, sessionId);
  seedExtendedCoverageCases(db, sessionId, now);
}

/** Death date on the synthetic death certificate for CIF-ESTATE-001. */
export const ESTATE_EFFECTIVE_DATE = '2026-11-18';

/**
 * PB4 Estate (scenarios `estate-phase1-postmortem-fraud` and `estate-phase2-notarized-settle`).
 * Deceased holder CIF-ESTATE-001 / ACC-ESTATE-001 (100% synthetic): Wallet + Savings bag,
 * one obligation row per MoMo category, and post-death activity after 18/11/2026,
 * including the 15.000.000đ drain on 20/11/2026 that raises POST_MORTEM_DRAINING_ALERT.
 */
function seedEstateCase(db: Database.Database, sessionId: string): void {
  db.prepare(
    `INSERT INTO master_cifs (
       session_id, cif_id, full_name, national_id_12, legacy_cmnd_9, biometric_template_hash, kyc_tier
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(sessionId, 'CIF-ESTATE-001', 'Võ Văn Thịnh', '079160009001', null, 'bio_hash_estate_001', 'VERIFIED_CHIP');

  db.prepare(
    `INSERT INTO wallet_accounts (
       session_id, account_id, cif_id, merged_into_account_id, phone, status,
       device_fingerprint, is_recycled_sim, ato_risk_score
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(sessionId, 'ACC-ESTATE-001', 'CIF-ESTATE-001', null, '0907000118', 'ACTIVE', 'dev_estate_owner_s21', 0, 12);

  // Wallet balance is AFTER the post-death drain; Savings bag (Túi Thần Tài) is untouched.
  db.prepare(
    'INSERT INTO wallet_balances (session_id, account_id, available_vnd, hold_vnd) VALUES (?, ?, ?, ?)',
  ).run(sessionId, 'ACC-ESTATE-001', 18500000, 0);
  db.prepare(
    'INSERT INTO savings_bags (session_id, bag_id, account_id, balance_vnd, pending_withdrawal_vnd) VALUES (?, ?, ?, ?, ?)',
  ).run(sessionId, 'SAV-ESTATE-001', 'ACC-ESTATE-001', 30000000, 0);
  db.prepare(
    'INSERT INTO bank_tokens (session_id, token_id, account_id, bank_code, bank_account_no, status) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(sessionId, 'BTK-ESTATE-1', 'ACC-ESTATE-001', 'TPB', '0611800118', 'ACTIVE');

  const insertObligation = db.prepare(
    `INSERT INTO estate_obligations (
       session_id, obligation_id, account_id, category, provider_name,
       amount_vnd, has_debit_authorization, status, note
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
  );
  insertObligation.run(
    sessionId, 'OBL-EST-001', 'ACC-ESTATE-001', 'PARTNER_LOAN', 'Vay Nhanh EVNFinance',
    12000000, 1, 'Hợp đồng tín dụng điện tử có ủy quyền trích nợ từ Ví/Túi Thần Tài',
  );
  insertObligation.run(
    sessionId, 'OBL-EST-002', 'ACC-ESTATE-001', 'AUTO_DEBIT_BANK', 'Thẻ tín dụng TPBank - thanh toán tự động',
    1500000, 1, 'Kỳ trích nợ tự động tiếp theo: 25/11/2026',
  );
  insertObligation.run(
    sessionId, 'OBL-EST-003', 'ACC-ESTATE-001', 'RECURRING_SUBSCRIPTION', 'Thu hộ tiền điện EVN HCMC',
    120000, 1, 'Thu hộ định kỳ hằng tháng',
  );
  insertObligation.run(
    sessionId, 'OBL-EST-004', 'ACC-ESTATE-001', 'RECURRING_SUBSCRIPTION', 'iCloud+ 200GB',
    59000, 1, 'Gia hạn định kỳ hằng tháng',
  );
  insertObligation.run(
    sessionId, 'OBL-EST-005', 'ACC-ESTATE-001', 'PENDING_DISPUTE_FEE', 'Giao dịch hoàn tiền đang tra soát',
    250000, 0, 'Chỉ tạm giữ đúng phần đang tranh chấp',
  );

  // Ledger: one pre-death payment (excluded from postDateTransactions) and two post-death debits.
  const insertLedger = db.prepare(
    `INSERT INTO ledger_entries (session_id, entry_id, account_id, direction, amount_vnd, ref_idempotency_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  insertLedger.run(sessionId, 'LED-EST-PRE-1110', 'ACC-ESTATE-001', 'DEBIT', 320000, 'seed:estate:pre:1110', '2026-11-10T03:15:00.000Z');
  insertLedger.run(sessionId, 'LED-EST-POST-1119', 'ACC-ESTATE-001', 'DEBIT', 59000, 'seed:estate:post:1119', '2026-11-19T01:00:00.000Z');
  insertLedger.run(sessionId, 'LED-EST-DRAIN-1120', 'ACC-ESTATE-001', 'DEBIT', 15000000, 'seed:estate:drain:1120', '2026-11-20T14:42:00.000Z');

  // The drain goes to a known mule so PB3 can trace it from the estate account.
  db.prepare(
    `INSERT INTO money_trail_edges (
       session_id, edge_id, from_account_id, to_account_id, amount_vnd, timestamp, device_shared, target_risk_score
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(sessionId, 'EDG-EST-DRAIN', 'ACC-ESTATE-001', 'ACC-MULE-F1', 15000000, '2026-11-20T14:42:00.000Z', 1, 88);
}

/** NĐ 13/2023 demo target: a VIP account that must never be returned outside ticket scope. */
function seedSensitiveVipAccount(db: Database.Database, sessionId: string): void {
  db.prepare(
    `INSERT INTO master_cifs (
       session_id, cif_id, full_name, national_id_12, legacy_cmnd_9, biometric_template_hash, kyc_tier
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(sessionId, 'CIF-VIP-999', 'Đỗ Hải Vân', '079180009999', null, 'bio_hash_vip_999', 'VERIFIED_CHIP');

  db.prepare(
    `INSERT INTO wallet_accounts (
       session_id, account_id, cif_id, merged_into_account_id, phone, status,
       device_fingerprint, is_recycled_sim, ato_risk_score, is_sensitive_flagged, sensitive_flag_reason
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(sessionId, 'ACC-VIP-999', 'CIF-VIP-999', null, '0909999999', 'ACTIVE', 'dev_vip_999', 0, 8, 1, 'VIP');

  db.prepare(
    'INSERT INTO wallet_balances (session_id, account_id, available_vnd, hold_vnd) VALUES (?, ?, ?, ?)',
  ).run(sessionId, 'ACC-VIP-999', 2500000000, 0);
}

/**
 * Backfills the extended coverage rows onto an existing session created before they were added.
 * Safe to call repeatedly (no-op once CIF-1004 is present for this session).
 */
export function ensureExtendedCoverageSeeded(db: Database.Database, sessionId: string): void {
  const exists = db
    .prepare('SELECT 1 FROM master_cifs WHERE session_id = ? AND cif_id = ?')
    .get(sessionId, 'CIF-1004');
  if (!exists) {
    seedExtendedCoverageCases(db, sessionId, new Date().toISOString());
  }
}

/** Extended synthetic data covering remaining PB1 (<75% match, savings pending), PB2, PB3, and PB4 cases. */
function seedExtendedCoverageCases(db: Database.Database, sessionId: string, now: string): void {
  const insertCif = db.prepare(
    `INSERT INTO master_cifs (
       session_id, cif_id, full_name, national_id_12, legacy_cmnd_9, biometric_template_hash, kyc_tier
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertAcc = db.prepare(
    `INSERT INTO wallet_accounts (
       session_id, account_id, cif_id, merged_into_account_id, phone, status,
       device_fingerprint, is_recycled_sim, ato_risk_score
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertBal = db.prepare(
    'INSERT INTO wallet_balances (session_id, account_id, available_vnd, hold_vnd) VALUES (?, ?, ?, ?)',
  );

  // PB1: Savings pending withdrawal blocker (CIF-1004)
  insertCif.run(sessionId, 'CIF-1004', 'Nguyễn Thị Lan', '079197004455', null, 'bio_hash_1004', 'VERIFIED_CHIP');
  insertAcc.run(sessionId, 'ACC-SAVINGS-A', 'CIF-1004', null, '0904441111', 'ACTIVE', 'dev_samsung_s23', 0, 12);
  insertAcc.run(sessionId, 'ACC-SAVINGS-B', 'CIF-1004', null, '0904442222', 'ACTIVE', 'dev_samsung_s23', 0, 12);
  insertBal.run(sessionId, 'ACC-SAVINGS-A', 1500000, 0);
  insertBal.run(sessionId, 'ACC-SAVINGS-B', 300000, 0);
  db.prepare(
    'INSERT INTO savings_bags (session_id, bag_id, account_id, balance_vnd, pending_withdrawal_vnd) VALUES (?, ?, ?, ?, ?)',
  ).run(sessionId, 'SAV-1004', 'ACC-SAVINGS-A', 15000000, 2000000);

  // PB1: Low identity match < 75% (25% = same name 15% + same device 10%, different CIF/CCCD/phone)
  insertCif.run(sessionId, 'CIF-1006', 'Nguyễn Văn Hùng', '079194001122', null, 'bio_hash_1006', 'VERIFIED_CHIP');
  insertCif.run(sessionId, 'CIF-1007', 'Nguyễn Văn Hùng', '079193009988', null, 'bio_hash_1007', 'VERIFIED_CHIP');
  insertAcc.run(sessionId, 'ACC-LOWMATCH-A', 'CIF-1006', null, '0905551111', 'ACTIVE', 'dev_shared_kiosk_01', 0, 22);
  insertAcc.run(sessionId, 'ACC-LOWMATCH-B', 'CIF-1007', null, '0905552222', 'ACTIVE', 'dev_shared_kiosk_01', 0, 22);
  insertBal.run(sessionId, 'ACC-LOWMATCH-A', 1200000, 0);
  insertBal.run(sessionId, 'ACC-LOWMATCH-B', 400000, 0);

  // PB2: Clean 3-way matched transaction & Amount mismatch transaction
  const insertTxn = db.prepare(
    `INSERT INTO transactions_3way (
       session_id, txn_id, partner_ref_id, account_id, merchant_id, amount_vnd,
       wallet_ledger_status, bank_switch_status, merchant_ack_status, error_code, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insertTxn.run(
    sessionId, 'TXN-MATCHED-101', 'NPS-101001', 'ACC-SAVINGS-B', 'MRC-PHO-24', 250000,
    'DEBITED', 'SETTLED', 'ACK_OK', null, now,
  );
  insertTxn.run(
    sessionId, 'TXN-MISMATCH-202', 'NPS-202002', 'ACC-SAVINGS-B', 'MRC-PHO-24', 450000,
    'DEBITED', 'SETTLED', 'AMOUNT_MISMATCH', 'AMOUNT_MISMATCH', now,
  );

  // PB3: Normal 1-hop transfer (no mule network)
  db.prepare(
    `INSERT INTO money_trail_edges (
       session_id, edge_id, from_account_id, to_account_id, amount_vnd, timestamp, device_shared, target_risk_score
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(sessionId, 'EDG-NORMAL-303', 'ACC-SAVINGS-B', 'ACC-NEW-B', 300000, now, 0, 12);

  // PB4: Clean estate case (no post-mortem draining, no debts)
  insertCif.run(sessionId, 'CIF-ESTATE-002', 'Phạm Văn An', '079170002222', null, 'bio_hash_estate_002', 'VERIFIED_CHIP');
  insertAcc.run(sessionId, 'ACC-ESTATE-002', 'CIF-ESTATE-002', null, '0907000222', 'ACTIVE', 'dev_estate_clean_02', 0, 5);
  insertBal.run(sessionId, 'ACC-ESTATE-002', 25000000, 0);
  db.prepare(
    'INSERT INTO savings_bags (session_id, bag_id, account_id, balance_vnd, pending_withdrawal_vnd) VALUES (?, ?, ?, ?, ?)',
  ).run(sessionId, 'SAV-ESTATE-002', 'ACC-ESTATE-002', 10000000, 0);
}
