import { z } from 'zod';
import type {
  AiMode,
  NotarizedAgreementOcrFields,
  OcrMode,
  VisionOcrFields,
  VisionSampleCheck,
  VisionTarget,
} from '@shared/types';
import type { VisionSampleEntry } from '@server/ai/sample-registry';
import { maskNationalId } from '@server/finql/pii-masker';

/**
 * OCR output handling (O2, O5, O6, O10). Pure functions: no DB, no AI, no logging.
 * - Model output is untrusted data: every field goes through zod, strings are capped, anything
 *   invalid is blanked (an instruction printed in the image stays a plain string or is dropped).
 * - Confirmed fields (typed or corrected by staff) pass a strict per-target schema before they can
 *   reach FinQL or the policy engine.
 * Also used by scripts/verify-bedrock.mjs so the Bedrock check grades readings the way the app does.
 */

export const TXN_ID_PATTERN = /^TXN-[A-Z0-9-]{3,60}$/;
export const SUBJECT_REF_PATTERN = /^[A-Z0-9-]{3,40}$/;
const NATIONAL_ID_PATTERN = /^\d{9,12}$/;
export const MAX_OCR_HEIRS = 10;
export const MAX_OCR_NOTES_LENGTH = 200;
const MAX_NAME_LENGTH = 120;
/** Sanity cap for an amount read from a bill (1.000 tỷ đồng). */
const MAX_AMOUNT_VND = 1_000_000_000_000;

type Heir = NotarizedAgreementOcrFields['heirs'][number];

// -----------------------------------------------------------------------------
// Value helpers
// -----------------------------------------------------------------------------

/** A real calendar date written YYYY-MM-DD (2026-02-30 is not one). */
export function isRealIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (year < 1900 || year > 2100) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** YYYY-MM-DD, or the DD/MM/YYYY printed on Vietnamese documents, as a real YYYY-MM-DD date; else null. */
function toIsoDate(value: string): string | null {
  const v = value.trim();
  if (isRealIsoDate(v)) return v;
  const vn = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (!vn) return null;
  const iso = `${vn[3]}-${vn[2].padStart(2, '0')}-${vn[1].padStart(2, '0')}`;
  return isRealIsoDate(iso) ? iso : null;
}

/** NFC, control and invisible format characters removed (no bidi tricks in the UI), whitespace collapsed. */
function cleanText(value: string): string {
  return value
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "500.000đ", "500,000 VND" or "500000" → 500000; anything else → NaN. */
function parseVndText(value: string): number {
  const v = value.trim().replace(/\s*(vnđ|vnd|đ)$/i, '');
  if (/^\d+$/.test(v)) return Number(v);
  if (/^\d{1,3}([.,]\d{3})+$/.test(v)) return Number(v.replace(/[.,]/g, ''));
  return Number.NaN;
}

function sameText(a: string, b: string): boolean {
  return cleanText(a).toLocaleLowerCase('vi-VN') === cleanText(b).toLocaleLowerCase('vi-VN');
}

function sameCode(a: string, b: string): boolean {
  return a.trim().toUpperCase() === b.trim().toUpperCase();
}

// -----------------------------------------------------------------------------
// Model output → suggested fields
// -----------------------------------------------------------------------------

const ModelObjectSchema = z.record(z.unknown());

const ModelTxnIdSchema = z
  .string()
  .transform((s) => s.trim().toUpperCase())
  .pipe(z.string().regex(TXN_ID_PATTERN));
const ModelSubjectRefSchema = z
  .string()
  .transform((s) => s.trim().toUpperCase())
  .pipe(z.string().regex(SUBJECT_REF_PATTERN));
const ModelDateSchema = z.string().transform((s, ctx) => {
  const iso = toIsoDate(s);
  if (iso === null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'not a real date' });
    return z.NEVER;
  }
  return iso;
});
const ModelNationalIdSchema = z
  .string()
  .transform((s) => s.replace(/[\s.]/g, ''))
  .pipe(z.string().regex(NATIONAL_ID_PATTERN));
const ModelNameSchema = z
  .string()
  .transform((s) => cleanText(s).slice(0, MAX_NAME_LENGTH))
  .pipe(z.string().min(1));
