import { PERMISSION_MATRIX, type PermissionAction } from '@shared/permissions';
import { pushToast, type ToastTone } from './toast-store';

/** No HTTP response at all (DNS, refused connection, CORS, offline). */
export const NETWORK_ERROR_CODE = 'ERR_NETWORK';
/** A proxy (Vite dev / Caddy) answered 5xx without the API error envelope: the API process is down. */
export const SERVER_UNREACHABLE_CODE = 'ERR_SERVER_UNREACHABLE';
/** Failure inside the browser before or after the request (bad state, unexpected exception). */
export const CLIENT_ERROR_CODE = 'ERR_CLIENT';

export interface ApiErrorInit {
  /** HTTP status, or 0 when no response was received. */
  status: number;
  code: string;
  message: string;
  details?: unknown;
  requestId?: string | null;
  retryAfterSeconds?: number | null;
}

/** Typed API failure (F5): `{ error: { code, message, details?, requestId? } }` plus HTTP status. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly requestId: string | null;
  readonly retryAfterSeconds: number | null;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.details = init.details;
    this.requestId = init.requestId ?? null;
    this.retryAfterSeconds = init.retryAfterSeconds ?? null;
  }
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  return new ApiError({
    status: 0,
    code: CLIENT_ERROR_CODE,
    message: err instanceof Error ? err.message : String(err),
  });
}

/** The API could not be reached; the offline banner covers it. */
export function isConnectivityError(err: ApiError): boolean {
  return err.code === NETWORK_ERROR_CODE || err.code === SERVER_UNREACHABLE_CODE;
}

