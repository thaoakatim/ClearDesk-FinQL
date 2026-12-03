import type {
  AiMode,
  EstateObligationStatus,
  HandoffStatus,
  RunStatus,
  SagaStepStatus,
  TaskStatus,
  TicketStatus,
  WalletAccountStatus,
} from '@shared/types';
import { AI_LABELS, TICKET_STATUS_LABELS } from './terms';

/**
 * What every status the server reports is called on screen (plan 05, section 2): a short label, a colour family and
 * one sentence that says what the status means. Pure strings: no React, no DOM. Tests load this file through a
 * relative path, so every import here is relative or `@shared/*`.
 *
 * Never show the raw status (`FROZEN_OUTBOUND`, `EXECUTING_SAGA`, ...) to a person: show `label`, and `explanation`
 * as a tooltip or as the line under the chip.
 */

/** Colour family of a chip or a row. A subset of `PillTone` (components/ui/Pill.tsx), so it can be passed to a Pill as is. */
export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'brand' | 'neutral';

export interface StatusInfo {
  /** Short words for a chip. */
  label: string;
  tone: StatusTone;
  /** One sentence on what the status means for the staff member. */
  explanation: string;
}

/** Shown for a value the table does not know (the server may add a status before the UI learns it). */
export const UNKNOWN_STATUS: StatusInfo = {
  label: 'Chưa rõ',
  tone: 'neutral',
  explanation: 'Trạng thái này chưa có mô tả.',
};

function pick<K extends string>(table: Readonly<Record<K, StatusInfo>>, key: string | null | undefined): StatusInfo {
  return key !== null && key !== undefined && Object.hasOwn(table, key) ? table[key as K] : UNKNOWN_STATUS;
}

/** Only the words of a table, for code that needs `Record<Status, string>`. */
export function statusLabels<K extends string>(table: Readonly<Record<K, StatusInfo>>): Readonly<Record<K, string>> {
  const labels = {} as Record<K, string>;
  for (const key of Object.keys(table) as K[]) labels[key] = table[key].label;
  return labels;
}

/* ------------------------------------------------------------------ run (a ticket being worked) */

export const RUN_STATUS_INFO: Readonly<Record<RunStatus, StatusInfo>> = {
  INVESTIGATING: {
    label: 'Đang kiểm tra',
    tone: 'info',
    explanation: 'Hệ thống đang tra cứu dữ liệu để chuẩn bị cho nhân viên quyết định.',
  },
  WAITING_HUMAN: {
    label: 'Chờ ký duyệt',
    tone: 'warning',
    explanation: 'Đã kiểm tra xong. Cần một nhân viên ký duyệt thì hệ thống mới thực hiện.',
  },
  EXECUTING_SAGA: {
    label: 'Đang thực hiện',
    tone: 'info',
    explanation: 'Hệ thống đang làm lần lượt từng bước. Mỗi bước chỉ chạy khi bước trước đã xong.',
  },
  WAITING_CUSTOMER: {
    label: 'Chờ khách xác thực',
    tone: 'brand',
    explanation: 'Phần việc của nhân viên đã xong. Còn chờ khách xác thực số điện thoại mới.',
  },
  COMPLETED: {
    label: 'Hoàn tất',
    tone: 'success',
    explanation: 'Quy trình đã chạy xong.',
  },
  BLOCKED_POLICY: {
    label: 'Chưa đạt điều kiện',
    tone: 'danger',
    explanation: 'Có điều kiện bắt buộc chưa đạt nên chưa thể thực hiện.',
  },
  ROLLED_BACK: {
    label: 'Đã hoàn lại',
    tone: 'danger',
    explanation:
      'Một bước gặp sự cố nên hệ thống đã hoàn lại các bước đã làm. Lượt xử lý này đã dừng và không ký duyệt lại được.',
  },
  ESCALATED_SCAM: {
    label: 'Đã chuyển cấp',
    tone: 'danger',
    explanation: 'Ticket đã chuyển cấp sang quy trình chặn tiền lừa đảo để truy vết dòng tiền.',
  },
};

export const RUN_STATUS_LABELS: Readonly<Record<RunStatus, string>> = statusLabels(RUN_STATUS_INFO);

export function runStatusInfo(status: string | null | undefined): StatusInfo {
  return pick(RUN_STATUS_INFO, status);
}

/* ------------------------------------------------------------------ ticket */