const ModelVndSchema = z
  .union([z.number(), z.string().transform(parseVndText)])
  .pipe(z.number().int().min(0).max(MAX_AMOUNT_VND));
const ModelPercentSchema = z
  .union([z.number(), z.string().transform((s) => Number(s.trim().replace(/%$/, '').replace(',', '.')))])
  .pipe(z.number().finite().min(0).max(100));
const ModelScoreSchema = z
  .union([z.number(), z.string().transform((s) => Number(s.trim()))])
  .pipe(z.number().finite())
  .transform((n) => Math.min(100, Math.max(0, n)));
const ModelNotesSchema = z.string().transform((s) => cleanText(s).slice(0, MAX_OCR_NOTES_LENGTH));

/** Collects the names (never the values) of model fields that failed validation. */
class FieldReader {
  readonly rejected: string[] = [];

  read<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: unknown, field: string): T | null {
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return null;
    const parsed = schema.safeParse(value);
    if (parsed.success) return parsed.data;
    this.rejected.push(field);
    return null;
  }

  reject(field: string): void {
    this.rejected.push(field);
  }
}

export interface ModelReading {
  fields: VisionOcrFields;
  visualAnomalyScore: number | null;
  notes: string | null;
  /** False when nothing usable was read (PB2: no valid txnId); the reading is then discarded. */
  usable: boolean;
  /** Fields the model returned with an invalid value; the values themselves were dropped. */
  rejectedFields: string[];
}

export function emptyOcrFields(target: VisionTarget): VisionOcrFields {
  switch (target) {
    case 'PB2_BILL':
      return { target, txnId: '', claimedAmountVnd: null };
    case 'PB4_DEATH_CERT':
      return { target, subjectRef: '', deathDate: '' };
    case 'PB4_NOTARIZED':
      return { target, subjectRef: '', noticeStartDate: '', notarizedDate: '', heirs: [] };
  }
}

/** The model labelled the image as the other PB4 document (a death certificate sent as the agreement). */
function isOtherDocument(documentType: unknown, other: 'DEATH_CERTIFICATE' | 'NOTARIZED_HEIR_AGREEMENT'): boolean {
  return typeof documentType === 'string' && documentType.trim().toUpperCase() === other;
}

function readHeirs(value: unknown, reader: FieldReader): Heir[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    reader.reject('heirs');
    return [];
  }
  if (value.length > MAX_OCR_HEIRS) reader.reject('heirs');
  const heirs: Heir[] = [];
  value.slice(0, MAX_OCR_HEIRS).forEach((item, i) => {
    const entry = ModelObjectSchema.safeParse(item);
    if (!entry.success) {
      reader.reject(`heirs[${i}]`);
      return;
    }
    const fullName = reader.read(ModelNameSchema, entry.data.fullName, `heirs[${i}].fullName`) ?? '';
    const nationalId = reader.read(ModelNationalIdSchema, entry.data.nationalId, `heirs[${i}].nationalId`) ?? '';
    // A share that cannot be read becomes 0 for staff to fill in (the field is a number).
    const sharePercent = reader.read(ModelPercentSchema, entry.data.sharePercent, `heirs[${i}].sharePercent`) ?? 0;
    if (fullName === '' && nationalId === '' && sharePercent === 0) return;
    heirs.push({ fullName, nationalId, sharePercent });
  });
  return heirs;
}

/**
 * Validates one model answer for `target`. Accepts the analyzer field names (`extractedTxnId` for
 * bills) and the DD/MM/YYYY dates printed on Vietnamese documents; never guesses a missing value.
 */