/** Errors about the transport or capacity rather than the business rule (always toasted). */
export function isTransportError(err: ApiError): boolean {
  return isConnectivityError(err) || err.status === 429 || err.status >= 500;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/** `{ error: { code, message, details?, requestId? } }` or null when the body is something else. */
export function parseErrorEnvelope(
  body: unknown,
): { code: string; message: string; details?: unknown; requestId?: string } | null {
  const error = asRecord(asRecord(body)?.error);
  if (!error || typeof error.code !== 'string' || typeof error.message !== 'string') return null;
  return {
    code: error.code,
    message: error.message,
    details: error.details,
    requestId: typeof error.requestId === 'string' ? error.requestId : undefined,
  };
}

/** 409 ERR_POLICY_BLOCKED: `details.errorCodes` (PB4 machine codes, same order as blockers). */
export function errorCodesOf(err: ApiError): string[] {
  return stringArray(asRecord(err.details)?.errorCodes);
}

/** 409 ERR_POLICY_BLOCKED: `details.blockers` (Vietnamese policy sentences). */
export function blockersOf(err: ApiError): string[] {
  return stringArray(asRecord(err.details)?.blockers);
}

/** 403 ERR_ROLE_FORBIDDEN: `details.action`, the permission the caller's role lacks. */
export function deniedActionOf(err: ApiError): PermissionAction | null {
  const action = asRecord(err.details)?.action;
  return typeof action === 'string' && Object.hasOwn(PERMISSION_MATRIX, action) ? (action as PermissionAction) : null;
}

/** Zod `flatten()` field errors (ERR_VALIDATION / ERR_OCR_INVALID_FIELDS) as "field: message" lines. */
export function fieldErrorsOf(err: ApiError): string[] {
  const fieldErrors = asRecord(asRecord(err.details)?.fieldErrors);
  if (!fieldErrors) return [];
  return Object.entries(fieldErrors).flatMap(([field, messages]) => stringArray(messages).map((m) => `${field}: ${m}`));
}

/** Vietnamese text for codes whose server message is English or missing. */
const CODE_MESSAGES: Readonly<Record<string, string>> = {
  [NETWORK_ERROR_CODE]: 'Không gửi được yêu cầu tới máy chủ. Kiểm tra mạng hoặc đợi máy chủ khởi động lại rồi thử lại.',
  [SERVER_UNREACHABLE_CODE]: 'Máy chủ ứng dụng không phản hồi (proxy báo lỗi). Hệ thống đang tự thử kết nối lại.',
  ERR_RUN_NOT_FOUND: 'Không tìm thấy hồ sơ trong phiên làm việc của tab này (có thể dữ liệu mẫu vừa được đặt lại).',
  ERR_VALIDATION: 'Dữ liệu gửi lên không hợp lệ.',
  ERR_BAD_REQUEST: 'Yêu cầu không đúng định dạng.',
  ERR_BAD_RESPONSE: 'Máy chủ trả về dữ liệu không đúng định dạng.',
  ERR_PAYLOAD_TOO_LARGE: 'Dữ liệu gửi lên vượt giới hạn của máy chủ (ảnh phải ≤ 3MB sau khi nén).',
  ERR_VISION_IMAGE_TOO_LARGE: 'Ảnh vượt giới hạn 3MB. Hãy chọn ảnh khác hoặc chụp lại với độ phân giải thấp hơn.',
  ERR_VISION_BAD_IMAGE: 'Máy chủ không đọc được ảnh: nội dung tệp không phải ảnh PNG/JPEG/WEBP hợp lệ.',
  ERR_VISION_UNSUPPORTED_MIME: 'Định dạng ảnh không được hỗ trợ. Chỉ nhận PNG, JPEG hoặc WEBP.',
  ERR_HANDOFF_NOT_FOUND: 'Liên kết xác thực không hợp lệ hoặc đã bị thu hồi.',
  ERR_HANDOFF_EXPIRED: 'Liên kết đã hết thời hạn 30 phút; hệ thống đã hoàn lại như ban đầu.',
  ERR_HANDOFF_INACTIVE: 'Liên kết không còn hiệu lực (đã xác thực, đã hết hạn hoặc đã bị khóa).',
  ERR_INTERNAL: 'Lỗi hệ thống nội bộ. Vui lòng thử lại.',
  ERR_RATE_LIMIT_SESSION: 'Phiên demo đã vượt giới hạn 40 yêu cầu AI / 10 phút.',
  ERR_RATE_LIMIT_IP: 'Mạng hiện tại đã vượt ngưỡng 250 yêu cầu AI / 10 phút.',
  ERR_RATE_LIMIT_FINQL: 'Bạn chạy quá nhiều lệnh tra cứu. Đợi một phút rồi chạy lại.',
  ERR_RATE_LIMIT_HANDOFF: 'Liên kết của khách bị thử quá nhiều lần. Đợi một phút rồi thử lại.',
  ERR_RATE_LIMIT_NEW_SESSION: 'Mạng này đã tạo quá nhiều phiên mới. Đợi một lúc rồi thử lại.',
  ERR_HANDOFF_PHASE2_FAILED: 'Các bước hoàn tất sau khi khách xác thực gặp sự cố và đã được hoàn lại.',
  ERR_EVIDENCE_PRESENT: 'Ticket đã có kết quả tra cứu hợp lệ nên không cần chạy lại.',
  ERR_EVIDENCE_QUERY_NOT_FAILED: 'Lần tra cứu gần nhất không bị lỗi nên không cần chạy lại.',
  ERR_RUN_NOT_RERUNNABLE: 'Ticket này không ở trạng thái cho phép chạy lại việc tra cứu.',
  ERR_EVIDENCE_QUERY_MISSING: 'Ticket chưa có lần tra cứu nào để chạy lại.',
  ERR_ESTATE_PHASE1_NOT_COMPLETED: 'Việc tạm khóa ví chưa hoàn tất nên chưa mở được bước chi trả thừa kế.',
  ERR_ESTATE_PHASE2_NOT_APPLICABLE: 'Chỉ ticket thừa kế mới có bước chi trả thừa kế.',
};

function titleFor(err: ApiError): string {
  if (isConnectivityError(err)) return 'Mất kết nối máy chủ';
  if (err.code === CLIENT_ERROR_CODE) return 'Lỗi trên trình duyệt';
  switch (err.status) {
    case 400:
      return 'Yêu cầu không hợp lệ';
    case 401:
      return 'Xác thực thất bại';
    case 403:
      return 'Vai trò hiện tại không được phép';
    case 404:
      return 'Không tìm thấy dữ liệu';
    case 409:
      return 'Không thể thực hiện thao tác';
    case 410:
      return 'Đã hết hạn';
    case 413:
      return 'Dữ liệu quá lớn';
    case 429:
      return 'Bạn thao tác quá nhanh…';
    case 503:
      return 'Hệ thống đang quá tải';
    default:
      return err.status >= 500 ? 'Lỗi máy chủ' : 'Yêu cầu thất bại';
  }
}

export interface ApiErrorText {
  title: string;
  message: string;
}

/** Vietnamese title + message for toasts and inline error boxes. */
export function describeApiError(err: ApiError): ApiErrorText {
  const base = CODE_MESSAGES[err.code] ?? err.message;
  let message = base;
  if (err.status === 429) {
    const wait = err.retryAfterSeconds ? `${err.retryAfterSeconds} giây` : 'ít phút';
    message = `${base} Vui lòng đợi ${wait} rồi thử lại.`;
  } else if (err.status === 503 && !CODE_MESSAGES[err.code]) {
    message = err.message || 'Máy chủ tạm thời không phục vụ được. Vui lòng thử lại sau ít phút.';
  } else if (err.status === 403) {
    const action = deniedActionOf(err);
    message = action ? `${err.message} (Quyền cần có: ${PERMISSION_MATRIX[action].label}.)` : err.message;
  }
  if (err.status >= 500 && err.requestId) message = `${message} (Mã yêu cầu: ${err.requestId})`;
  return { title: titleFor(err), message };
}

/** Toast for an API error; `context` names the action that failed (e.g. "Không tải được ticket"). */
export function notifyApiError(err: ApiError, context?: string, tone: ToastTone = 'error'): void {
  const text = describeApiError(err);
  pushToast({
    tone: err.status === 429 ? 'warning' : tone,
    title: context && !isTransportError(err) ? context : text.title,
    message: context && isTransportError(err) ? `${context}: ${text.message}` : text.message,
    code: err.code,
  });
}
