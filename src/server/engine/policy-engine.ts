import type {
  IdentityClusterResult,
  MerchantKybRecord,
  MoneyTrailGraph,
  PlaybookType,
  PolicyEvaluationResult,
  Transaction3WayResult,
} from '@shared/types';

export function evaluatePolicy(
  playbook: PlaybookType,
  rawResult: Record<string, unknown>,
): PolicyEvaluationResult {
  if (playbook === 'PLAYBOOK_1_CONSOLIDATION') {
    const cluster = rawResult as unknown as IdentityClusterResult;
    const accounts = cluster.accounts ?? [];
    const maxAto = accounts.reduce((acc, a) => Math.max(acc, a.ato_risk_score ?? 0), 0);

    if (maxAto > 80) {
      return {
        tier: 'AUTO_ESCALATE_ATO',
        allowedToExecute: false,
        blockers: [`Điểm rủi ro chiếm đoạt tài khoản ATO = ${maxAto}/100 (> ngưỡng 80).`],
        deterministicRules: ['Tự động khóa nút hợp nhất & tạo Run con chuyển cấp sang Playbook 3 (Emergency Freeze).'],
        recommendedAction: 'Chuyển cấp khẩn cấp sang Playbook 3 để phong tỏa dòng tiền ra',
        atoRiskScore: maxAto,
      };
    }

    const blockers: string[] = [];
    for (const acc of accounts) {
      if (acc.paylater_active_debt_vnd > 0) {
        blockers.push(
          `Ví ${acc.account_id} đang có dư nợ Ví Trả Sau ${acc.paylater_active_debt_vnd.toLocaleString('vi-VN')}đ (Hard Blocker).`,
        );
      }
      if (acc.savings_pending_withdrawal_vnd > 0) {
        blockers.push(
          `Ví ${acc.account_id} có lệnh rút Túi Thần Tài đang chờ (${acc.savings_pending_withdrawal_vnd.toLocaleString('vi-VN')}đ).`,
        );
      }
    }

    if (blockers.length > 0) {
      return {
        tier: 'HARD_BLOCKER',
        allowedToExecute: false,
        blockers,
        deterministicRules: ['Khóa cứng nút Duyệt hợp nhất cho tới khi khách hàng tất toán hoàn toàn dư nợ.'],
        recommendedAction: 'Hướng dẫn khách hàng tất toán Ví Trả Sau trước khi mở lại yêu cầu',
        atoRiskScore: maxAto,
      };
    }

    return {
      tier: 'HUMAN_APPROVAL_REQUIRED',
      allowedToExecute: true,
      blockers: [],
      deterministicRules: [
        'Soft-Consolidation: Chuyển số dư bằng bút toán nội bộ, đóng mềm ví cũ về Master CIF (không DELETE).',
        'Hủy toàn bộ Bank Token cũ để tránh rủi ro token mồ côi.',
        'Tạm dừng ở PENDING_PHONE_BINDING (TTL 30m) để Khách hàng tự gắn SĐT chính chủ mới.',
      ],
      recommendedAction: 'Duyệt chạy Saga 2 Pha (Chuyển số dư → Customer Handoff)',
      atoRiskScore: maxAto,
    };
  }

  if (playbook === 'PLAYBOOK_2_RECONCILE') {
    const recon = rawResult as unknown as Transaction3WayResult;
    if (recon.reconciliationStatus === 'NOT_FOUND_IN_LEDGER') {
      return {
        tier: 'HUMAN_APPROVAL_REQUIRED',
        allowedToExecute: true,
        blockers: [],
        deterministicRules: [
          `Mã ${recon.txn_id} trả trạng thái NOT_FOUND_IN_LEDGER — Bằng chứng Sổ cái xác nhận 100% Fake Bill.`,
        ],
        recommendedAction: 'Duyệt gửi cảnh báo Fake Bill kèm bằng chứng Sổ cái cho Chủ quán',
      };
    }

    return {
      tier: 'HUMAN_APPROVAL_REQUIRED',
      allowedToExecute: true,
      blockers: [],
      deterministicRules: [
        `Giao dịch ${recon.record.txn_id}: Wallet=${recon.record.wallet_ledger_status}, NAPAS=${recon.record.bank_switch_status}, Merchant=${recon.record.merchant_ack_status}.`,
        'Bắt buộc có Idempotency-Key chống hoàn tiền/gạch nợ 2 lần.',
      ],
      recommendedAction: 'Duyệt hoàn tiền / gạch nợ bù 1 chạm (Idempotent)',
    };
  }

  if (playbook === 'PLAYBOOK_3_SCAM_FREEZE') {
    const graph = rawResult as unknown as MoneyTrailGraph;
    return {
      tier: 'HUMAN_APPROVAL_REQUIRED',
      allowedToExecute: true,
      blockers: [],
      deterministicRules: [
        `Truy vết ${graph.edges?.length ?? 0} cạnh chuyển tiền; phát hiện ${graph.flaggedAccountIds?.length ?? 0} ví đích nguy cơ cao.`,
      ],
      recommendedAction: 'Kích hoạt Saga EMERGENCY_FREEZE khóa chiều tiền ra các ví đích',
    };
  }

  const kyb = rawResult as unknown as MerchantKybRecord | null;
  if (kyb && kyb.shared_device_accounts > 3) {
    return {
      tier: 'HARD_BLOCKER',
      allowedToExecute: false,
      blockers: [
        `Phát hiện cụm thiết bị bất thường: ${kyb.shared_device_accounts} tài khoản dùng chung thiết bị (cờ đỏ "Merchant ma").`,
      ],
      deterministicRules: ['Chặn cấp phát QR/Soundbox tự động khi shared_device_accounts > 3.'],
      recommendedAction: 'Từ chối mở Merchant tự động & chuyển Risk Ops kiểm tra thực địa',
    };
  }

  return {
    tier: 'HUMAN_APPROVAL_REQUIRED',
    allowedToExecute: true,
    blockers: [],
    deterministicRules: ['Đối chiếu OCR + TAX_REGISTRY hợp lệ; sẵn sàng cấp QR & Soundbox.'],
    recommendedAction: 'Duyệt tạo hồ sơ Merchant & liên kết thiết bị',
  };
}
