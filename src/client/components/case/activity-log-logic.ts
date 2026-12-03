import type { AuditLog, AuditVerifyResponse } from '@shared/types';
// Relative on purpose: this module is pure and is loaded by the unit tests, whose tsconfig has no `@client/*` path.
import type { StatusTone } from '../../lib/copy/status-labels';

/**
 * Pure rules of the Audit log block (`ActivityLog.tsx`): is the log intact, which rows are shown, how a row's
 * technical codes are written. Unit-tested in tests/client-progress-activity.test.ts.
 */

/* ------------------------------------------------------------------ integrity chip */

export type AuditIntegrity = 'EMPTY' | 'INTACT' | 'MISSING_SEAL' | 'BROKEN';

export interface IntegrityView {
  state: AuditIntegrity;
  /** Text of the chip. Empty when there is no row to judge. */
  chip: string;
  tone: StatusTone;
  /** One sentence that explains the chip. */
  sentence: string;
}

export const AUDIT_LOG_LABEL = 'Audit log';

const INTEGRITY_VIEWS: Readonly<Record<AuditIntegrity, IntegrityView>> = {
  EMPTY: {
    state: 'EMPTY',
    chip: '',
    tone: 'neutral',
    sentence: 'Ticket này chưa có dòng Audit log nào.',
  },
  INTACT: {
    state: 'INTACT',
    chip: 'Audit log toàn vẹn',
    tone: 'success',
    sentence: 'Mỗi dòng được niêm phong với dòng trước nên không ai sửa được mà không để lại dấu vết.',
  },
  BROKEN: {
    state: 'BROKEN',
    chip: 'Audit log bị sửa',
    tone: 'danger',
    sentence:
      'Máy chủ kiểm tra lại và phát hiện ít nhất một dòng của phiên làm việc đã bị sửa hoặc xóa. Hãy báo bộ phận kỹ thuật ngay.',
  },
  MISSING_SEAL: {
    state: 'MISSING_SEAL',
    chip: 'Có dòng thiếu dấu xác thực',
    tone: 'warning',
    sentence: 'Có dòng chưa có dấu xác thực nên chưa thể bảo đảm dòng đó không bị sửa. Hãy báo bộ phận kỹ thuật.',
  },
};

/**
 * The log is intact when every row carries its own seal (`entry_hash`) and the seal of the row before it
 * (`prev_hash`). The chain is kept per session, so the row before a row of this ticket may belong to another ticket:
 * a row whose `prev_hash` does not match the row above it in this list is still intact. This is the same rule as
 * `summarizeAuditChain` (wizard/steps/pb1/pb1-rules.ts) and `summarizeChain` (pb3/pb3-logic.ts), and a display check
 * only: the server computes the seals.
 */
export function auditIntegrity(logs: readonly AuditLog[]): AuditIntegrity {
  if (logs.length === 0) return 'EMPTY';
  return logs.every((log) => Boolean(log.entry_hash) && Boolean(log.prev_hash)) ? 'INTACT' : 'MISSING_SEAL';
}

/**
 * The chip of the Audit log. The server's own check of the whole chain (`serverVerdict`, from GET /api/audit/verify)
 * wins over the local check of the seals when it is available: it recomputes every row, the local check only looks
 * that each row has its seals. A log with no row has nothing to judge.
 */
export function describeIntegrity(logs: readonly AuditLog[], serverVerdict?: AuditVerifyResponse | null): IntegrityView {
  const local = auditIntegrity(logs);
  if (local === 'EMPTY' || !serverVerdict) return INTEGRITY_VIEWS[local];
  if (!serverVerdict.valid) return INTEGRITY_VIEWS.BROKEN;
  return {
    ...INTEGRITY_VIEWS.INTACT,
    sentence: `Máy chủ đã kiểm tra lại cả ${serverVerdict.count} dòng của phiên làm việc và không có dòng nào bị sửa. Mỗi dòng được niêm phong với dòng trước nên không ai sửa được mà không để lại dấu vết.`,
  };
}

/* ------------------------------------------------------------------ which rows are shown */

export interface AuditRowsView {
  /** The rows to draw, oldest first. */
  rows: readonly AuditLog[];
  /** Rows left out because only the newest `limit` are shown. */
  hiddenCount: number;
  /** `limit` is set and the log is longer: the person can switch between the newest rows and all of them. */
  collapsible: boolean;
}

/**
 * `logs` arrive oldest first. With a `limit` the newest `limit` rows are shown until the person asks for the earlier
 * ones (`expanded`). No limit, a limit of 0 or less, or a log that is not longer than the limit shows every row.
 */
export function visibleAuditRows(logs: readonly AuditLog[], limit: number | undefined, expanded: boolean): AuditRowsView {
  const keep = limit !== undefined && Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : null;
  if (keep === null || logs.length <= keep) return { rows: logs, hiddenCount: 0, collapsible: false };
  if (expanded) return { rows: logs, hiddenCount: 0, collapsible: true };
  return { rows: logs.slice(logs.length - keep), hiddenCount: logs.length - keep, collapsible: true };
}

/* ------------------------------------------------------------------ technical codes of a row */

/** Length of the seal prefix shown with "Xem mã kiểm toán". */
export const SEAL_PREFIX_LENGTH = 8;

/** First 8 characters of a row's seal (`entry_hash`), or a dash when the row has none. */
export function sealPrefix(entryHash: string | null | undefined): string {
  return entryHash ? entryHash.slice(0, SEAL_PREFIX_LENGTH) : '—';
}

/** The earlier rows button: "Xem 4 dòng trước đó". */
export function olderRowsText(hiddenCount: number): string {
  return `Xem ${hiddenCount} dòng trước đó`;
}
