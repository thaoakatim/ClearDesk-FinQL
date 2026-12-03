import type { VisionOcrFields } from '@shared/types';

/**
 * Editable copy of OCR fields (O8). Inputs hold strings; `toFields` normalizes them into the
 * VisionConfirmRequest shape. Validation mirrors the contract comments; the server re-validates.
 */

export interface HeirDraft {
  key: string;
  fullName: string;
  nationalId: string;
  sharePercent: string;
}

export type OcrDraft =
  | { target: 'PB2_BILL'; txnId: string; claimedAmount: string }
  | {
      target: 'PB4_DEATH_CERT';
      subjectRef: string;
      deathDate: string;
      fullName: string;
      dateOfBirth: string;
      nationalId: string;
      hometown: string;
      placeOfDeath: string;
    }
  | { target: 'PB4_NOTARIZED'; subjectRef: string; noticeStartDate: string; notarizedDate: string; heirs: HeirDraft[] };

export interface DraftCheck {
  /** Field key → Vietnamese error; any entry disables the confirm button. */
  errors: Record<string, string>;
  /** Non-blocking hints (the policy engine decides). */
  warnings: string[];
  /** Masked values ('*') that were edited or are not heir CCCDs: they block the confirmation. */
  maskedCount: number;
  /**
   * Heir CCCDs left exactly as Mask-on-Read showed them (e.g. 079******201). Allowed: the server
   * swaps in the id it read from the image, so Tier 1 confirms without seeing the raw CCCD.
   */
  keptMaskedCount: number;
}

const TXN_ID_PATTERN = /^TXN-[A-Z0-9-]{3,60}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const NATIONAL_ID_PATTERN = /^(\d{9}|\d{12})$/;

let heirSeq = 0;
export function newHeirKey(): string {
  heirSeq += 1;
  return `heir-${heirSeq}`;
}

export function emptyHeir(): HeirDraft {
  return { key: newHeirKey(), fullName: '', nationalId: '', sharePercent: '' };
}

export function toDraft(fields: VisionOcrFields): OcrDraft {
  switch (fields.target) {
    case 'PB2_BILL':
      return {
        target: 'PB2_BILL',
        txnId: fields.txnId,
        claimedAmount: fields.claimedAmountVnd === null ? '' : String(fields.claimedAmountVnd),
      };
    case 'PB4_DEATH_CERT':
      return {
        target: 'PB4_DEATH_CERT',
        subjectRef: fields.subjectRef,
        deathDate: fields.deathDate,
        fullName: fields.fullName ?? '',
        dateOfBirth: fields.dateOfBirth ?? '',
        nationalId: fields.nationalId ?? '',
        hometown: fields.hometown ?? '',
        placeOfDeath: fields.placeOfDeath ?? '',
      };
    case 'PB4_NOTARIZED':
      return {
        target: 'PB4_NOTARIZED',
        subjectRef: fields.subjectRef,
        noticeStartDate: fields.noticeStartDate,
        notarizedDate: fields.notarizedDate,
        heirs:
          fields.heirs.length > 0
            ? fields.heirs.map((h) => ({
                key: newHeirKey(),
                fullName: h.fullName,
                nationalId: h.nationalId,
                sharePercent: Number.isFinite(h.sharePercent) ? String(h.sharePercent) : '',
              }))
            : [emptyHeir()],
      };
  }
}

function isValidDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** "500.000", "500,000", "500000đ" → 500000; null when empty; NaN when not a whole number. */
export function parseVndInput(value: string): number | null {
  const cleaned = value.replace(/[.,\s_]/g, '').replace(/đ$/i, '');
  if (cleaned === '') return null;
  return /^\d+$/.test(cleaned) ? Number(cleaned) : Number.NaN;
}

function parseShare(value: string): number {
  const normalized = value.trim().replace(',', '.');
  return normalized === '' ? Number.NaN : Number(normalized);
}

const MASKED_MESSAGE = 'Giá trị đang bị che — hãy nhập lại giá trị đầy đủ từ giấy tờ gốc.';
const EDITED_MASK_MESSAGE =
  'CCCD đang bị che đã bị sửa dở — giữ nguyên giá trị che hoặc nhập lại đầy đủ 9 / 12 chữ số từ giấy tờ gốc.';

/** Masked heir CCCDs exactly as the server returned them (only these may be sent back unchanged). */
function maskedHeirIds(original: VisionOcrFields | undefined): Set<string> {
  if (original?.target !== 'PB4_NOTARIZED') return new Set();
  return new Set(original.heirs.map((h) => h.nationalId.trim()).filter((id) => id.includes('*')));
}