export function normalizeModelOutput(target: VisionTarget, raw: unknown): ModelReading {
  const parsed = ModelObjectSchema.safeParse(raw);
  if (!parsed.success) {
    return { fields: emptyOcrFields(target), visualAnomalyScore: null, notes: null, usable: false, rejectedFields: ['output'] };
  }
  const out = parsed.data;
  const reader = new FieldReader();
  const visualAnomalyScore = reader.read(ModelScoreSchema, out.visualAnomalyScore, 'visualAnomalyScore');
  const notes = reader.read(ModelNotesSchema, out.notes, 'notes') || null;
  const result = (fields: VisionOcrFields, usable: boolean): ModelReading => ({
    fields,
    visualAnomalyScore,
    notes,
    usable,
    rejectedFields: reader.rejected,
  });

  switch (target) {
    case 'PB2_BILL': {
      const txnId = reader.read(ModelTxnIdSchema, out.extractedTxnId ?? out.txnId, 'txnId') ?? '';
      const claimedAmountVnd = reader.read(ModelVndSchema, out.claimedAmountVnd, 'claimedAmountVnd');
      return result({ target, txnId, claimedAmountVnd }, txnId !== '');
    }
    case 'PB4_DEATH_CERT': {
      const wrongDocument = isOtherDocument(out.documentType, 'NOTARIZED_HEIR_AGREEMENT');
      if (wrongDocument) reader.reject('documentType');
      const subjectRef = reader.read(ModelSubjectRefSchema, out.subjectRef, 'subjectRef') ?? '';
      const deathDate = reader.read(ModelDateSchema, out.deathDate, 'deathDate') ?? '';
      const fullName = reader.read(ModelNameSchema, out.fullName, 'fullName') ?? undefined;
      const dateOfBirth = reader.read(ModelDateSchema, out.dateOfBirth, 'dateOfBirth') ?? undefined;
      const nationalId = reader.read(ModelNationalIdSchema, out.nationalId, 'nationalId') ?? undefined;
      const hometown = reader.read(ModelNameSchema, out.hometown, 'hometown') ?? undefined;
      const placeOfDeath = reader.read(ModelNameSchema, out.placeOfDeath, 'placeOfDeath') ?? undefined;
      return result(
        {
          target,
          subjectRef,
          deathDate,
          ...(fullName ? { fullName } : {}),
          ...(dateOfBirth ? { dateOfBirth } : {}),
          ...(nationalId ? { nationalId } : {}),
          ...(hometown ? { hometown } : {}),
          ...(placeOfDeath ? { placeOfDeath } : {}),
        },
        !wrongDocument && (subjectRef !== '' || deathDate !== ''),
      );
    }
    case 'PB4_NOTARIZED': {
      const wrongDocument = isOtherDocument(out.documentType, 'DEATH_CERTIFICATE');
      if (wrongDocument) reader.reject('documentType');
      const subjectRef = reader.read(ModelSubjectRefSchema, out.subjectRef, 'subjectRef') ?? '';
      const noticeStartDate = reader.read(ModelDateSchema, out.noticeStartDate, 'noticeStartDate') ?? '';
      const notarizedDate = reader.read(ModelDateSchema, out.notarizedDate, 'notarizedDate') ?? '';
      const heirs = readHeirs(out.heirs, reader);
      const readSomething = subjectRef !== '' || noticeStartDate !== '' || notarizedDate !== '' || heirs.length > 0;
      return result({ target, subjectRef, noticeStartDate, notarizedDate, heirs }, !wrongDocument && readSomething);
    }
  }
}

// -----------------------------------------------------------------------------
// Ground truth comparison (registered samples read by a real model)
// -----------------------------------------------------------------------------

export interface GroundTruthComparison {
  /** Every field compared, e.g. ['txnId', 'claimedAmountVnd'] or 'heirs[0].nationalId'. */
  compared: string[];
  mismatched: string[];
}

