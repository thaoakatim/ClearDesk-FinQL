import type { Approval, TaskType, VisionTarget } from '@shared/types';

/**
 * What the jobs of the system are called on screen (plan 05, section 2): a "Tasks" row, a card of the trace diagram.
 * `TASK_TYPE_LABELS` names the kind of job; a FinQL job is named by what it looks up (`finqlVerbOf`); an OCR job by the
 * paper it reads. No task type, source tag or FinQL keyword is ever shown as text. Pure strings: no React, no DOM.
 * tests/client-trace-model.test.ts checks that every task type and every FinQL keyword has a label here.
 */

/** Name of each kind of job in the `tasks` table. */
export const TASK_TYPE_LABELS: Readonly<Record<TaskType, string>> = {
  FINQL_QUERY: 'Tra cứu dữ liệu',
  VISION_FORENSICS: 'Đọc ảnh OCR',
  POLICY_EVAL: 'Kiểm tra điều kiện',
  SAGA_STEP: 'Một bước thực hiện',
  CUSTOMER_HANDOFF_WAIT: 'Chờ khách xác thực',
  SAGA_COMPENSATE: 'Hoàn lại bước đã làm',
  COPILOT_SYNTHESIS: 'AI soạn tóm tắt',
};

/** Label of a job type the table does not know (the server may add one before the UI learns it). */
export const UNKNOWN_TASK_LABEL = 'Tác vụ của hệ thống';

export function taskTypeLabel(type: string | null | undefined): string {
  return type !== null && type !== undefined && Object.hasOwn(TASK_TYPE_LABELS, type)
    ? TASK_TYPE_LABELS[type as TaskType]
    : UNKNOWN_TASK_LABEL;
}

/* ------------------------------------------------------------------ what a FinQL job looks up */

export type FinqlVerb = 'FIND_IDENTITY_CLUSTER' | 'RECONCILE_TXN' | 'TRACE_MONEY_TRAIL' | 'AUDIT_ESTATE_CLAIM';

const FINQL_VERB_PATTERNS: ReadonlyArray<readonly [RegExp, FinqlVerb]> = [
  [/^\s*FIND\s+IDENTITY_CLUSTER\b/i, 'FIND_IDENTITY_CLUSTER'],
  [/^\s*RECONCILE\s+TXN\b/i, 'RECONCILE_TXN'],
  [/^\s*TRACE\s+MONEY_TRAIL\b/i, 'TRACE_MONEY_TRAIL'],
  [/^\s*AUDIT\s+ESTATE_CLAIM\b/i, 'AUDIT_ESTATE_CLAIM'],
];

/** Which of the four read-only lookups a compiled FinQL command is. Only the first words are read, never the values. */
export function finqlVerbOf(compiledFinql: string | null | undefined): FinqlVerb | null {
  if (!compiledFinql) return null;
  for (const [pattern, verb] of FINQL_VERB_PATTERNS) if (pattern.test(compiledFinql)) return verb;
  return null;
}

/** What the lookup does, as a sentence part ("Tìm các ví cùng một chủ"). */
export const FINQL_VERB_LABELS: Readonly<Record<FinqlVerb, string>> = {
  FIND_IDENTITY_CLUSTER: 'Tìm các ví cùng một chủ',
  RECONCILE_TXN: 'Đối chiếu giao dịch với sổ cái',
  TRACE_MONEY_TRAIL: 'Truy vết dòng tiền',
  AUDIT_ESTATE_CLAIM: 'Kiểm kê tài sản và nghĩa vụ thừa kế',
};

/** The same lookups with the kind of job in front, short enough for two lines of a diagram card. */
export const FINQL_VERB_CARD_LABELS: Readonly<Record<FinqlVerb, string>> = {
  FIND_IDENTITY_CLUSTER: 'Tra cứu: tìm ví cùng một chủ',
  RECONCILE_TXN: 'Tra cứu: đối chiếu giao dịch',
  TRACE_MONEY_TRAIL: 'Tra cứu: truy vết dòng tiền',
  AUDIT_ESTATE_CLAIM: 'Tra cứu: kiểm kê tài sản thừa kế',
};