export function checkDraft(draft: OcrDraft, ticketSubjectRef: string, original?: VisionOcrFields): DraftCheck {
  const errors: Record<string, string> = {};
  const warnings: string[] = [];
  let maskedCount = 0;
  let keptMaskedCount = 0;
  const keptMaskedAllowed = maskedHeirIds(original);

  const requireUnmasked = (key: string, value: string): boolean => {
    if (!value.includes('*')) return true;
    maskedCount += 1;
    errors[key] = MASKED_MESSAGE;
    return false;
  };
  /** Heir CCCD: full 9/12 digits, or the untouched masked value the server can restore. */
  const checkNationalId = (key: string, value: string) => {
    const trimmed = value.trim();
    if (trimmed.includes('*')) {
      if (keptMaskedAllowed.has(trimmed)) {
        keptMaskedCount += 1;
      } else {
        maskedCount += 1;
        errors[key] = EDITED_MASK_MESSAGE;
      }
      return;
    }
    if (!NATIONAL_ID_PATTERN.test(trimmed)) errors[key] = 'CCCD 12 số hoặc CMND 9 số, chỉ gồm chữ số.';
  };
  const requireDate = (key: string, value: string, label: string) => {
    if (!requireUnmasked(key, value)) return;
    if (!isValidDate(value.trim())) errors[key] = `${label} phải là ngày hợp lệ dạng YYYY-MM-DD.`;
  };
  const requireSubject = (value: string) => {
    if (!requireUnmasked('subjectRef', value)) return;
    const trimmed = value.trim();
    if (!trimmed) {
      errors.subjectRef = 'Nhập mã hồ sơ người mất (ví dụ mã CIF trên giấy tờ).';
    } else if (trimmed !== ticketSubjectRef) {
      warnings.push(
        `Mã hồ sơ "${trimmed}" khác mã của ticket (${ticketSubjectRef}); hệ thống sẽ từ chối khi xác nhận.`,
      );
    }
  };

  switch (draft.target) {
    case 'PB2_BILL': {
      if (requireUnmasked('txnId', draft.txnId) && !TXN_ID_PATTERN.test(draft.txnId.trim().toUpperCase())) {
        errors.txnId = 'Mã giao dịch phải có dạng TXN-XXXX (chữ in hoa, số, dấu "-"; 3–60 ký tự sau "TXN-").';
      }
      const amount = parseVndInput(draft.claimedAmount);
      if (amount !== null && Number.isNaN(amount)) errors.claimedAmount = 'Số tiền phải là số nguyên VND (ví dụ 500000).';
      break;
    }
    case 'PB4_DEATH_CERT':
      requireSubject(draft.subjectRef);
      requireDate('deathDate', draft.deathDate, 'Ngày mất');
      if (draft.dateOfBirth.trim() !== '') requireDate('dateOfBirth', draft.dateOfBirth, 'Ngày sinh');
      if (draft.nationalId.trim() !== '') {
        const nid = draft.nationalId.trim();
        const origNid = original?.target === 'PB4_DEATH_CERT' ? (original.nationalId ?? '').trim() : '';
        if (nid.includes('*')) {
          if (nid === origNid && origNid !== '') {
            keptMaskedCount += 1;
          } else {
            maskedCount += 1;
            errors.nationalId = EDITED_MASK_MESSAGE;
          }
        } else if (!NATIONAL_ID_PATTERN.test(nid)) {
          errors.nationalId = 'CCCD 12 số hoặc CMND 9 số, chỉ gồm chữ số.';
        }
      }
      break;
    case 'PB4_NOTARIZED': {
      requireSubject(draft.subjectRef);
      requireDate('noticeStartDate', draft.noticeStartDate, 'Ngày bắt đầu niêm yết');
      requireDate('notarizedDate', draft.notarizedDate, 'Ngày công chứng');
      if (draft.heirs.length === 0) errors.heirs = 'Cần ít nhất 1 người thừa kế.';
      let total = 0;
      draft.heirs.forEach((heir, i) => {
        if (requireUnmasked(`heirs.${i}.fullName`, heir.fullName) && !heir.fullName.trim()) {
          errors[`heirs.${i}.fullName`] = 'Nhập họ tên người thừa kế.';
        }
        checkNationalId(`heirs.${i}.nationalId`, heir.nationalId);
        const share = parseShare(heir.sharePercent);
        if (!Number.isFinite(share) || share <= 0 || share > 100) {
          errors[`heirs.${i}.sharePercent`] = 'Tỷ lệ từ 0 đến 100 (%).';
        } else {
          total += share;
        }
      });
      if (draft.heirs.length > 0 && Math.abs(total - 100) > 0.001) {
        warnings.push(
          `Tổng tỷ lệ hưởng là ${total.toLocaleString('vi-VN')}% (khác 100%): quy định chia thừa kế sẽ chặn khi xét duyệt.`,
        );
      }
      break;
    }
  }
  return { errors, warnings, maskedCount, keptMaskedCount };
}

/** Normalized request fields; call only when `checkDraft` returned no errors. */
export function toFields(draft: OcrDraft): VisionOcrFields {
  switch (draft.target) {
    case 'PB2_BILL': {
      const amount = parseVndInput(draft.claimedAmount);
      return {
        target: 'PB2_BILL',
        txnId: draft.txnId.trim().toUpperCase(),
        claimedAmountVnd: amount === null || Number.isNaN(amount) ? null : amount,
      };
    }
    case 'PB4_DEATH_CERT':
      return {
        target: 'PB4_DEATH_CERT',
        subjectRef: draft.subjectRef.trim(),
        deathDate: draft.deathDate.trim(),
        ...(draft.fullName.trim() ? { fullName: draft.fullName.trim() } : {}),
        ...(draft.dateOfBirth.trim() ? { dateOfBirth: draft.dateOfBirth.trim() } : {}),
        ...(draft.nationalId.trim() ? { nationalId: draft.nationalId.trim() } : {}),
        ...(draft.hometown.trim() ? { hometown: draft.hometown.trim() } : {}),
        ...(draft.placeOfDeath.trim() ? { placeOfDeath: draft.placeOfDeath.trim() } : {}),
      };
    case 'PB4_NOTARIZED':
      return {
        target: 'PB4_NOTARIZED',
        subjectRef: draft.subjectRef.trim(),
        noticeStartDate: draft.noticeStartDate.trim(),
        notarizedDate: draft.notarizedDate.trim(),
        heirs: draft.heirs.map((h) => ({
          fullName: h.fullName.trim(),
          nationalId: h.nationalId.trim(),
          sharePercent: parseShare(h.sharePercent),
        })),
      };
  }
}
