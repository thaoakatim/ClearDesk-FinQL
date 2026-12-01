import type { HtkhEstateAdvisory, RunDetailResponse, Ticket } from '../types';

const DEMO_SESSION_ID = 'mock-session-001';

/**
 * PB4 HTKH estate advisory fixture for TKT-PB4-004 (synthetic data, no real PII).
 * Assets: 18.500.000đ wallet + 30.000.000đ savings = 48.500.000đ.
 * Only PARTNER_LOAN (has debit authorization) is deducted from the estate:
 * 48.500.000đ - 12.000.000đ = 36.500.000đ projected net estate.
 * AUTO_DEBIT_BANK and RECURRING_SUBSCRIPTION links are suspended/cancelled, not deducted.
 * autoDebitCountPending = 1 AUTO_DEBIT_BANK + 2 RECURRING_SUBSCRIPTION = 3.
 */
export const MOCK_HTKH_ESTATE_ADVISORY: HtkhEstateAdvisory = {
  internalUrgentAlert: {
    postMortemDrainingDetected: true,
    autoDebitCountPending: 3,
    headline:
      'Phát hiện giao dịch rút tiền sau ngày mất và 3 lệnh trích nợ tự động đang chờ — đề nghị phong tỏa tài sản ví (Pha 1) ngay.',
  },
  assetAndObligationTable: {
    walletBalanceVnd: 18_500_000,
    savingsBalanceVnd: 30_000_000,
    obligationGroups: [
      { category: 'PARTNER_LOAN', totalVnd: 12_000_000, itemCount: 1 },
      { category: 'AUTO_DEBIT_BANK', totalVnd: 1_500_000, itemCount: 1 },
      { category: 'RECURRING_SUBSCRIPTION', totalVnd: 179_000, itemCount: 2 },
      { category: 'PENDING_DISPUTE_FEE', totalVnd: 0, itemCount: 0 },
    ],
    projectedNetEstateVnd: 36_500_000,
  },
  familyCondolenceDraft: {
    greeting: 'Kính gửi Quý gia đình,',
    body:
      'MoMo xin gửi lời chia buồn sâu sắc tới Quý gia đình. Chúng tôi đã tạm phong tỏa tài sản ví và tạm dừng các lệnh trích nợ tự động để bảo vệ di sản trong thời gian Quý gia đình hoàn tất thủ tục thừa kế.',
    nextSteps: [
      'Niêm yết thông báo thừa kế tại UBND cấp xã tối thiểu 15 ngày theo quy định.',
      'Công chứng Văn bản thỏa thuận phân chia di sản, ghi rõ tỷ lệ hưởng của từng người thừa kế (tổng 100%).',
      'Mang Văn bản công chứng và giấy tờ tùy thân của người thừa kế đến quầy để hoàn tất Pha 2.',
    ],
    aiMode: 'fallback',
  },
};