/* ------------------------------------------------------------------ who asked for a job */

export interface TaskSourceInfo {
  /** One sentence on what started the job, for the detail panel. */
  explanation: string;
  /** A side question (asked in the assistant or in FinQL Console): it never leads on to the next step of the ticket. */
  side: boolean;
}

/** `input_payload.source` of a job, as the routes write it. A value that is not listed is treated as part of the main flow. */
const SOURCE_INFO: Readonly<Record<string, TaskSourceInfo>> = {
  TICKET_CREATE: { explanation: 'Chạy ngay khi ticket được tạo.', side: false },
  OCR_CONFIRMED: { explanation: 'Chạy sau khi nhân viên xác nhận kết quả OCR.', side: false },
  AUTO_ESCALATION: { explanation: 'Chạy khi hệ thống tự chuyển cấp ticket để truy vết dòng tiền.', side: false },
  ESCALATE_SCAM: { explanation: 'Chạy khi nhân viên chuyển cấp ticket để truy vết dòng tiền.', side: false },
  COPILOT_CHAT: { explanation: 'Chạy theo một câu hỏi nhân viên gửi cho trợ lý.', side: true },
  FINQL_CONSOLE: { explanation: 'Chạy theo lệnh nhân viên gõ trong FinQL Console.', side: true },
};

/** What started a job. A scenario loaded from "Nạp ticket mẫu" counts as the ticket being created. */
export function taskSourceInfo(source: string | null | undefined): TaskSourceInfo | null {
  if (!source) return null;
  if (source.startsWith('SCENARIO:')) return SOURCE_INFO.TICKET_CREATE;
  return Object.hasOwn(SOURCE_INFO, source) ? SOURCE_INFO[source] : null;
}

/** Name of a job asked from the assistant or from FinQL Console, which has no lookup of its own to name. */
export const SIDE_QUERY_LABELS: Readonly<Record<'COPILOT_CHAT' | 'FINQL_CONSOLE', string>> = {
  COPILOT_CHAT: 'Trợ lý tra cứu theo câu hỏi',
  FINQL_CONSOLE: 'Tra cứu từ FinQL Console',
};

/* ------------------------------------------------------------------ OCR and staff decisions */

/** Name of an OCR job by the paper it reads. */
export const VISION_TARGET_CARD_LABELS: Readonly<Record<VisionTarget, string>> = {
  PB2_BILL: 'Đọc ảnh bill bằng OCR',
  PB4_DEATH_CERT: 'Đọc giấy chứng tử bằng OCR',
  PB4_NOTARIZED: 'Đọc văn bản công chứng bằng OCR',
};

export const GENERIC_VISION_LABEL = 'Đọc ảnh bằng OCR';

export function isVisionTarget(value: unknown): value is VisionTarget {
  return typeof value === 'string' && Object.hasOwn(VISION_TARGET_CARD_LABELS, value);
}

/** Name of a staff decision card. `roleName` is the signer's role as the staff UI calls it ("HTKH tuyến dưới"). */
export function decisionCardLabel(decision: Approval['decision'], roleName: string): string {
  switch (decision) {
    case 'APPROVED':
      return `${roleName} ký duyệt`;
    case 'REJECTED':
      return `${roleName} từ chối`;
    case 'ESCALATE_TO_RISK':
      return 'Chuyển lên Risk Ops Hội sở';
    case 'SUBMIT_TO_HQ_LEGAL':
      return 'Trình Hội sở ký duyệt';
  }
}

/** One sentence on what a staff decision did, for the detail panel. */
export const DECISION_EFFECTS: Readonly<Record<Approval['decision'], string>> = {
  APPROVED: 'Nhân viên đồng ý nên hệ thống bắt đầu thực hiện các bước.',
  REJECTED: 'Nhân viên không đồng ý nên ticket dừng, hệ thống không thực hiện bước nào.',
  ESCALATE_TO_RISK: 'Nhân viên chuyển ticket lên Risk Ops Hội sở để xem xét và ký duyệt.',
  SUBMIT_TO_HQ_LEGAL: 'HTKH tuyến dưới đã xác nhận đủ giấy tờ và trình Hội sở ký duyệt.',
};