/** The words come from `TICKET_STATUS_LABELS` (terms.ts), the one list the Home page also uses. */
export const TICKET_STATUS_INFO: Readonly<Record<TicketStatus, StatusInfo>> = {
  OPEN: {
    label: TICKET_STATUS_LABELS.OPEN,
    tone: 'info',
    explanation: 'Ticket vừa được tạo, hệ thống chưa bắt đầu kiểm tra.',
  },
  INVESTIGATING: {
    label: TICKET_STATUS_LABELS.INVESTIGATING,
    tone: 'info',
    explanation: 'Hệ thống đang tra cứu dữ liệu của ticket.',
  },
  WAITING_HUMAN: {
    label: TICKET_STATUS_LABELS.WAITING_HUMAN,
    tone: 'warning',
    explanation: 'Đã kiểm tra xong, đang chờ nhân viên ký duyệt.',
  },
  WAITING_CUSTOMER: {
    label: TICKET_STATUS_LABELS.WAITING_CUSTOMER,
    tone: 'brand',
    explanation: 'Phần việc của nhân viên đã xong, đang chờ khách xác thực.',
  },
  RESOLVED: {
    label: TICKET_STATUS_LABELS.RESOLVED,
    tone: 'success',
    explanation: 'Ticket đã xử lý xong.',
  },
  ESCALATED: {
    label: TICKET_STATUS_LABELS.ESCALATED,
    tone: 'danger',
    explanation: 'Ticket đã chuyển sang một quy trình khác để xử lý tiếp.',
  },
};

export function ticketStatusInfo(status: string | null | undefined): StatusInfo {
  return pick(TICKET_STATUS_INFO, status);
}

/* ------------------------------------------------------------------ task (one job of the system) */

export const TASK_STATUS_INFO: Readonly<Record<TaskStatus, StatusInfo>> = {
  QUEUED: { label: 'Đang xếp hàng', tone: 'neutral', explanation: 'Tác vụ đang chờ đến lượt chạy.' },
  VALIDATING: {
    label: 'Đang kiểm tra lệnh',
    tone: 'info',
    explanation: 'Hệ thống đang kiểm tra lệnh có hợp lệ và nằm trong phạm vi ticket trước khi chạy.',
  },
  RUNNING: { label: 'Đang chạy', tone: 'info', explanation: 'Hệ thống đang chạy tác vụ.' },
  SUCCEEDED: { label: 'Xong', tone: 'success', explanation: 'Tác vụ đã chạy xong.' },
  RETRYING: {
    label: 'Đang thử lại',
    tone: 'warning',
    explanation: 'Tác vụ gặp lỗi tạm thời nên hệ thống tự thử lại.',
  },
  FAILED_VALIDATION: {
    label: 'Bị từ chối',
    tone: 'danger',
    explanation: 'Lệnh không hợp lệ hoặc nằm ngoài phạm vi cho phép nên bị chặn và không thử lại.',
  },
  DEAD_LETTERED: {
    label: 'Lỗi, đã dừng',
    tone: 'danger',
    explanation: 'Tác vụ lỗi nhiều lần nên hệ thống dừng thử lại.',
  },
  WAITING_HUMAN: { label: 'Chờ nhân viên', tone: 'warning', explanation: 'Tác vụ cần một nhân viên quyết định.' },
  WAITING_CUSTOMER: { label: 'Chờ khách', tone: 'brand', explanation: 'Tác vụ đang chờ khách xác thực.' },
};

export function taskStatusInfo(status: string | null | undefined): StatusInfo {
  return pick(TASK_STATUS_INFO, status);
}

/* ------------------------------------------------------------------ step of "Tiến độ thực hiện" */

export const SAGA_STEP_STATUS_INFO: Readonly<Record<SagaStepStatus, StatusInfo>> = {
  PENDING: { label: 'Chờ đến lượt', tone: 'neutral', explanation: 'Bước này chưa bắt đầu.' },
  RUNNING: { label: 'Đang làm', tone: 'info', explanation: 'Hệ thống đang làm bước này.' },
  SUCCEEDED: { label: 'Xong', tone: 'success', explanation: 'Bước này đã làm xong.' },
  FAILED: { label: 'Gặp sự cố', tone: 'danger', explanation: 'Bước này không làm được.' },
  COMPENSATING: {
    label: 'Đang hoàn lại',
    tone: 'warning',
    explanation: 'Hệ thống đang đưa kết quả của bước này về như ban đầu.',
  },
  COMPENSATED: {
    label: 'Đã hoàn lại',
    tone: 'warning',
    explanation: 'Bước này đã làm xong rồi được hoàn lại vì một bước sau gặp sự cố.',
  },
  SKIPPED: { label: 'Không thực hiện', tone: 'neutral', explanation: 'Bước này không chạy.' },
};

export function sagaStepStatusInfo(status: string | null | undefined): StatusInfo {
  return pick(SAGA_STEP_STATUS_INFO, status);
}

/* ------------------------------------------------------------------ customer link ("Khách xác thực SĐT mới") */

export const HANDOFF_STATUS_INFO: Readonly<Record<HandoffStatus, StatusInfo>> = {
  PENDING: {
    label: 'Chờ khách xác thực',
    tone: 'warning',
    explanation: 'Liên kết còn hiệu lực 30 phút. Khách cần xác thực số điện thoại mới trong thời gian này.',
  },
  VERIFIED: { label: 'Khách đã xác thực', tone: 'success', explanation: 'Khách đã xác thực số điện thoại mới.' },
  EXPIRED: {
    label: 'Đã hết hạn',
    tone: 'danger',
    explanation: 'Khách không xác thực kịp trong 30 phút nên các bước đã làm được hoàn lại.',
  },
  LOCKED_FRAUD: {
    label: 'Đã khóa do nghi gian lận',
    tone: 'danger',
    explanation: 'Khách nhập sai nhiều lần nên liên kết bị khóa. Cần nhân viên rà soát trước khi làm tiếp.',
  },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral', explanation: 'Liên kết đã bị hủy và không dùng được nữa.' },
};

