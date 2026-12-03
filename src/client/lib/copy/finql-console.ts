/**
 * Words of the FinQL Console result area: what shows while a command runs, while Nova Lite explains the result, and the
 * buttons under the explanation. Pure strings: no React, no DOM. "Nova Lite", "FinQL Console", "Tasks & Audit log" and
 * "ticket" stay as they are (plan 05, section 2).
 */

export const CONSOLE_COPY = {
  idleHint: 'Kết quả của lệnh sẽ hiện ở đây. Bấm “Chạy lệnh” hoặc một nút thử ở trên.',
  running: 'Đang tra cứu…',
  explaining: 'Nova Lite đang giải thích kết quả…',
  explanationHeading: 'Kết quả nói gì',
  /** Under the text when no AI wrote it: a fixed sentence built from the result. */
  fixedNote: 'Bản tóm tắt tự động (không dùng AI)',
  explainFailedTitle: 'Chưa giải thích được kết quả',
  retryExplain: 'Giải thích lại',
  openTrace: 'Xem trong Tasks & Audit log',
} as const;
