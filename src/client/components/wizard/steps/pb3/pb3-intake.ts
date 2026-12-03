/**
 * Pure helpers for PB3 step 1 ("Tiếp nhận báo lừa đảo"). No React/DOM imports so unit tests can load it cleanly.
 */

export type IntakeChannel = 'HOTLINE' | 'COUNTER_ESTATE' | 'MERCHANT_PORTAL';

export interface IntakeDraft {
  channel: IntakeChannel;
  accountId: string;
  amountVndText: string;
  occurredAt: string;
  scamType: string;
  description: string;
}

export const SCAM_TYPE_OPTIONS: readonly string[] = [
  'Giả danh công an / cơ quan chức năng',
  'Mạo danh nhân viên ngân hàng / ví MoMo',
  'Lừa đảo chuyển tiền qua đường link lạ',
  'Chiếm đoạt OTP / thiết bị từ xa',
  'Khác',
];

export const INTAKE_CHANNEL_LABELS: Readonly<Record<IntakeChannel, string>> = {
  HOTLINE: 'Tổng đài hotline',
  COUNTER_ESTATE: 'Tiếp nhận tại quầy',
  MERCHANT_PORTAL: 'Cổng đối tác / cửa hàng',
};

export function createDefaultIntakeDraft(): IntakeDraft {
  return {
    channel: 'HOTLINE',
    accountId: '',
    amountVndText: '',
    occurredAt: '',
    scamType: SCAM_TYPE_OPTIONS[0],
    description: '',
  };
}

/** True when text contains >= 9 consecutive digits (CCCD / phone) that should be flagged to the clerk. */
export function hasLongDigits(text: string): boolean {
  return /\d{9,}/.test(text);
}

/** Formats raw VND digits like "15000000" -> "15.000.000đ". Returns null if invalid/empty. */
export function formatIntakeAmount(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return null;
  const num = Number(digits);
  if (!Number.isFinite(num) || num <= 0) return null;
  return `${num.toLocaleString('vi-VN')}đ`;
}

/** Builds clean Vietnamese ticket title & description from the intake form. */
export function composeScamIntake(draft: IntakeDraft): { title: string; description: string } {
  const amount = formatIntakeAmount(draft.amountVndText);
  const scam = draft.scamType.trim() || 'Báo lừa đảo chuyển tiền';
  const title = amount ? `Báo lừa đảo (${amount}) · ${scam}` : `Báo lừa đảo · ${scam}`;

  const parts: string[] = [
    `Kênh tiếp nhận: ${INTAKE_CHANNEL_LABELS[draft.channel]}`,
    `Hình thức: ${scam}`,
  ];
  if (amount) parts.push(`Số tiền báo mất: ${amount}`);
  if (draft.occurredAt.trim()) parts.push(`Thời điểm phát sinh: ${draft.occurredAt.trim()}`);
  parts.push(`Diễn biến: ${draft.description.trim()}`);

  return { title, description: parts.join('\n') };
}

export function validateIntakeDraft(draft: IntakeDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!draft.accountId.trim()) {
    errors.accountId = 'Vui lòng chọn ví nạn nhân cần truy vết.';
  }
  if (draft.description.trim().length < 10) {
    errors.description = 'Nhập mô tả sự việc tối thiểu 10 ký tự.';
  }
  return errors;
}