export function handoffStatusInfo(status: string | null | undefined): StatusInfo {
  return pick(HANDOFF_STATUS_INFO, status);
}

/* ------------------------------------------------------------------ wallet */

/** What a wallet's state means. These words replace `FROZEN_OUTBOUND`, `FROZEN_ESTATE_HOLD` and the rest on screen. */
export const WALLET_STATUS_INFO: Readonly<Record<WalletAccountStatus, StatusInfo>> = {
  ACTIVE: { label: 'Đang hoạt động', tone: 'success', explanation: 'Ví dùng bình thường.' },
  LOCKED_FOR_MIGRATION: {
    label: 'Đang khóa để chuyển số dư',
    tone: 'warning',
    explanation: 'Ví tạm khóa trong lúc chuyển số dư sang ví mới.',
  },
  PENDING_PHONE_BINDING: {
    label: 'Chờ gắn số điện thoại mới',
    tone: 'warning',
    explanation: 'Ví đang chờ khách xác thực số điện thoại mới.',
  },
  CLOSED_CONSOLIDATED: {
    label: 'Đã đóng sau khi hợp nhất',
    tone: 'neutral',
    explanation: 'Ví cũ đã đóng sau khi gộp vào ví mới.',
  },
  FROZEN_OUTBOUND: {
    label: 'Đã khóa chiều tiền ra',
    tone: 'danger',
    explanation: 'Ví không chuyển hay rút tiền đi được. Có thể mở lại khi hồ sơ được xác minh.',
  },
  FROZEN_ESTATE_HOLD: {
    label: 'Tạm khóa để bảo vệ di sản',
    tone: 'warning',
    explanation: 'Ví của người đã mất bị tạm khóa để giữ nguyên di sản. Có thể mở lại.',
  },
  CLOSED_ESTATE_SETTLED: {
    label: 'Đã đóng sau khi chi trả thừa kế',
    tone: 'success',
    explanation: 'Di sản đã chi trả cho người thừa kế và ví đã đóng. Không mở lại được.',
  },
};

export function walletStatusInfo(status: string | null | undefined): StatusInfo {
  return pick(WALLET_STATUS_INFO, status);
}

/** True for the wallet states a Saga step can leave behind, which the progress card shows next to the step. */
export function isWalletStatus(value: unknown): value is WalletAccountStatus {
  return typeof value === 'string' && Object.hasOwn(WALLET_STATUS_INFO, value);
}

/* ------------------------------------------------------------------ inheritance obligations */

export const OBLIGATION_STATUS_INFO: Readonly<Record<EstateObligationStatus, StatusInfo>> = {
  ACTIVE: { label: 'Đang hiệu lực', tone: 'neutral', explanation: 'Khoản này vẫn đang chạy bình thường.' },
  SUSPENDED_ESTATE: {
    label: 'Tạm dừng',
    tone: 'warning',
    explanation: 'Khoản này tạm dừng trong lúc xử lý thừa kế. Có thể khôi phục.',
  },
  HELD_FOR_DISPUTE: {
    label: 'Đang giữ chờ tranh chấp',
    tone: 'warning',
    explanation: 'Số tiền của khoản này được giữ lại cho tới khi tranh chấp được giải quyết.',
  },
  DEDUCTED: { label: 'Đã trừ vào di sản', tone: 'info', explanation: 'Khoản nợ đã được trừ vào di sản.' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral', explanation: 'Khoản này đã bị hủy vĩnh viễn.' },
};

export function obligationStatusInfo(status: string | null | undefined): StatusInfo {
  return pick(OBLIGATION_STATUS_INFO, status);
}

/* ------------------------------------------------------------------ who wrote a text */

/** The badge next to a text written by the system. `bedrock` is shown as Nova Lite; no AI at all is "Soạn theo mẫu". */
export const AI_MODE_INFO: Readonly<Record<AiMode, StatusInfo>> = {
  bedrock: { label: AI_LABELS.bedrock, tone: 'brand', explanation: 'Do mô hình AI Nova Lite soạn.' },
  gemini: { label: AI_LABELS.gemini, tone: 'info', explanation: 'Do mô hình AI Gemini soạn.' },
  fallback: {
    label: 'Soạn theo mẫu',
    tone: 'warning',
    explanation: 'Không dùng AI: hệ thống soạn theo mẫu có sẵn từ dữ liệu đã kiểm tra.',
  },
};

/** An unknown provider counts as the built-in template, so the badge never claims an AI wrote the text. */
export function aiModeInfo(mode: string | null | undefined): StatusInfo {
  return mode !== null && mode !== undefined && Object.hasOwn(AI_MODE_INFO, mode)
    ? AI_MODE_INFO[mode as AiMode]
    : AI_MODE_INFO.fallback;
}