export function compareWithGroundTruth(read: VisionOcrFields, truth: VisionOcrFields): GroundTruthComparison {
  const compared: string[] = [];
  const mismatched: string[] = [];
  const check = (field: string, same: boolean) => {
    compared.push(field);
    if (!same) mismatched.push(field);
  };

  switch (truth.target) {
    case 'PB2_BILL': {
      const r = read.target === 'PB2_BILL' ? read : null;
      check('txnId', r !== null && sameCode(r.txnId, truth.txnId));
      check('claimedAmountVnd', r !== null && r.claimedAmountVnd === truth.claimedAmountVnd);
      break;
    }
    case 'PB4_DEATH_CERT': {
      const r = read.target === 'PB4_DEATH_CERT' ? read : null;
      check('subjectRef', r !== null && sameCode(r.subjectRef, truth.subjectRef));
      check('deathDate', r !== null && r.deathDate === truth.deathDate);
      if (truth.fullName) check('fullName', r !== null && typeof r.fullName === 'string' && sameText(r.fullName, truth.fullName));
      if (truth.dateOfBirth) check('dateOfBirth', r !== null && r.dateOfBirth === truth.dateOfBirth);
      if (truth.nationalId) check('nationalId', r !== null && r.nationalId === truth.nationalId);
      if (truth.hometown) check('hometown', r !== null && typeof r.hometown === 'string' && sameText(r.hometown, truth.hometown));
      if (truth.placeOfDeath) check('placeOfDeath', r !== null && typeof r.placeOfDeath === 'string' && sameText(r.placeOfDeath, truth.placeOfDeath));
      break;
    }
    case 'PB4_NOTARIZED': {
      const r = read.target === 'PB4_NOTARIZED' ? read : null;
      check('subjectRef', r !== null && sameCode(r.subjectRef, truth.subjectRef));
      check('noticeStartDate', r !== null && r.noticeStartDate === truth.noticeStartDate);
      check('notarizedDate', r !== null && r.notarizedDate === truth.notarizedDate);
      const heirs = r?.heirs ?? [];
      truth.heirs.forEach((expected, i) => {
        const got = heirs[i];
        check(`heirs[${i}].fullName`, got !== undefined && sameText(got.fullName, expected.fullName));
        check(`heirs[${i}].nationalId`, got !== undefined && got.nationalId === expected.nationalId);
        check(`heirs[${i}].sharePercent`, got !== undefined && Math.abs(got.sharePercent - expected.sharePercent) < 1e-9);
      });
      if (heirs.length > truth.heirs.length) check('heirs.length', false);
      break;
    }
  }
  return { compared, mismatched };
}

export function toSampleCheck(comparison: GroundTruthComparison): VisionSampleCheck {
  return { matchesGroundTruth: comparison.mismatched.length === 0, mismatchedFields: [...comparison.mismatched] };
}

// -----------------------------------------------------------------------------
// O6: what the analyze route shows
// -----------------------------------------------------------------------------

export interface OcrOutcome {
  ocrMode: OcrMode;
  /** Provider that produced `fields` ('fallback' for SAMPLE_CANNED and MANUAL_ENTRY). */
  aiMode: AiMode;
  fields: VisionOcrFields;
  visualAnomalyScore: number | null;
  notes: string | null;
  sampleCheck: VisionSampleCheck | null;
  rejectedFields: string[];
}

export interface OcrOutcomeInput {
  target: VisionTarget;
  /** Registered sample, or null for an uploaded image. */
  sample: VisionSampleEntry | null;
  /** Provider that answered the AI router call. */
  answeredBy: AiMode;
  /** The provider's answer (untrusted). */
  raw: unknown;
}

function cannedSample(sample: VisionSampleEntry, sampleCheck: VisionSampleCheck | null, rejectedFields: string[]): OcrOutcome {
  return {
    ocrMode: 'SAMPLE_CANNED',
    aiMode: 'fallback',
    fields: structuredClone(sample.groundTruth),
    visualAnomalyScore: sample.visualAnomalyScore,
    notes: sample.notes,
    sampleCheck,
    rejectedFields,
  };
}

function manualEntry(target: VisionTarget, rejectedFields: string[]): OcrOutcome {
  return {
    ocrMode: 'MANUAL_ENTRY',
    aiMode: 'fallback',
    fields: emptyOcrFields(target),
    visualAnomalyScore: null,
    notes: null,
    sampleCheck: null,
    rejectedFields,
  };
}

/**
 * (a) fallback + sample → the registry ground truth (SAMPLE_CANNED);
 * (b) fallback + upload → an empty manual-entry form: the fallback reads no pixels, so its canned
 *     answer is never shown as if it had been read from the user's image;
 * (c) a real provider → its validated reading (MODEL), compared with the ground truth for a sample.
 *     An unusable reading falls back to (a) or (b).
 */
export function decideOcrOutcome(input: OcrOutcomeInput): OcrOutcome {
  const { target, sample } = input;
  if (input.answeredBy === 'fallback') {
    return sample ? cannedSample(sample, null, []) : manualEntry(target, []);
  }
  const reading = normalizeModelOutput(target, input.raw);
  const sampleCheck = sample ? toSampleCheck(compareWithGroundTruth(reading.fields, sample.groundTruth)) : null;
  if (!reading.usable) {
    return sample ? cannedSample(sample, sampleCheck, reading.rejectedFields) : manualEntry(target, reading.rejectedFields);
  }
  return {
    ocrMode: 'MODEL',
    aiMode: input.answeredBy,
    fields: reading.fields,
    visualAnomalyScore: reading.visualAnomalyScore,
    notes: reading.notes,
    sampleCheck,
    rejectedFields: reading.rejectedFields,
  };
}

