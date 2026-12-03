import type { ActorRole, StaffRole } from './types/rbac';

/**
 * Role-gated actions (vision-scope §3.1: RBAC 2 staff tiers + 1 customer).
 * Server routes and the UI read this one table, so a button the UI enables is never
 * rejected by the server for a role reason, and vice versa.
 */
export type PermissionAction =
  | 'RUN_FINQL_CONSOLE'
  | 'APPROVE_PB1_PHASE1'
  | 'APPROVE_PB2'
  | 'APPROVE_PB4_PHASE1'
  | 'SUBMIT_TO_HQ_LEGAL'
  | 'APPROVE_PB3_EMERGENCY_FREEZE'
  | 'SIGN_PB4_PHASE2_PAYOUT'
  | 'VIEW_UNMASKED_PII'
  | 'ESCALATE_TO_PB3'
  | 'ESCALATE_TO_RISK_REVIEW'
  | 'UPLOAD_CONFIRM_OCR'
  | 'OPEN_ESTATE_PHASE2'
  | 'INJECT_SCENARIO'
  | 'CREATE_TICKET'
  | 'CONFIRM_TRACE_TARGET'
  | 'USE_COPILOT'
  | 'RERUN_EVIDENCE_QUERY'
  | 'RESET_SANDBOX';

export interface PermissionRule {
  roles: readonly StaffRole[];
  /**
   * Plain Vietnamese name of the action, for UI panels ("Quyền cần có: ...") and 403 messages. Staff read it, so it uses
   * the words of plan 05 section 2: "HTKH tuyến dưới", "Risk Ops Hội sở", "Audit log", no codes.
   */
  label: string;
  /** Why a role outside `roles` is refused, in the same plain words. */
  deniedReason: string;
}

const BOTH_TIERS: readonly StaffRole[] = ['CSKH_TIER1', 'RISK_OPS_TIER2'];

export const PERMISSION_MATRIX: Readonly<Record<PermissionAction, PermissionRule>> = {
  RUN_FINQL_CONSOLE: {
    roles: BOTH_TIERS,
    label: 'Chạy FinQL Console trong phạm vi ticket',
    deniedReason: 'Chỉ nhân viên mới chạy được FinQL Console.',
  },
  APPROVE_PB1_PHASE1: {
    roles: BOTH_TIERS,
    label: 'Ký duyệt hợp nhất ví',
    deniedReason: 'Chỉ nhân viên mới ký duyệt hợp nhất ví được.',
  },
  APPROVE_PB2: {
    roles: BOTH_TIERS,
    label: 'Ký duyệt kết quả tra soát giao dịch',
    deniedReason: 'Chỉ nhân viên mới ký duyệt kết quả tra soát giao dịch được.',
  },
  APPROVE_PB4_PHASE1: {
    roles: BOTH_TIERS,
    label: 'Ký duyệt tạm khóa ví để bảo vệ di sản',
    deniedReason: 'Chỉ nhân viên mới ký duyệt tạm khóa ví để bảo vệ di sản được.',
  },
  SUBMIT_TO_HQ_LEGAL: {
    roles: ['CSKH_TIER1'],
    label: 'Xác nhận đủ giấy tờ và trình Hội sở',
    deniedReason: 'Chỉ HTKH tuyến dưới mới trình hồ sơ lên Hội sở. Hội sở không tự trình hồ sơ cho chính mình ký.',
  },
  APPROVE_PB3_EMERGENCY_FREEZE: {
    roles: ['RISK_OPS_TIER2'],
    label: 'Ký duyệt khóa chiều tiền ra của các ví nhận tiền lừa đảo',
    deniedReason: 'Cần Risk Ops Hội sở ký duyệt việc khóa chiều tiền ra.',
  },
  SIGN_PB4_PHASE2_PAYOUT: {
    roles: ['RISK_OPS_TIER2'],
    label: 'Ký duyệt chi trả thừa kế',
    deniedReason: 'Cần Risk Ops Hội sở (Pháp chế) ký duyệt chi trả thừa kế.',
  },
  VIEW_UNMASKED_PII: {
    roles: ['RISK_OPS_TIER2'],
    label: 'Xem thông tin khách đầy đủ, có ghi Audit log',
    deniedReason: 'HTKH tuyến dưới chỉ xem thông tin đã che, theo nguyên tắc chỉ biết phần cần thiết (Nghị định 13/2023).',
  },
  ESCALATE_TO_PB3: {
    roles: BOTH_TIERS,
    label: 'Chuyển cấp sang chặn tiền lừa đảo (truy vết và khóa ví)',
    deniedReason: 'Chỉ nhân viên mới chuyển cấp ticket được.',
  },
  ESCALATE_TO_RISK_REVIEW: {
    roles: ['CSKH_TIER1'],
    label: 'Chuyển ticket lên Risk Ops Hội sở xem xét',
    deniedReason: 'Ticket đã ở cấp Hội sở, Risk Ops Hội sở không chuyển cấp cho chính mình.',
  },
  UPLOAD_CONFIRM_OCR: {
    roles: BOTH_TIERS,
    label: 'Tải ảnh và xác nhận kết quả OCR',
    deniedReason: 'Chỉ nhân viên mới xác nhận kết quả OCR được.',
  },
  OPEN_ESTATE_PHASE2: {
    roles: BOTH_TIERS,
    label: 'Mở bước chi trả thừa kế sau khi đã tạm khóa ví xong',
    deniedReason: 'Chỉ nhân viên mới mở được bước chi trả thừa kế.',
  },
  INJECT_SCENARIO: {
    roles: BOTH_TIERS,
    label: 'Tạo hồ sơ từ kịch bản demo 1-click',
    deniedReason: 'Chỉ nhân viên được tạo hồ sơ từ kịch bản.',
  },
  CREATE_TICKET: {
    roles: BOTH_TIERS,
    label: 'Tạo ticket mới (mô tả bằng ngôn ngữ tự nhiên)',
    deniedReason: 'Chỉ nhân viên được tạo ticket.',
  },
  CONFIRM_TRACE_TARGET: {
    roles: BOTH_TIERS,
    label: 'Xác nhận ví cần truy vết',
    deniedReason: 'Chỉ nhân viên mới xác nhận ví cần truy vết được.',
  },
  USE_COPILOT: {
    roles: BOTH_TIERS,
    label: 'Hỏi Copilot về hồ sơ đang mở',
    deniedReason: 'Chỉ nhân viên được dùng Copilot.',
  },
  RERUN_EVIDENCE_QUERY: {
    roles: BOTH_TIERS,
    label: 'Chạy lại truy vấn bằng chứng khi truy vấn ban đầu lỗi',
    deniedReason: 'Chỉ nhân viên được chạy lại truy vấn bằng chứng.',
  },
  RESET_SANDBOX: {
    roles: BOTH_TIERS,
    label: 'Đặt lại dữ liệu thử nghiệm của phiên này',
    deniedReason: 'Chỉ nhân viên mới đặt lại dữ liệu thử nghiệm của phiên được.',
  },
};

export const PERMISSION_ACTIONS = Object.keys(PERMISSION_MATRIX) as PermissionAction[];

export function can(role: ActorRole, action: PermissionAction): boolean {
  return (PERMISSION_MATRIX[action].roles as readonly ActorRole[]).includes(role);
}
