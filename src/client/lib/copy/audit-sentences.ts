import { ROLE_LABELS, type AuditLog } from '@shared/types';
import { findPersona, personaDisplayName } from '@shared/personas';
import { formatVnd } from '../format';
import { VISION_TARGET_LABELS } from '../run-rules';
import { explainErrorCode, findErrorCode } from './error-explainer';
import { sagaStepLabel } from './saga-labels';
import { aiModeInfo, type StatusTone } from './status-labels';

/**
 * Turns one row of the Audit log into a plain-Vietnamese line (plan 05, section 2): who did what, with no action code,
 * no hash and no `ERR_` code inside the sentence. The raw codes stay in the row (`action`, `entry_hash`); the Audit
 * log shows them only when the person asks for "mã kiểm toán".
 *
 * `describeAuditEntry` covers every action the server writes. tests/client-plain-language.test.ts reads src/server
 * and fails when an `appendAuditLog` or `sagaAudit` call uses an action that has no builder below, so a new action is
 * described the day it is added. Pure strings: no React, no DOM.
 */

/** Colour family of the row: the same names the status chips use (`success`, `warning`, `danger`, ...). */
export type AuditTone = StatusTone;

export interface AuditSentence {
  /** A short phrase on what happened; it is shown right after the name of who did it. */
  title: string;
  /** One sentence with the specifics. */
  detail: string;
  tone: AuditTone;
}

/** What a row of an action the UI does not know reads like. */
export const UNKNOWN_AUDIT_SENTENCE: AuditSentence = {
  title: 'Có một thao tác được ghi lại',
  detail: 'Chưa có mô tả cho thao tác này. Bấm "Xem mã kiểm toán" để biết mã thao tác.',
  tone: 'neutral',
};

type Detail = Readonly<Record<string, unknown>>;

/* ------------------------------------------------------------------ reading the detail */