// -----------------------------------------------------------------------------
// O5: fields confirmed by staff
// -----------------------------------------------------------------------------

const ConfirmTxnIdSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(TXN_ID_PATTERN, 'Mã giao dịch phải có dạng TXN-… (chữ in hoa, chữ số, dấu "-"; 3–60 ký tự sau "TXN-").');
const ConfirmSubjectRefSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(SUBJECT_REF_PATTERN, 'Mã chủ thể phải gồm 3–40 chữ in hoa, chữ số hoặc dấu "-".');
const ConfirmDateSchema = z.string().trim().refine(isRealIsoDate, 'Ngày phải là ngày có thật, dạng YYYY-MM-DD.');
const ConfirmNationalIdSchema = z
  .string()
  .transform((s) => s.replace(/[\s.]/g, ''))
  .pipe(z.string().regex(NATIONAL_ID_PATTERN, 'Số CCCD/CMND phải gồm 9–12 chữ số.'));

export const ConfirmedOcrFieldsSchema = z.discriminatedUnion('target', [
  z
    .object({
      target: z.literal('PB2_BILL'),
      txnId: ConfirmTxnIdSchema,
      claimedAmountVnd: z.number().int().min(0).max(MAX_AMOUNT_VND).nullable(),
    })
    .strict(),
  z
    .object({
      target: z.literal('PB4_DEATH_CERT'),
      subjectRef: ConfirmSubjectRefSchema,
      deathDate: ConfirmDateSchema,
      fullName: z.string().trim().min(1).max(MAX_NAME_LENGTH).optional(),
      dateOfBirth: ConfirmDateSchema.optional(),
      nationalId: ConfirmNationalIdSchema.optional(),
      hometown: z.string().trim().min(1).max(200).optional(),
      placeOfDeath: z.string().trim().min(1).max(200).optional(),
    })
    .strict(),
  z
    .object({
      target: z.literal('PB4_NOTARIZED'),
      subjectRef: ConfirmSubjectRefSchema,
      noticeStartDate: ConfirmDateSchema,
      notarizedDate: ConfirmDateSchema,
      heirs: z
        .array(
          z
            .object({
              fullName: z.string().trim().min(1).max(MAX_NAME_LENGTH),
              nationalId: ConfirmNationalIdSchema,
              sharePercent: z.number().finite().min(0).max(100),
            })
            .strict(),
        )
        .min(1)
        .max(MAX_OCR_HEIRS),
    })
    .strict(),
]);

/**
 * Tier 1 sees heir CCCDs masked (Mask-on-Read) and may send the form back unchanged. A masked value
 * equal to the mask of an id already on record (OCR reading or earlier confirmation) stands for that
 * id, preferring the heir at the same position. Any other value must be a full 9–12 digit id.
 */
export function restoreMaskedNationalIds(
  fields: unknown,
  known: ReadonlyArray<readonly Heir[]>,
  knownDeathCertIds: readonly string[] = [],
): unknown {
  const obj = ModelObjectSchema.safeParse(fields);
  if (!obj.success) return fields;
  let next: Record<string, unknown> = obj.data;

  if (next.target === 'PB4_DEATH_CERT' && typeof next.nationalId === 'string' && next.nationalId.includes('*')) {
    const masked = next.nationalId.trim();
    const candidates = new Set(knownDeathCertIds.filter((id) => id !== '' && maskNationalId(id) === masked));
    if (candidates.size === 1) {
      next = { ...next, nationalId: [...candidates][0] };
    }
  }

  const parsed = z.object({ heirs: z.array(z.unknown()) }).passthrough().safeParse(next);
  if (!parsed.success) return next;
  const heirs = parsed.data.heirs.map((item, index) => {
    const heir = ModelObjectSchema.safeParse(item);
    if (!heir.success) return item;
    const value = heir.data.nationalId;
    if (typeof value !== 'string' || !value.includes('*')) return item;
    const raw = findIdForMask(value.trim(), index, known);
    return raw === null ? item : { ...heir.data, nationalId: raw };
  });
  return { ...parsed.data, heirs };
}

