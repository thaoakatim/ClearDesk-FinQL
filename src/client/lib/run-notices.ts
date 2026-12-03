import type { RunDetailResponse, TaskStatus } from '@shared/types';

/**
 * Pure rules of the two notices the wizard shows above any step (`wizard/RunNotices.tsx`):
 * - a run that rolled back and the new attempt the server opened for the same ticket (`retry_of_run_id`);
 * - an evidence query that failed for good and can be run again.
 * No React, no DOM, so tests/client-run-notices.test.ts covers every case.
 */

export interface RunLink {
  label: string;
  runId: string;
}

export interface RetryNotice {
  title: string;
  body: string;
  /** Go to the new attempt (only on a rolled-back run that has one). */
  open: RunLink | null;
  /** Go back to the attempt that stopped (only on a new attempt). */
  previous: RunLink | null;
}

export const OPEN_RETRY_LABEL = 'Mở lần thử mới';
export const SEE_PREVIOUS_LABEL = 'Xem lần trước';

/**
 * A run that rolled back is final: every step was undone and the decision cannot be signed again. The server opens a
 * new run for the same ticket (`retryRun`); this tells the person where it is. A new attempt tells where the one before
 * it is. Null for any other run.
 */
export function retryNotice(detail: RunDetailResponse): RetryNotice | null {
  const rolledBack = detail.run.status === 'ROLLED_BACK';
  const previousId = detail.run.retry_of_run_id ?? null;
  if (!rolledBack && previousId === null) return null;

  const retryRun = rolledBack ? (detail.retryRun ?? null) : null;
  const previous: RunLink | null = previousId === null ? null : { label: SEE_PREVIOUS_LABEL, runId: previousId };

  if (!rolledBack) {
    return {
      title: 'Đây là lần thử mới',
      body: 'Lần xử lý trước của ticket này đã dừng và được hoàn lại. Hãy xem lại kết quả tra cứu và ký duyệt lại từ đầu.',
      open: null,
      previous,
    };
  }
  return {
    title: 'Lần xử lý này đã dừng',
    body: retryRun
      ? 'Các bước đã làm được hoàn lại và không ký duyệt lại được. Hệ thống đã mở sẵn lần thử mới cho cùng ticket.'
      : 'Các bước đã làm được hoàn lại và không ký duyệt lại được. Ticket này chưa có lần thử mới.',
    open: retryRun ? { label: OPEN_RETRY_LABEL, runId: retryRun.run_id } : null,
    previous,
  };
}

export interface EvidenceRerunNotice {
  title: string;
  body: string;
  actionLabel: string;
}

export const RERUN_EVIDENCE_LABEL = 'Chạy lại tra cứu';

/** The evidence query failed after every retry and no valid result exists: offer to run it again. */
export function evidenceRerunNotice(detail: RunDetailResponse): EvidenceRerunNotice | null {
  if (detail.evidenceRerunAvailable !== true) return null;
  return {
    title: 'Tra cứu dữ liệu bị lỗi',
    body: 'Việc tra cứu của ticket này đã lỗi sau nhiều lần thử nên chưa có kết quả để xét duyệt. Bạn có thể chạy lại.',
    actionLabel: RERUN_EVIDENCE_LABEL,
  };
}

/** Toast after a rerun was accepted: the route waits up to 3 seconds for the new task. */
export function rerunResultMessage(status: TaskStatus): { title: string; message: string } {
  if (status === 'SUCCEEDED') {
    return { title: 'Đã chạy lại tra cứu', message: 'Kết quả mới đã có. Hệ thống đang cập nhật phần xét duyệt.' };
  }
  if (status === 'FAILED_VALIDATION' || status === 'DEAD_LETTERED') {
    return { title: 'Tra cứu vẫn bị lỗi', message: 'Hãy thử lại sau ít phút. Nếu vẫn lỗi, báo bộ phận kỹ thuật.' };
  }
  return { title: 'Đã gửi yêu cầu chạy lại', message: 'Kết quả sẽ hiện trong giây lát.' };
}