function str(d: Detail, key: string): string | null {
  const value = d[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

function num(d: Detail, key: string): number | null {
  const value = d[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((v): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v))
    : [];
}

/* ------------------------------------------------------------------ words */

function sentence(title: string, detail: string, tone: AuditTone): AuditSentence {
  return { title, detail, tone };
}

function roleTitle(role: string | null): string {
  return role === 'CSKH_TIER1' || role === 'RISK_OPS_TIER2' ? ROLE_LABELS[role].title : 'Nhân viên';
}

function nameOf(personaId: string | null): string {
  return personaId ? personaDisplayName(personaId) : 'Một nhân viên';
}

function targetLabel(target: string | null): string {
  return target !== null && Object.hasOwn(VISION_TARGET_LABELS, target)
    ? VISION_TARGET_LABELS[target as keyof typeof VISION_TARGET_LABELS]
    : 'Giấy tờ';
}

/** "a, b và c". */
function joinWords(items: readonly string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} và ${items[items.length - 1]}`;
}

/** 812 ms → "0,8 giây"; 12 300 ms → "12,3 giây". */
function secondsText(ms: number): string {
  const seconds = Math.round(ms / 100) / 10;
  return seconds < 0.1 ? 'dưới 0,1 giây' : `${String(seconds).replace('.', ',')} giây`;
}

const OCR_FIELD_LABELS: Readonly<Record<string, string>> = {
  txnId: 'mã giao dịch',
  claimedAmountVnd: 'số tiền',
  subjectRef: 'mã khách',
  deathDate: 'ngày mất',
  noticeStartDate: 'ngày bắt đầu niêm yết',
  notarizedDate: 'ngày công chứng',
};

const HEIR_FIELD_LABELS: Readonly<Record<string, string>> = {
  fullName: 'họ tên',
  nationalId: 'số CCCD',
  sharePercent: 'tỷ lệ hưởng',
};

/** `heirs[0].fullName` → "họ tên người thừa kế 1". A field the UI does not know reads "ô khác". */
function ocrFieldLabel(field: string): string {
  const heir = /^heirs\[(\d+)\]\.(\w+)$/.exec(field);
  if (heir) return `${HEIR_FIELD_LABELS[heir[2]] ?? 'thông tin'} người thừa kế ${Number(heir[1]) + 1}`;
  return OCR_FIELD_LABELS[field] ?? 'ô khác';
}

const TARGET_FIELD_LABELS: Readonly<Record<string, string>> = {
  phone: 'số điện thoại',
  national_id: 'số CCCD',
  cif_id: 'mã khách',
  full_name: 'họ tên',
  txn_id: 'giao dịch',
  account_id: 'ví',
  national_id_or_cif: 'số CCCD hoặc mã khách',
};

/** `[{ field: 'account_id', value: 'ACC-VIP-999' }]` → ["ví ACC-VIP-999"]. The values were masked when the row was written. */
function attemptedTargets(value: unknown): string[] {
  return records(value).flatMap((item) => {
    const field = typeof item.field === 'string' ? item.field : null;
    const text = typeof item.value === 'string' ? item.value : null;
    if (text === null) return [];
    const label = field !== null && Object.hasOwn(TARGET_FIELD_LABELS, field) ? TARGET_FIELD_LABELS[field] : 'thông tin';
    return [`${label} ${text}`];
  });
}

const SENSITIVITY_TEXT: Readonly<Record<string, string>> = {
  PII_SENSITIVE: 'thông tin cá nhân của khách',
  HIGH_RISK_ATO: 'dữ liệu nguy cơ chiếm đoạt tài khoản',
};

/** Why a child ticket was opened, by the `trigger` the server wrote on the row. */
const ESCALATION_REASONS: Readonly<Record<string, string>> = {
  ESCALATED_FROM_ATO: 'vì điểm nguy cơ chiếm đoạt tài khoản vượt ngưỡng',
  POST_MORTEM_DRAINING_ALERT: 'vì có tiền bị rút sau ngày mất',
};

/* ------------------------------------------------------------------ builders, one per action the server writes */

type Builder = (log: AuditLog, d: Detail) => AuditSentence;

const FINQL_TITLES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^\s*FIND\s+IDENTITY_CLUSTER\b/i, 'Tìm các ví cùng một chủ'],
  [/^\s*RECONCILE\s+TXN\b/i, 'Đối chiếu giao dịch với sổ cái'],
  [/^\s*TRACE\s+MONEY_TRAIL\b/i, 'Truy vết dòng tiền'],
  [/^\s*AUDIT\s+ESTATE_CLAIM\b/i, 'Kiểm kê tài sản và nghĩa vụ thừa kế'],
];

/** The permission of a signed decision (`detail.permission`) says which workflow the signature was for. */
const APPROVAL_BY_PERMISSION: Readonly<Record<string, { title: string; effect: string }>> = {
  APPROVE_PB1_PHASE1: {
    title: 'Ký duyệt hợp nhất ví',
    effect: 'Hệ thống bắt đầu hợp nhất hai ví. Khách xác thực số điện thoại mới ở bước sau.',
  },
  APPROVE_PB2: {
    title: 'Ký duyệt kết quả tra soát',
    effect: 'Hệ thống thực hiện theo kết quả đối chiếu 3 bên.',
  },
  APPROVE_PB3_EMERGENCY_FREEZE: {
    title: 'Ký duyệt khóa chiều tiền ra',
    effect: 'Hệ thống khóa chiều tiền ra của các ví nhận tiền lừa đảo.',
  },
  APPROVE_PB4_PHASE1: {
    title: 'Ký duyệt tạm khóa ví của người đã mất',
    effect: 'Hệ thống tạm khóa ví và gửi văn bản cho gia đình. Có thể mở lại.',
  },
  SIGN_PB4_PHASE2_PAYOUT: {
    title: 'Ký duyệt chi trả thừa kế',
    effect: 'Hệ thống chi trả di sản cho người thừa kế rồi đóng ví. Không hoàn lại được.',
  },
};

function rolledBack(_log: AuditLog, d: Detail): AuditSentence {
  const reason = str(d, 'reason');
  const code = findErrorCode(reason);
  const failedStep = num(d, 'failed_step');
  let cause: string;
  if (reason !== null && /ttl expired/i.test(reason)) cause = 'Khách không xác thực kịp trong 30 phút.';
  else if (code !== null) cause = `Nguyên nhân: ${explainErrorCode(code).cause}`;
  else if (failedStep !== null) cause = `Bước ${failedStep} gặp sự cố.`;
  else cause = 'Một bước gặp sự cố.';
  const undone = strings(d.compensatedSteps).map(sagaStepLabel);
  const tail =
    undone.length > 0
      ? ` Đã hoàn lại, từ bước sau về bước trước: ${undone.join('; ')}.`
      : ' Chưa có bước nào cần hoàn lại.';
  return sentence('Hoàn lại các bước đã làm', `${cause}${tail}`, 'danger');
}

const BUILDERS: Readonly<Record<string, Builder>> = {
  /* ---- reading data */
  FINQL_EXECUTED: (_log, d) => {
    const query = str(d, 'compiled_finql') ?? '';
    const title = FINQL_TITLES.find(([pattern]) => pattern.test(query))?.[1] ?? 'Tra cứu dữ liệu của ticket';
    const latency = num(d, 'latency_ms');
    const took = latency !== null && latency >= 0 ? ` Mất ${secondsText(latency)}.` : '';
    return sentence(title, `Lệnh chỉ đọc nên không thay đổi dữ liệu nào.${took}`, 'neutral');
  },
  SOC_INSIDER_THREAT_ALERT: (_log, d) => {
    const who = str(d, 'actor_id');
    const targets = attemptedTargets(d.attempted_target);
    const looked = targets.length > 0 ? joinWords(targets) : 'dữ liệu';
    const when = str(d, 'phase') === 'POST_READ' ? 'trước khi trả kết quả' : 'trước khi đọc dữ liệu';
    const sensitive = d.is_sensitive_target === true ? ' Đây là tài khoản được bảo vệ đặc biệt.' : '';
    return sentence(
      'Chặn truy cập ngoài phạm vi ticket',
      `${nameOf(who)} tìm ${looked}, không thuộc ticket này.${sensitive} Hệ thống đã chặn ${when} và ghi cảnh báo bảo mật theo Nghị định 13/2023.`,
      'danger',
    );
  },
  PII_UNMASKED_VIEW: (_log, d) => {
    const views = num(d, 'view_count');
    const minutes = num(d, 'window_minutes');
    const level = SENSITIVITY_TEXT[str(d, 'sensitivity_level') ?? ''];
    const count = views !== null && views > 1 ? `, ${views} lượt${minutes ? ` trong ${minutes} phút` : ''}` : '';
    return sentence(
      'Xem thông tin khách không che',
      `${roleTitle(str(d, 'viewed_by_role'))} xem đầy đủ${level ? ` ${level}` : ' thông tin của khách'}${count}. Mỗi lần xem đều được ghi lại để kiểm tra sau.`,
      'brand',
    );
  },
  ROLE_SWITCHED: (_log, d) => {
    const count = num(d, 'switch_count');
    const windowSeconds = num(d, 'window_seconds');
    const merged = count !== null && count > 1 ? ` Gộp ${count} lần đổi trong ${windowSeconds ?? 5} giây.` : '';
    return sentence(
      'Đổi người thao tác',
      `${nameOf(str(d, 'from_persona_id'))} (${roleTitle(str(d, 'from_role'))}) chuyển sang ${nameOf(str(d, 'to_persona_id'))} (${roleTitle(str(d, 'to_role'))}).${merged}`,
      'info',
    );
  },

  CASE_CLOSED: (log, d) => {
    const outcome = str(d, 'outcome');
    const note = str(d, 'note');
    const reason =
      outcome === 'RESOLVED_NO_ISSUE'
        ? 'đánh dấu hoàn thành do không phát hiện vấn đề hoặc không cần tra soát thêm'
        : outcome === 'CANCELLED_DRAFT'
          ? 'hủy phiên làm việc chưa hoàn tất'
          : 'đánh dấu hoàn thành do không thể tiếp tục tra soát';
    return sentence(
      'Đóng phiên làm việc',
      `${auditActorName(log)} đã ${reason}${note ? `: ${note}` : '.'}`,
      outcome === 'CANCELLED_DRAFT' ? 'warning' : 'success',
    );
  },

  /* ---- trace target confirmation */
  TRACE_TARGET_CONFIRMED: (_log, d) => {
    const who = str(d, 'actor_id');
    const acc = str(d, 'account_id');
    return sentence(
      'Xác nhận ví cần truy vết',
      `${nameOf(who)} xác nhận ví nguồn${acc ? ` ${acc}` : ''} trước khi xem sơ đồ dòng tiền.`,
      'info',
    );
  },

  /* ---- reading a document */
  VISION_OK: (_log, d) =>
    sentence('Đọc ảnh bằng OCR', `${targetLabel(str(d, 'target'))}: AI đã đọc xong, chờ nhân viên xác nhận.`, 'info'),
  VISION_FALLBACK: (_log, d) => {
    const manual = d.requires_manual_entry === true || str(d, 'ocr_mode') === 'MANUAL_ENTRY';
    return sentence(
      'Đọc ảnh bằng OCR (dự phòng)',
      `${targetLabel(str(d, 'target'))}: ${
        manual
          ? 'không đọc tự động được nên nhân viên cần nhập tay các ô.'
          : 'dùng kết quả có sẵn của ảnh mẫu, chờ nhân viên xác nhận.'
      }`,
      manual ? 'warning' : 'neutral',
    );
  },
  OCR_CONFIRMED_BY_HUMAN: (_log, d) => {
    const fields = strings(d.changed_fields);
    const diffFields = records(d.diff).flatMap((item) => (typeof item.field === 'string' ? [item.field] : []));
    const changed = [...new Set((fields.length > 0 ? fields : diffFields).map(ocrFieldLabel))];
    const edits =
      changed.length > 0 ? `nhân viên đã sửa ${changed.length} ô (${joinWords(changed)}).` : 'nhân viên giữ nguyên kết quả OCR.';
    return sentence('Xác nhận kết quả OCR', `${targetLabel(str(d, 'target'))}: ${edits}`, 'brand');
  },
  AMOUNT_MISMATCH: (_log, d) => {
    const claimed = num(d, 'claimed_amount_vnd');
    const ledger = num(d, 'ledger_amount_vnd');
    return sentence(
      'Số tiền trên ảnh khác sổ cái',
      claimed !== null && ledger !== null
        ? `Ảnh ghi ${formatVnd(claimed)} nhưng sổ cái ghi ${formatVnd(ledger)}.`
        : 'Số tiền trên ảnh không khớp với sổ cái.',
      'warning',
    );
  },
  DECISION_BRIEF_READY: (_log, d) => {
    const mode = str(d, 'ai_mode');
    const info = aiModeInfo(mode);
    const by = mode === 'bedrock' || mode === 'gemini' ? `Do ${info.label} soạn` : 'Hệ thống soạn theo mẫu có sẵn, không dùng AI';
    return sentence('Soạn xong tóm tắt và gợi ý', `${by}. Nhân viên vẫn là người quyết định.`, 'info');
  },

  /* ---- a staff decision */
  HUMAN_APPROVED: (_log, d) => {
    const known = APPROVAL_BY_PERMISSION[str(d, 'permission') ?? ''];
    return known
      ? sentence(known.title, known.effect, 'success')
      : sentence('Ký duyệt', 'Nhân viên đã ký duyệt, hệ thống bắt đầu thực hiện.', 'success');
  },
  HUMAN_REJECTED: () =>
    sentence('Từ chối ký duyệt', 'Ticket dừng ở đây và không có bước nào được thực hiện. Dữ liệu ví giữ nguyên.', 'warning'),
  HUMAN_SUBMIT_TO_HQ_LEGAL: () =>
    sentence(
      'Trình Hội sở duyệt chi trả',
      'HTKH tuyến dưới đã kiểm đủ giấy tờ và trình lên Hội sở. Cần một người khác ở Hội sở ký duyệt.',
      'info',
    ),
  HUMAN_ESCALATE_TO_RISK: () =>
    sentence('Chuyển lên Risk Ops Hội sở', 'Ticket được chuyển cho Hội sở xem xét thay vì xử lý ở tuyến dưới.', 'info'),
  ESCALATED_TO_PLAYBOOK_3: (_log, d) => {
    const reason = ESCALATION_REASONS[str(d, 'trigger') ?? ''];
    const opener = d.auto === true ? 'Hệ thống tự mở' : 'Nhân viên mở';
    return sentence(
      'Chuyển cấp sang chặn tiền lừa đảo',
      `${opener} ticket chuyển cấp để truy vết dòng tiền${reason ? ` ${reason}` : ''}. Chưa ví nào bị khóa cho tới khi Risk Ops Hội sở ký duyệt.`,
      'warning',
    );
  },
  ESCALATION_RUN_OPENED: () =>
    sentence('Mở ticket chuyển cấp', 'Ticket này được mở từ ticket gốc để truy vết dòng tiền.', 'warning'),

  /* ---- the customer link */
  SIMULATE_TTL_EXPIRY: () =>
    sentence(
      'Mô phỏng hết hạn liên kết của khách',
      'Dùng để thử: đưa hiệu lực 30 phút của liên kết về 0 để xem các bước được hoàn lại.',
      'warning',
    ),
  HANDOFF_TTL_EXPIRED: () =>
    sentence(
      'Liên kết của khách hết hạn',
      'Khách không xác thực số điện thoại mới trong 30 phút nên hệ thống hoàn lại các bước đã làm.',
      'warning',
    ),

  HANDOFF_VERIFICATION_FAILED: (_log, d) => {
    const attempts = num(d, 'failed_attempts');
    return sentence(
      'Khách xác thực chưa đúng',
      `Mã OTP hoặc xác thực khuôn mặt chưa đúng${attempts !== null ? ` (lần sai thứ ${attempts})` : ''}. Sai 3 lần thì liên kết bị khóa.`,
      'warning',
    );
  },
  HANDOFF_LOCKED_FRAUD: () =>
    sentence(
      'Khóa liên kết của khách vì nghi gian lận',
      'Khách xác thực sai 3 lần nên liên kết bị khóa và các bước đã làm được hoàn lại để tiền không bị giữ nhầm. Nhân viên cần rà soát danh tính khách.',
      'danger',
    ),
  HANDOFF_PHASE2_FAILED: (_log, d) => {
    const code = findErrorCode(str(d, 'error_code'));
    const cause = code !== null ? ` Nguyên nhân: ${explainErrorCode(code).cause}` : '';
    return sentence(
      'Lỗi sau khi khách xác thực',
      `Khách đã xác thực nhưng các bước hoàn tất gặp sự cố nên liên kết bị hủy và hệ thống hoàn lại các bước đã làm.${cause}`,
      'danger',
    );
  },
  HANDOFF_COMPENSATION_FAILED: () =>
    sentence(
      'Không hoàn lại được các bước đã làm',
      'Hệ thống chưa hoàn lại được các bước sau khi liên kết của khách bị hủy. Hãy báo bộ phận kỹ thuật, kèm mã kiểm toán của dòng này.',
      'danger',
    ),
  /* ---- a new attempt after a rollback */
  RUN_RETRY_OPENED: () =>
    sentence(
      'Mở lần thử mới',
      'Lần xử lý này đã dừng và được hoàn lại, nên hệ thống mở sẵn một lần thử mới với kết quả tra cứu mới nhất.',
      'info',
    ),
  RETRY_RUN_OPENED: () =>
    sentence(
      'Lần thử mới được mở',
      'Đây là lần thử mới của một lần xử lý đã dừng. Cần tra cứu lại và ký duyệt lại từ đầu.',
      'info',
    ),
  OCR_EVIDENCE_CARRIED_OVER: () =>
    sentence(
      'Giữ lại kết quả quét giấy tờ',
      'Kết quả quét OCR đã xác nhận ở lần trước được chuyển sang lần thử mới, không cần quét lại.',
      'neutral',
    ),
  EVIDENCE_QUERY_RERUN: () =>
    sentence(
      'Tra cứu lại dữ liệu',
      'Lần tra cứu trước bị lỗi nên nhân viên cho chạy lại. Kết quả mới thay thế kết quả lỗi.',
      'info',
    ),
  /* ---- the estate in two steps */
  ESTATE_PHASE2_OPENED: () =>
    sentence(
      'Mở bước chi trả thừa kế',
      'Việc tạm khóa ví đã xong nên hệ thống mở một ticket riêng cho bước chi trả thừa kế.',
      'info',
    ),
  ESTATE_PHASE2_RUN_OPENED: () =>
    sentence(
      'Bước chi trả thừa kế được mở',
      'Ticket này được mở từ ticket tạm khóa ví. Cần văn bản công chứng và chữ ký của Hội sở để chi trả.',
      'info',
    ),
  /* ---- the system itself */
  SAGA_RECOVERED: (_log, d) => {
    const strategy = str(d, 'strategy');
    const text =
      strategy === 'FINISH'
        ? 'Các bước đã xong nhưng chưa kịp ghi kết quả, nên hệ thống ghi nốt kết quả.'
        : strategy === 'COMPENSATE'
          ? 'Một bước bị lỗi giữa chừng, nên hệ thống hoàn lại các bước đã làm.'
          : 'Hệ thống chạy tiếp các bước còn lại, không làm lại bước nào đã xong.';
    return sentence('Hệ thống khôi phục sau khi khởi động lại', text, 'warning');
  },
  SAGA_RECOVERY_FAILED: () =>
    sentence(
      'Khôi phục sau khi khởi động lại không thành công',
      'Hệ thống chưa xử lý xong ticket đang dở và sẽ thử lại lần khởi động sau. Hãy báo bộ phận kỹ thuật nếu ticket vẫn bị kẹt.',
      'danger',
    ),
  COPILOT_OUT_OF_SCOPE: () =>
    sentence(
      'Từ chối câu hỏi ngoài phạm vi',
      'Trợ lý chỉ trả lời câu hỏi về nghiệp vụ của ticket nên đã từ chối câu hỏi này. Nội dung câu hỏi không được lưu.',
      'neutral',
    ),
  /* ---- "Tiến độ thực hiện" */
  SAGA_ROLLED_BACK: rolledBack,
  // The steps that change data are done, so nothing was undone: only the closing note failed and the ticket stays open.
  SAGA_FINALIZATION_FAILED: () =>
    sentence(
      'Lỗi khi hoàn tất xử lý',
      'Các bước chính đã xong nhưng bước ghi nhận cuối bị lỗi nên ticket chưa đóng. Hãy báo bộ phận kỹ thuật, kèm mã kiểm toán của dòng này.',
      'danger',
    ),
  CONSOLIDATION_COMPLETED: () =>
    sentence('Hợp nhất ví hoàn tất', 'Ví cũ đã đóng, ví mới hoạt động với số điện thoại mới của khách.', 'success'),
  FAKE_BILL_CONFIRMED: () =>
    sentence(
      'Xác nhận bill giả mạo',
      'Giao dịch không có trong sổ cái nên không ghi gì vào ví của ai. Đã soạn cảnh báo gửi cửa hàng.',
      'warning',
    ),
  RECONCILE_CASE_CLOSED: (_log, d) => {
    const outcome = str(d, 'outcome');
    const text =
      outcome === 'FAKE_BILL_WARNING_ISSUED'
        ? 'Đã soạn cảnh báo bill giả mạo cho cửa hàng.'
        : outcome === 'REFUND'
          ? 'Đã hoàn tiền về ví khách.'
          : outcome === 'RETRY_SETTLEMENT'
            ? 'Đã gạch nợ bù cho cửa hàng.'
            : 'Ticket đã xử lý xong.';
    return sentence('Đóng ticket tra soát giao dịch', text, 'success');
  },
  EMERGENCY_FREEZE_EXECUTED: (_log, d) => {
    const frozen = strings(d.frozen_ids).length;
    return sentence(
      'Khóa chiều tiền ra của các ví nhận tiền lừa đảo',
      frozen > 0
        ? `Đã khóa chiều tiền ra của ${frozen} ví và lập biên bản sự cố. Có thể mở lại khi hồ sơ được xác minh.`
        : 'Không có ví nào cần khóa. Đã lập biên bản sự cố.',
      'danger',
    );
  },
  ESTATE_PHASE1_COMPLETED: (_log, d) => {
    const suspended = num(d, 'suspended_count');
    const held = num(d, 'held_obligations_count');
    const parts = [
      suspended !== null ? `tạm dừng ${suspended} khoản trích nợ tự động` : null,
      held !== null ? `giữ lại ${held} khoản vay và tranh chấp` : null,
    ].filter((part): part is string => part !== null);
    return sentence(
      'Tạm khóa ví và gửi văn bản cho gia đình',
      `Ví của người đã mất đã bị tạm khóa${parts.length > 0 ? `, ${parts.join(', ')}` : ''}. Có thể mở lại.`,
      'success',
    );
  },
  ESTATE_SETTLED: (_log, d) => {
    const net = num(d, 'net_payout_vnd');
    const heirs = num(d, 'heir_count');
    const debt = num(d, 'deducted_debt_vnd');
    const hold = num(d, 'hold_vnd');
    const paid =
      net !== null ? `Chi trả ${formatVnd(net)}${heirs !== null ? ` cho ${heirs} người thừa kế` : ''}` : 'Đã chi trả di sản';
    const deducted = debt !== null && debt > 0 ? `, sau khi trừ nợ ${formatVnd(debt)}` : '';
    const held = hold !== null && hold > 0 ? `, giữ lại ${formatVnd(hold)} chờ giải quyết tranh chấp` : '';
    return sentence('Chi trả thừa kế và đóng ví', `${paid}${deducted}${held}. Ví đã đóng và không hoàn lại được.`, 'success');
  },
};

/* ------------------------------------------------------------------ public api */

/** True when the action has its own sentence (the test uses it to tell a real sentence from the general one). */
export function isKnownAuditAction(action: string): boolean {
  return Object.hasOwn(BUILDERS, action);
}

/**
 * The line of one Audit log row. An action the UI does not know gets a general sentence, except a staff decision
 * (`HUMAN_*`), which is always shown as a decision.
 */
export function describeAuditEntry(log: AuditLog): AuditSentence {
  const detail: Detail = log.detail_json ?? {};
  if (Object.hasOwn(BUILDERS, log.action)) return BUILDERS[log.action](log, detail);
  if (log.action.startsWith('HUMAN_')) {
    return sentence('Nhân viên ra quyết định', 'Nhân viên đã ghi một quyết định cho ticket này.', 'success');
  }
  return UNKNOWN_AUDIT_SENTENCE;
}

/**
 * Who did it, in words: the name of a staff member, else the kind of actor (the system, the AI, the customer). The
 * ids of workers and agents (`saga-orchestrator`, `ttl-reaper`) are never shown.
 */
export function auditActorName(log: Pick<AuditLog, 'actor_id' | 'actor_type'>): string {
  const persona = findPersona(log.actor_id);
  if (persona) return persona.displayName;
  switch (log.actor_type) {
    case 'HUMAN_STAFF':
      return 'Nhân viên';
    case 'AGENT_1':
      return 'Trợ lý AI';
    case 'CUSTOMER_HANDOFF':
      // The only row written under this type by a person is the button that simulates the expiry of the link.
      return log.actor_id === 'judge-demo-trigger' ? 'Người dùng thử' : 'Khách hàng';
    default:
      // WORKER_FINQL, AGENT_2_SAGA, TTL_REAPER, SERIALIZER_RBAC, and any kind the server adds later.
      return 'Hệ thống';
  }
}
