import { z } from 'zod';
import type {
  AiMode,
  EstateSettlementEvidence,
  OcrMode,
  VisionImageMimeType,
  VisionOcrFields,
  VisionSampleCheck,
  VisionSampleId,
  VisionTarget,
} from '@shared/types';
import { getVisionSample } from '@server/ai/sample-registry';

/**
 * `tasks.result_payload` of a VISION_FORENSICS task written by the OCR routes (O2/O5). Values are
 * stored raw (heir CCCDs included) and masked on read for the viewer role. Image bytes are never
 * stored: only their SHA-256, size and type.
 */
export interface StoredVisionPayload {
  target: VisionTarget;
  sampleId: VisionSampleId | null;
  ocrMode: OcrMode;
  requiresManualEntry: boolean;
  /** Provider that produced `fields` ('fallback' for SAMPLE_CANNED and MANUAL_ENTRY). */
  aiMode: AiMode;
  /** Provider that answered the AI router call (a real model whose reading was rejected stays visible here). */
  answeredBy: AiMode;
  /** OCR suggestion (empty for MANUAL_ENTRY). */
  fields: VisionOcrFields;
  visualAnomalyScore: number | null;
  /** Display-only, at most 200 chars. Untrusted model text: never sent to an LLM. */
  notes: string | null;
  sampleCheck: VisionSampleCheck | null;
  /** Names of model fields dropped by validation (never their values). */
  rejectedFields: string[];
  image: { sha256: string; bytes: number; mimeType: VisionImageMimeType };
  confirmedFields: VisionOcrFields | null;
  confirmedAt: string | null;
  /** Persona id of the confirming staff member. */
  confirmedBy: string | null;
  /** PB4_NOTARIZED once confirmed: Phase 2 evidence read by `findConfirmedEstateEvidence` (run-context.ts). */
  confirmedEvidence?: EstateSettlementEvidence;
  /** FinQL task created on confirmation (PB2 RECONCILE TXN, PB4 death certificate AUDIT ESTATE_CLAIM). */
  followUpTaskId: string | null;
  /** PB2: confirmed claimed amount differs from the ledger record; null until reconciled or NOT_FOUND_IN_LEDGER. */
  amountMismatch: boolean | null;
}

// Lenient on string contents: the parser also reads payloads already masked for Tier 1 ('079******201').
const HeirSchema = z.object({ fullName: z.string().max(200), nationalId: z.string().max(40), sharePercent: z.number() });

const StoredFieldsSchema = z.discriminatedUnion('target', [
  z.object({ target: z.literal('PB2_BILL'), txnId: z.string().max(100), claimedAmountVnd: z.number().nullable() }),
  z.object({
    target: z.literal('PB4_DEATH_CERT'),
    subjectRef: z.string().max(100),
    deathDate: z.string().max(40),
    fullName: z.string().max(200).optional(),
    dateOfBirth: z.string().max(40).optional(),
    nationalId: z.string().max(40).optional(),
    hometown: z.string().max(250).optional(),
    placeOfDeath: z.string().max(250).optional(),
  }),
  z.object({
    target: z.literal('PB4_NOTARIZED'),
    subjectRef: z.string().max(100),
    noticeStartDate: z.string().max(40),
    notarizedDate: z.string().max(40),
    heirs: z.array(HeirSchema).max(20),
  }),
]);

const AiModeSchema = z.enum(['bedrock', 'gemini', 'fallback']);

const StoredVisionPayloadSchema = z.object({
  target: z.enum(['PB2_BILL', 'PB4_DEATH_CERT', 'PB4_NOTARIZED']),
  sampleId: z.custom<VisionSampleId>((v) => typeof v === 'string' && getVisionSample(v) !== null).nullable(),
  ocrMode: z.enum(['MODEL', 'SAMPLE_CANNED', 'MANUAL_ENTRY']),
  requiresManualEntry: z.boolean(),
  aiMode: AiModeSchema,
  answeredBy: AiModeSchema,
  fields: StoredFieldsSchema,
  visualAnomalyScore: z.number().nullable(),
  notes: z.string().max(400).nullable(),
  sampleCheck: z.object({ matchesGroundTruth: z.boolean(), mismatchedFields: z.array(z.string()) }).nullable(),
  rejectedFields: z.array(z.string()),
  image: z.object({
    sha256: z.string(),
    bytes: z.number(),
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  }),
  confirmedFields: StoredFieldsSchema.nullable(),
  confirmedAt: z.string().nullable(),
  confirmedBy: z.string().nullable(),
  confirmedEvidence: z
    .object({ noticeStartDate: z.string(), notarizedDate: z.string(), heirs: z.array(HeirSchema) })
    .optional(),
  followUpTaskId: z.string().nullable(),
  amountMismatch: z.boolean().nullable(),
});

/**
 * Null for anything that is not an OCR attempt record written by the OCR routes, e.g. the minimal
 * `{ ocrMode, confirmedEvidence }` payload of tests/http/helpers.ts `confirmEstateEvidence()`.
 */
export function readVisionPayload(payload: Record<string, unknown> | null, taskId: string): StoredVisionPayload | null {
  if (!payload || typeof payload.target !== 'string') return null;
  const parsed = StoredVisionPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    console.warn(`[Vision] Task ${taskId} has a VISION_FORENSICS payload of an unknown shape; it is not listed.`);
    return null;
  }
  return parsed.data;
}
