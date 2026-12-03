/**
 * What each step of "Tiến độ thực hiện" is called on screen (plan 05, section 2), and what its undo is called.
 * The keys are the `actionName` and `compensateAction` of every plan in `SAGA_PLANS`
 * (src/server/engine/saga-orchestrator.ts); tests/client-plain-language.test.ts fails when a plan gets a name that
 * has no label here. Pure strings: no React, no DOM.
 */

/** Label of a step the table does not know. */
export const UNKNOWN_STEP_LABEL = 'Bước xử lý';

const STEP_LABELS: Readonly<Record<string, string>> = {
  // Hợp nhất ví
  LOCK_ACCOUNT_A: 'Khóa ví cũ để chuyển số dư',
  INTERNAL_LEDGER_TRANSFER: 'Chuyển số dư từ ví cũ sang ví mới',
  REVOKE_BANK_TOKENS: 'Hủy liên kết ngân hàng của ví cũ',
  STAGE_HANDOFF_PENDING_PHONE: 'Chuẩn bị ví mới, tạo liên kết cho khách xác thực SĐT mới',
  BIND_NEW_PHONE_ACTIVE: 'Gắn số điện thoại mới và mở ví mới',
  SOFT_CLOSE_ACCOUNT_A: 'Đóng ví cũ',
  // Dùng chung cho hợp nhất ví và tra soát giao dịch
  AUDIT_AND_CLOSE_TICKET: 'Ghi Audit log và đóng ticket',
  // Tra soát giao dịch
  EXECUTE_RECONCILE_DECISION: 'Hoàn tiền hoặc gạch nợ bù theo kết quả đối chiếu',
  CONFIRM_FAKE_BILL_NO_CORE_WRITE: 'Xác nhận bill giả mạo, không ghi gì vào sổ cái',
  // Chặn tiền lừa đảo
  EMERGENCY_FREEZE_OUTBOUND: 'Khóa chiều tiền ra của các ví nhận tiền lừa đảo',
  ISSUE_INCIDENT_REPORT: 'Lập biên bản sự cố',
  // Thừa kế ví: tạm khóa ví để bảo vệ di sản
  FREEZE_ESTATE_HOLD: 'Tạm khóa ví của người đã mất',
  SUSPEND_AUTO_DEBITS_GROUP_2_3: 'Tạm dừng các khoản trích nợ tự động',
  HOLD_LOANS_AND_DISPUTES_GROUP_1_4: 'Giữ lại các khoản vay và tranh chấp',
  RELEASE_ESTATE_OUTBOX: 'Gửi văn bản cho gia đình',
  // Thừa kế ví: chi trả thừa kế
  LIQUIDATE_SAVINGS_TO_ESTATE: 'Gom số dư ví và Túi Thần Tài vào di sản',
  DEDUCT_PARTNER_LOANS_WITHIN_ESTATE: 'Trừ nợ vay đối tác trong phạm vi di sản',
  CANCEL_AUTO_DEBITS_AND_TOKENS: 'Hủy vĩnh viễn trích nợ tự động và liên kết ngân hàng',
  PAY_NET_ESTATE_AND_CLOSE: 'Chi trả di sản ròng cho người thừa kế và đóng ví',
};

const COMPENSATION_LABELS: Readonly<Record<string, string>> = {
  UNLOCK_ACCOUNT_A: 'Mở khóa lại ví cũ',
  REVERSE_INTERNAL_TRANSFER: 'Hoàn số dư về ví cũ',
  FLAG_RELINK_NOTICE: 'Báo khách liên kết lại ngân hàng',
  REVERT_STAGE_AND_TOKEN: 'Đưa ví mới về như ban đầu',
  REVERT_ESTATE_HOLD: 'Mở lại ví của người đã mất',
  RESTORE_AUTO_DEBITS_GROUP_2_3: 'Khôi phục các khoản trích nợ tự động',
  RELEASE_HOLD_GROUP_1_4: 'Bỏ giữ các khoản vay và tranh chấp',
};

/**
 * Short names of the same steps, for a card that has room for two short lines (the trace diagram of "Tasks & Audit log").
 * The long name stays the one the progress card and the detail panel use.
 */
const STEP_SHORT_LABELS: Readonly<Record<string, string>> = {
  LOCK_ACCOUNT_A: 'Khóa ví cũ',
  INTERNAL_LEDGER_TRANSFER: 'Chuyển số dư sang ví mới',
  REVOKE_BANK_TOKENS: 'Hủy liên kết ngân hàng ví cũ',
  STAGE_HANDOFF_PENDING_PHONE: 'Chuẩn bị ví mới và liên kết',
  BIND_NEW_PHONE_ACTIVE: 'Gắn SĐT mới, mở ví mới',
  SOFT_CLOSE_ACCOUNT_A: 'Đóng ví cũ',
  AUDIT_AND_CLOSE_TICKET: 'Ghi Audit log, đóng ticket',
  EXECUTE_RECONCILE_DECISION: 'Hoàn tiền hoặc gạch nợ bù',
  CONFIRM_FAKE_BILL_NO_CORE_WRITE: 'Xác nhận bill giả mạo',
  EMERGENCY_FREEZE_OUTBOUND: 'Khóa chiều tiền ra các ví',
  ISSUE_INCIDENT_REPORT: 'Lập biên bản sự cố',
  FREEZE_ESTATE_HOLD: 'Tạm khóa ví người đã mất',
  SUSPEND_AUTO_DEBITS_GROUP_2_3: 'Tạm dừng trích nợ tự động',
  HOLD_LOANS_AND_DISPUTES_GROUP_1_4: 'Giữ khoản vay và tranh chấp',
  RELEASE_ESTATE_OUTBOX: 'Gửi văn bản cho gia đình',
  LIQUIDATE_SAVINGS_TO_ESTATE: 'Gom số dư vào di sản',
  DEDUCT_PARTNER_LOANS_WITHIN_ESTATE: 'Trừ nợ vay trong di sản',
  CANCEL_AUTO_DEBITS_AND_TOKENS: 'Hủy trích nợ và liên kết',
  PAY_NET_ESTATE_AND_CLOSE: 'Chi trả di sản, đóng ví',
};

function labelOf(table: Readonly<Record<string, string>>, name: string | null | undefined): string {
  return name !== null && name !== undefined && Object.hasOwn(table, name) ? table[name] : UNKNOWN_STEP_LABEL;
}

/** Plain name of a step (`action_name` of a saga step). An unknown name reads "Bước xử lý". */
export function sagaStepLabel(actionName: string | null | undefined): string {
  return labelOf(STEP_LABELS, actionName);
}

/** Short plain name of a step, for a diagram card. An unknown name reads "Bước xử lý". */
export function sagaStepShortLabel(actionName: string | null | undefined): string {
  return labelOf(STEP_SHORT_LABELS, actionName);
}

/** True when the step name has a short label too (tests/client-trace-model.test.ts checks every step of every plan). */
export function isKnownSagaStepShortLabel(actionName: string): boolean {
  return Object.hasOwn(STEP_SHORT_LABELS, actionName);
}

/** Plain name of what undoes a step (`compensate_action`). An unknown name reads "Bước xử lý". */
export function compensationLabel(name: string | null | undefined): string {
  return labelOf(COMPENSATION_LABELS, name);
}

/** True when the step name has its own label (the test uses it to tell a real label from the fallback). */
export function isKnownSagaStep(actionName: string): boolean {
  return Object.hasOwn(STEP_LABELS, actionName);
}

/** True when the undo name has its own label. */
export function isKnownCompensation(name: string): boolean {
  return Object.hasOwn(COMPENSATION_LABELS, name);
}