function findIdForMask(masked: string, index: number, known: ReadonlyArray<readonly Heir[]>): string | null {
  for (const list of known) {
    const id = list[index]?.nationalId ?? '';
    if (id !== '' && maskNationalId(id) === masked) return id;
  }
  const candidates = new Set(
    known.flatMap((list) => list.map((h) => h.nationalId)).filter((id) => id !== '' && maskNationalId(id) === masked),
  );
  return candidates.size === 1 ? [...candidates][0] : null;
}

function canonical(fields: VisionOcrFields): unknown[] {
  switch (fields.target) {
    case 'PB2_BILL':
      return [fields.target, fields.txnId.trim().toUpperCase(), fields.claimedAmountVnd];
    case 'PB4_DEATH_CERT':
      return [
        fields.target,
        fields.subjectRef.trim().toUpperCase(),
        fields.deathDate,
        fields.fullName?.trim() ?? '',
        fields.dateOfBirth ?? '',
        fields.nationalId ?? '',
        fields.hometown?.trim() ?? '',
        fields.placeOfDeath?.trim() ?? '',
      ];
    case 'PB4_NOTARIZED':
      return [
        fields.target,
        fields.subjectRef.trim().toUpperCase(),
        fields.noticeStartDate,
        fields.notarizedDate,
        fields.heirs.map((h) => [h.fullName.trim(), h.nationalId, h.sharePercent]),
      ];
  }
}

export function sameOcrFields(a: VisionOcrFields, b: VisionOcrFields): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export interface OcrFieldChange {
  field: string;
  before: string | number | null;
  after: string | number | null;
}

function flattenFields(fields: VisionOcrFields): Map<string, string | number | null> {
  const flat = new Map<string, string | number | null>();
  switch (fields.target) {
    case 'PB2_BILL':
      flat.set('txnId', fields.txnId);
      flat.set('claimedAmountVnd', fields.claimedAmountVnd);
      break;
    case 'PB4_DEATH_CERT':
      flat.set('subjectRef', fields.subjectRef);
      flat.set('deathDate', fields.deathDate);
      if (fields.fullName !== undefined) flat.set('fullName', fields.fullName);
      if (fields.dateOfBirth !== undefined) flat.set('dateOfBirth', fields.dateOfBirth);
      if (fields.nationalId !== undefined) flat.set('nationalId', fields.nationalId);
      if (fields.hometown !== undefined) flat.set('hometown', fields.hometown);
      if (fields.placeOfDeath !== undefined) flat.set('placeOfDeath', fields.placeOfDeath);
      break;
    case 'PB4_NOTARIZED':
      flat.set('subjectRef', fields.subjectRef);
      flat.set('noticeStartDate', fields.noticeStartDate);
      flat.set('notarizedDate', fields.notarizedDate);
      fields.heirs.forEach((h, i) => {
        flat.set(`heirs[${i}].fullName`, h.fullName);
        flat.set(`heirs[${i}].nationalId`, h.nationalId);
        flat.set(`heirs[${i}].sharePercent`, h.sharePercent);
      });
      break;
  }
  return flat;
}

/** audit_logs is readable by Tier 1: CCCD values (and a CCCD typed as subject reference) are masked. */
function maskForAudit(field: string, value: string | number | null): string | number | null {
  if (typeof value !== 'string' || value === '') return value;
  const isNationalId =
    field === 'nationalId' || field.endsWith('.nationalId') || (field === 'subjectRef' && /^\d{9,12}$/.test(value));
  return isNationalId ? maskNationalId(value) : value;
}

/** Changes from the OCR suggestion to the confirmed values; raw values are compared, masked ones returned. */
export function diffOcrFields(before: VisionOcrFields, after: VisionOcrFields): OcrFieldChange[] {
  const b = flattenFields(before);
  const a = flattenFields(after);
  const fields = [...new Set([...b.keys(), ...a.keys()])];
  return fields.flatMap((field) => {
    const prev = b.get(field) ?? null;
    const next = a.get(field) ?? null;
    return prev === next ? [] : [{ field, before: maskForAudit(field, prev), after: maskForAudit(field, next) }];
  });
}
