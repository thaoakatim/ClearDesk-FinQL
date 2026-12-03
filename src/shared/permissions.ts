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
  | 'USE_COPILOT'
  | 'RERUN_EVIDENCE_QUERY'
  | 'RESET_SANDBOX';

export interface PermissionRule {
  roles: readonly StaffRole[];
  /** Vietnamese label for UI panels and 403 messages. */
  label: string;
  /** Why a role outside `roles` is refused. */
  deniedReason: string;
}

const BOTH_TIERS: readonly StaffRole[] = ['CSKH_TIER1', 'RISK_OPS_TIER2'];

export const PERMISSION_MATRIX: Readonly<Record<PermissionAction, PermissionRule>> = {
  RUN_FINQL_CONSOLE: {
    roles: BOTH_TIERS,
    label: 'Chạy FinQL Console trong phạm vi ticket',
    deniedReason: 'Chỉ nhân viên được chạy FinQL.',
  },
  APPROVE_PB1_PHASE1: {
    roles: BOTH_TIERS,
    label: 'Duyệt hợp nhất ví Pha 1 (Playbook 1)',
    deniedReason: 'Chỉ nhân viên được duyệt hợp nhất ví.',
  },
  APPROVE_PB2: {
    roles: BOTH_TIERS,
    label: 'Duyệt tra soát / hoàn tiền (Playbook 2)',
    deniedReason: 'Chỉ nhân viên được duyệt tra soát.',
  },
  APPROVE_PB4_PHASE1: {
    roles: BOTH_TIERS,
    label: 'Duyệt phong tỏa bảo vệ di sản Pha 1 (Playbook 4)',
    deniedReason: 'Chỉ nhân viên được duyệt Pha 1.',
  },
  SUBMIT_TO_HQ_LEGAL: {
    roles: ['CSKH_TIER1'],
    label: 'Xác nhận đủ chứng từ & Trình Hội sở (Playbook 4 Pha 2)',
    deniedReason: 'Chỉ HTKH Tier 1 được trình Hội sở; Hội sở không tự trình hồ sơ cho chính mình ký.',
  },
  APPROVE_PB3_EMERGENCY_FREEZE: {
    roles: ['RISK_OPS_TIER2'],
    label: 'Kích hoạt phong tỏa khẩn cấp EMERGENCY_FREEZE (Playbook 3)',
    deniedReason: 'Cần Risk Ops Hội sở (Tier 2) duyệt phong tỏa khẩn cấp.',
  },
  SIGN_PB4_PHASE2_PAYOUT: {
    roles: ['RISK_OPS_TIER2'],
    label: 'Ký duyệt giải ngân thừa kế Pha 2 (Playbook 4)',
    deniedReason: 'Cần Pháp chế Hội sở (Tier 2) ký duyệt giải ngân.',
  },
  VIEW_UNMASKED_PII: {
    roles: ['RISK_OPS_TIER2'],
    label: 'Xem PII gốc (có ghi PII_UNMASKED_VIEW)',
    deniedReason: 'Tier 1 chỉ xem PII đã che theo nguyên tắc Need-to-Know (NĐ 13/2023).',
  },
  ESCALATE_TO_PB3: {
    roles: BOTH_TIERS,
    label: 'Chuyển cấp sang Playbook 3 (truy vết & phong tỏa)',
    deniedReason: 'Chỉ nhân viên được chuyển cấp hồ sơ.',
  },
  ESCALATE_TO_RISK_REVIEW: {
    roles: ['CSKH_TIER1'],
    label: 'Chuyển hồ sơ lên Risk Ops Hội sở xem xét',
    deniedReason: 'Hồ sơ đã ở cấp Hội sở; Tier 2 không chuyển cấp cho chính mình.',
  },
  UPLOAD_CONFIRM_OCR: {
    roles: BOTH_TIERS,
    label: 'Tải ảnh & xác nhận dữ liệu OCR',
    deniedReason: 'Chỉ nhân viên được xác nhận dữ liệu OCR.',
  },
  OPEN_ESTATE_PHASE2: {
    roles: BOTH_TIERS,
    label: 'Mở Run Pha 2 Tất toán di sản sau khi Pha 1 hoàn tất (Playbook 4)',
    deniedReason: 'Chỉ nhân viên được mở Pha 2 của hồ sơ thừa kế.',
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
    label: 'Đặt lại Sandbox của phiên demo',
    deniedReason: 'Chỉ nhân viên được đặt lại Sandbox.',
  },
};

export const PERMISSION_ACTIONS = Object.keys(PERMISSION_MATRIX) as PermissionAction[];

export function can(role: ActorRole, action: PermissionAction): boolean {
  return (PERMISSION_MATRIX[action].roles as readonly ActorRole[]).includes(role);
}