export const MOCK_TICKETS: Ticket[] = [
  {
    ticket_id: 'TKT-PB1-001',
    session_id: DEMO_SESSION_ID,
    channel: 'SYSTEM_EVENT',
    severity: 'P1_CONSOLIDATION',
    playbook_type: 'PLAYBOOK_1_CONSOLIDATION',
    status: 'WAITING_HUMAN',
    subject_ref_id: 'CIF-1001',
    title: 'Trùng định danh CMND 9 số ↔ CCCD 12 số & Đổi SĐT mất SIM',
    description:
      'Khách hàng Nguyễn Minh Anh tạo Ví B bằng CCCD 12 số (SĐT tạm), trùng định danh với Ví A (CMND 9 số, SĐT cũ đã thu hồi SIM).',
    decision_brief_json: {
      summary:
        'Phát hiện cụm 2 tài khoản thuộc cùng Master CIF-1001. Ví cũ không có dư nợ Ví Trả Sau hay lệnh rút Túi Thần Tài; điểm rủi ro ATO thấp (14/100). Đủ điều kiện Soft-Consolidation 2 Pha.',
      keyFindings: [
        'Khớp mờ CMND 9 số (024***881) và CCCD 12 số (079***512) qua FinQL FUZZY.',
        'Ví cũ có 2.450.000đ khả dụng, 0đ dư nợ Ví Trả Sau, 1 Bank Token sẽ hủy khi hợp nhất.',
        'Cần tạm dừng ở PENDING_PHONE_BINDING để khách tự xác thực SĐT chính chủ mới.',
      ],
      recommendedAction: 'Duyệt Saga 2 Pha (Soft-Consolidation + Customer Handoff)',
      customerDraftMessage:
        'Chào bạn, yêu cầu hợp nhất ví đã được kiểm tra hợp lệ. Vui lòng mở liên kết bảo mật để gắn SĐT chính chủ mới bằng OTP + Face/NFC.',
      citedTaskIds: ['TASK-MOCK-01'],
      aiMode: 'bedrock',
    },
    created_at: '2026-11-27T09:00:00.000Z',
  },
  {
    ticket_id: 'TKT-PB3-002',
    session_id: DEMO_SESSION_ID,
    channel: 'HOTLINE',
    severity: 'P0_SCAM_FREEZE',
    playbook_type: 'PLAYBOOK_3_SCAM_FREEZE',
    status: 'WAITING_HUMAN',
    subject_ref_id: 'ACC-VICTIM-301',
    title: 'Khẩn cấp: Báo mất 45.000.000đ qua đường dây 3-hop',
    description:
      'Nạn nhân gọi tổng đài báo vừa lộ OTP và chuyển nhầm 45.000.000đ trong 8 phút qua.',
    decision_brief_json: {
      summary:
        'Đồ thị dòng tiền FinQL 3 tầng phát hiện 45.000.000đ phân tán qua ví trung gian F1 và 2 ví F2 có risk_score > 85.',
      keyFindings: [
        'F1-MULE-01 nhận 45.000.000đ lúc 09:04, tách 25tr + 20tr sang F2 sau 90 giây.',
        '2 ví đích F2 dùng chung thiết bị rủi ro cao (target_risk_score = 92).',
      ],
      recommendedAction: 'Kích hoạt Saga EMERGENCY_FREEZE đồng loạt các ví đích',
      citedTaskIds: ['TASK-MOCK-02'],
      aiMode: 'bedrock',
    },
    created_at: '2026-11-27T09:05:00.000Z',
  },
  {
    ticket_id: 'TKT-PB2-003',
    session_id: DEMO_SESSION_ID,
    channel: 'MERCHANT_PORTAL',
    severity: 'P1_MONEY_STUCK',
    playbook_type: 'PLAYBOOK_2_RECONCILE',
    status: 'WAITING_HUMAN',
    subject_ref_id: 'TXN-FAKE-999999',
    title: 'Khiếu nại ảnh Bill chuyển khoản 500.000đ tại Quán Phở 24',
    description:
      'Chủ quán nghi ngờ khách đưa ảnh bill giả 500.000đ nhưng chưa thấy tiền về ví.',
    decision_brief_json: {
      summary:
        'Hybrid Forensics 2 lớp kết luận 100% FAKE BILL: Vision OCR đọc mã TXN-FAKE-999999 và FinQL RECONCILE xác nhận NOT_FOUND_IN_LEDGER.',
      keyFindings: [
        'Lớp 1 Vision OCR trích xuất TXN-FAKE-999999 / 500.000đ, phát hiện font số lệch nhẹ.',
        'Lớp 2 FinQL RECONCILE TXN trả trạng thái NOT_FOUND_IN_LEDGER trên Core Ledger & NAPAS Switch.',
      ],
      recommendedAction: 'Gửi cảnh báo Fake Bill kèm bằng chứng Sổ cái cho Chủ quán',
      citedTaskIds: ['TASK-MOCK-03', 'TASK-MOCK-04'],
      aiMode: 'bedrock',
    },
    created_at: '2026-11-27T09:10:00.000Z',
  },
  {
    ticket_id: 'TKT-PB4-004',
    session_id: DEMO_SESSION_ID,
    channel: 'COUNTER_ESTATE',
    severity: 'P2_ESTATE_SETTLEMENT',
    playbook_type: 'PLAYBOOK_4_ESTATE',
    status: 'WAITING_HUMAN',
    subject_ref_id: 'CIF-ESTATE-001',
    title: 'Thừa kế Tài sản Ví — Giấy chứng tử & 4 nhóm nghĩa vụ MoMo',
    description:
      'Thân nhân nộp Giấy chứng tử của chủ ví để yêu cầu phong tỏa tài sản ví (Pha 1) và kiểm kê 4 nhóm nghĩa vụ MoMo trước khi phân chia thừa kế (Pha 2).',
    decision_brief_json: null,
    created_at: '2026-11-27T09:15:00.000Z',
  },
];

