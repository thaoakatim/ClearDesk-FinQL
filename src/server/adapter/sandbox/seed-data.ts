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

  // 5. Merchants KYB
  const insertMrc = db.prepare(
    `INSERT INTO merchants_kyb (
       session_id, merchant_id, business_name, owner_name, owner_cccd, tax_code,
       address, storefront_image_ref, shared_device_accounts, kyb_status, assigned_devices
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insertMrc.run(
    sessionId,
    'MRC-PHO-24',
    'Quán Phở 24',
    'Nguyễn Thị Lan',
    '079188001122',
    '0312345678',
    '24 Lê Lợi, Q.1, TP.HCM',
    '/samples/kyb-storefront.png',
    1,
    'APPROVED',
    'QR_AND_SOUNDBOX',
  );
  insertMrc.run(
    sessionId,
    'MRC-GHOST-401',
    'Tạp hóa Bình Minh',
    'Võ Văn Tám',
    '079190009988',
    '0399887766',
    '99 Đường Ảo, Q.12, TP.HCM',
    '/samples/kyb-storefront.png',
    6,
    'FLAGGED_GHOST',
    'NONE',
  );
  insertMrc.run(
    sessionId,
    'MRC-CLEAN-402',
    'Cà phê Sáng Tạo',
    'Đặng Thu Trang',
    '079196003344',
    '0311223344',
    '12 Nguyễn Huệ, Q.1, TP.HCM',
    '/samples/kyb-storefront.png',
    1,
    'PENDING',
    'NONE',
  );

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
}
