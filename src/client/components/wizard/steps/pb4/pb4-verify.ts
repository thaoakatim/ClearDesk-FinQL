/**
 * Pure 7-field death-certificate verification logic for PB4 step 1.
 */

export type VerifyRowKey =
  | 'fullName'
  | 'dateOfBirth'
  | 'nationalId'
  | 'hometown'
  | 'deathDate'
  | 'placeOfDeath'
  | 'subjectRef';

export interface DeathCertDraftInput {
  subjectRef: string;
  deathDate: string;
  fullName: string;
  dateOfBirth: string;
  nationalId: string;
  hometown: string;
  placeOfDeath: string;
}

export interface EstateSubjectRef {
  cifId: string;
  fullName: string;
  nationalId: string;
}

export interface VerificationRow {
  key: VerifyRowKey;
  label: string;
  value: string;
  /** Subject profile value for comparison (only fullName & nationalId). */
  subjectValue: string | null;
  /** null = not compared, true = matched, false = mismatched. */
  match: boolean | null;
  inputType: 'text' | 'date';
  required: boolean;
}

export function normalizeNameForCompare(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function compareFullName(ocrName: string, subjectName: string | null | undefined): boolean | null {
  if (!subjectName || !subjectName.trim() || !ocrName.trim()) return null;
  return normalizeNameForCompare(ocrName) === normalizeNameForCompare(subjectName);
}

/** Compares two CCCD/CMND values, supporting masked forms like "079******001". */
export function compareNationalId(ocrId: string, subjectId: string | null | undefined): boolean | null {
  const a = ocrId.replace(/\s+/g, '').trim();
  const b = (subjectId ?? '').replace(/\s+/g, '').trim();
  if (!a || !b) return null;
  if (!a.includes('*') && !b.includes('*')) return a === b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '*' || b[i] === '*') continue;
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function buildVerificationRows(
  draft: DeathCertDraftInput,
  subject: EstateSubjectRef | null | undefined,
): VerificationRow[] {
  return [
    {
      key: 'fullName',
      label: 'Họ tên người mất',
      value: draft.fullName,
      subjectValue: subject?.fullName ?? null,
      match: compareFullName(draft.fullName, subject?.fullName),
      inputType: 'text',
      required: true,
    },
    {
      key: 'dateOfBirth',
      label: 'Ngày sinh',
      value: draft.dateOfBirth,
      subjectValue: null,
      match: null,
      inputType: 'date',
      required: false,
    },
    {
      key: 'nationalId',
      label: 'Số CCCD / CMND',
      value: draft.nationalId,
      subjectValue: subject?.nationalId ?? null,
      match: compareNationalId(draft.nationalId, subject?.nationalId),
      inputType: 'text',
      required: true,
    },
    {
      key: 'hometown',
      label: 'Quê quán',
      value: draft.hometown,
      subjectValue: null,
      match: null,
      inputType: 'text',
      required: false,
    },
    {
      key: 'deathDate',
      label: 'Ngày mất',
      value: draft.deathDate,
      subjectValue: null,
      match: null,
      inputType: 'date',
      required: true,
    },
    {
      key: 'placeOfDeath',
      label: 'Nơi mất',
      value: draft.placeOfDeath,
      subjectValue: null,
      match: null,
      inputType: 'text',
      required: false,
    },
    {
      key: 'subjectRef',
      label: 'Mã hồ sơ khách hàng',
      value: draft.subjectRef,
      subjectValue: subject?.cifId ?? null,
      match: subject?.cifId ? draft.subjectRef.trim().toUpperCase() === subject.cifId.trim().toUpperCase() : null,
      inputType: 'text',
      required: true,
    },
  ];
}

export function createInitialChecked(): Record<VerifyRowKey, boolean> {
  return {
    fullName: false,
    dateOfBirth: false,
    nationalId: false,
    hometown: false,
    deathDate: false,
    placeOfDeath: false,
    subjectRef: false,
  };
}

export function allVerified(
  checked: Readonly<Record<VerifyRowKey, boolean>>,
  rows: readonly VerificationRow[],
): boolean {
  return rows.every((row) => {
    if (!checked[row.key]) return false;
    if (row.required && !row.value.trim()) return false;
    if (row.match === false) return false;
    return true;
  });
}