export const MOCK_RUN_DETAILS: Record<string, RunDetailResponse> = {
  'TKT-PB1-001': {
    ticket: MOCK_TICKETS[0],
    run: {
      run_id: 'RUN-MOCK-PB1-001',
      session_id: DEMO_SESSION_ID,
      ticket_id: 'TKT-PB1-001',
      playbook_type: 'PLAYBOOK_1_CONSOLIDATION',
      trigger_source: 'EVENT_DUPLICATE_ID',
      initiated_role: 'CSKH_TIER1',
      status: 'WAITING_HUMAN',
      parent_run_id: null,
      created_at: '2026-11-27T09:00:01.000Z',
      updated_at: '2026-11-27T09:00:03.000Z',
    },
    tasks: [
      {
        task_id: 'TASK-MOCK-01',
        session_id: DEMO_SESSION_ID,
        run_id: 'RUN-MOCK-PB1-001',
        ticket_id: 'TKT-PB1-001',
        task_type: 'FINQL_QUERY',
        step_order: 1,
        depends_on_task_id: null,
        status: 'SUCCEEDED',
        requested_by_role: 'CSKH_TIER1',
        sensitivity_level: 'PII_SENSITIVE',
        idempotency_key: 'mock-pb1-finql-01',
        ai_spec_json: {
          kind: 'IDENTITY_CLUSTER',
          combinator: 'OR',
          policyId: 'SAFE_CONSOLIDATION_V1',
        },
        compiled_finql:
          'FIND IDENTITY_CLUSTER MATCHING (cif_id = "CIF-1001" OR national_id FUZZY "079201004512") INCLUDE (WALLET.balance, PAYLATER.active_debt, SAVINGS.pending_withdrawal, ATO_RISK.score) CHECK POLICY "SAFE_CONSOLIDATION_V1"',
        input_payload: null,
        result_payload: {
          matchedCifIds: ['CIF-1001'],
          accounts: [
            {
              account_id: 'ACC-OLD-A',
              cif_id: 'CIF-1001',
              full_name: 'Nguyễn Minh Anh',
              national_id: '024***881',
              phone: '091****102',
              status: 'ACTIVE',
              available_vnd: 2450000,
              paylater_active_debt_vnd: 0,
              savings_pending_withdrawal_vnd: 0,
              ato_risk_score: 14,
              is_recycled_sim: true,
            },
            {
              account_id: 'ACC-NEW-B',
              cif_id: 'CIF-1001',
              full_name: 'Nguyễn Minh Anh',
              national_id: '079******512',
              phone: '090****456',
              status: 'ACTIVE',
              available_vnd: 150000,
              paylater_active_debt_vnd: 0,
              savings_pending_withdrawal_vnd: 0,
              ato_risk_score: 14,
              is_recycled_sim: false,
            },
          ],
        },
        error_code: null,
        error_message: null,
        attempt_count: 1,
        max_retries: 3,
        lease_owner: 'worker-01',
        lease_expires_at: null,
        latency_ms: 18,
        created_at: '2026-11-27T09:00:01.000Z',
        started_at: '2026-11-27T09:00:01.100Z',
        completed_at: '2026-11-27T09:00:01.118Z',
      },
    ],
    sagaSteps: [
      {
        step_id: 'STEP-1',
        session_id: DEMO_SESSION_ID,
        run_id: 'RUN-MOCK-PB1-001',
        step_index: 1,
        action_name: 'LOCK_ACCOUNT_A',
        compensate_action: 'UNLOCK_ACCOUNT_A',
        status: 'PENDING',
        task_id: null,
        idempotency_key: 'step-1',
        result_json: null,
        error_code: null,
        started_at: null,
        completed_at: null,
      },
      {
        step_id: 'STEP-2',
        session_id: DEMO_SESSION_ID,
        run_id: 'RUN-MOCK-PB1-001',
        step_index: 2,
        action_name: 'INTERNAL_LEDGER_TRANSFER',
        compensate_action: 'REVERSE_INTERNAL_TRANSFER',
        status: 'PENDING',
        task_id: null,
        idempotency_key: 'step-2',
        result_json: null,
        error_code: null,
        started_at: null,
        completed_at: null,
      },
      {
        step_id: 'STEP-3',
        session_id: DEMO_SESSION_ID,
        run_id: 'RUN-MOCK-PB1-001',
        step_index: 3,
        action_name: 'REVOKE_BANK_TOKENS',
        compensate_action: 'FLAG_RELINK_NOTICE',
        status: 'PENDING',
        task_id: null,
        idempotency_key: 'step-3',
        result_json: null,
        error_code: null,
        started_at: null,
        completed_at: null,
      },
      {
        step_id: 'STEP-4',
        session_id: DEMO_SESSION_ID,
        run_id: 'RUN-MOCK-PB1-001',
        step_index: 4,
        action_name: 'STAGE_HANDOFF_PENDING_PHONE',
        compensate_action: 'REVERT_STAGE_AND_TOKEN',
        status: 'PENDING',
        task_id: null,
        idempotency_key: 'step-4',
        result_json: null,
        error_code: null,
        started_at: null,
        completed_at: null,
      },
    ],
    approvals: [],
    customerHandoff: null,
    auditLogs: [
      {
        audit_id: 'AUD-MOCK-01',
        session_id: DEMO_SESSION_ID,
        run_id: 'RUN-MOCK-PB1-001',
        task_id: 'TASK-MOCK-01',
        actor_type: 'WORKER_FINQL',
        actor_id: 'worker-01',
        action: 'FINQL_EXECUTED',
        detail_json: { compiled_finql: 'FIND IDENTITY_CLUSTER ...' },
        prev_hash: '0000000000000000',
        entry_hash: 'a8f1c9e4b20d1122',
        created_at: '2026-11-27T09:00:01.120Z',
      },
    ],
    policyEvaluation: {
      tier: 'HUMAN_APPROVAL_REQUIRED',
      allowedToExecute: true,
      blockers: [],
      deterministicRules: [
        'Chuyển 2.450.000đ qua bút toán INTERNAL_CONSOLIDATION_TRANSFER (không xóa ví cũ)',
        'Hủy 1 Bank Token cũ, yêu cầu liên kết lại trên ví đích',
      ],
      recommendedAction: 'Chờ CSKH duyệt để chạy Pha 1 và gửi link Customer Handoff',
      atoRiskScore: 14,
    },
    viewerRole: 'CSKH_TIER1',
    childRuns: [],
    outbox: [],
  },
};
