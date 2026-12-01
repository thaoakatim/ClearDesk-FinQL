import type { AiMode, EstateSettlementEvidence } from '@shared/types';
import { aiRouter } from './provider';

export interface BillVisionResult {
  extractedTxnId: string;
  claimedAmountVnd: number;
  visualAnomalyScore: number;
  notes: string;
  aiMode: AiMode;
}

export type EstateDocumentKind = 'DEATH_CERTIFICATE' | 'NOTARIZED_HEIR_AGREEMENT';

export interface EstateVisionResult {
  documentType: EstateDocumentKind;
  subjectRef: string;
  deathDate: string;
  /** NOTARIZED_HEIR_AGREEMENT only: start of the 15-day public notice (Điều 59 Luật Công chứng 2024). */
  noticeStartDate?: string;
  /** NOTARIZED_HEIR_AGREEMENT only. */
  notarizedDate?: string;
  /** NOTARIZED_HEIR_AGREEMENT only: heirs with their share of the estate, in percent. */
  heirs?: EstateSettlementEvidence['heirs'];
  visualAnomalyScore: number;
  notes: string;
  aiMode: AiMode;
}

export async function analyzeBillForensics(
  imageBuffer: Buffer,
  mimeType: string,
  hintPrompt = 'Extract transaction ID, claimed amount in VND, and visual tampering indicators.',
): Promise<BillVisionResult> {
  const res = await aiRouter.analyzeImage<Omit<BillVisionResult, 'aiMode'>>(
    imageBuffer,
    mimeType,
    hintPrompt,
    { type: 'object', required: ['extractedTxnId', 'claimedAmountVnd', 'visualAnomalyScore', 'notes'] },
  );
  return { ...res.data, aiMode: res.aiMode };
}

// The document type token in each hint is what the fallback OCR keys on.
const ESTATE_HINTS: Record<EstateDocumentKind, string> = {
  DEATH_CERTIFICATE:
    'Estate OCR for DEATH_CERTIFICATE (giấy chứng tử): extract documentType, subjectRef, deathDate, and visual tampering indicators.',
  NOTARIZED_HEIR_AGREEMENT:
    'Estate OCR for NOTARIZED_HEIR_AGREEMENT (văn bản công chứng phân chia di sản): extract documentType, subjectRef, deathDate, noticeStartDate, notarizedDate (YYYY-MM-DD), heirs[{fullName, nationalId, sharePercent}], and visual tampering indicators.',
};

const ESTATE_SCHEMAS: Record<EstateDocumentKind, object> = {
  DEATH_CERTIFICATE: {
    type: 'object',
    required: ['documentType', 'subjectRef', 'deathDate', 'visualAnomalyScore', 'notes'],
  },
  NOTARIZED_HEIR_AGREEMENT: {
    type: 'object',
    required: [
      'documentType',
      'subjectRef',
      'deathDate',
      'noticeStartDate',
      'notarizedDate',
      'heirs',
      'visualAnomalyScore',
      'notes',
    ],
  },
};

export async function analyzeEstateDocuments(
  imageBuffer: Buffer,
  mimeType: string,
  documentKind: EstateDocumentKind = 'DEATH_CERTIFICATE',
  hintPrompt: string = ESTATE_HINTS[documentKind],
): Promise<EstateVisionResult> {
  const res = await aiRouter.analyzeImage<Omit<EstateVisionResult, 'aiMode'>>(
    imageBuffer,
    mimeType,
    hintPrompt,
    ESTATE_SCHEMAS[documentKind],
  );
  return { ...res.data, aiMode: res.aiMode };
}

/**
 * Legal evidence for the Phase 2 policy check. Returns null unless the OCR result is a notarized
 * agreement with every field present; the policy engine validates the values themselves.
 */
export function toEstateSettlementEvidence(result: EstateVisionResult): EstateSettlementEvidence | null {
  if (
    result.documentType !== 'NOTARIZED_HEIR_AGREEMENT' ||
    !result.noticeStartDate ||
    !result.notarizedDate ||
    !Array.isArray(result.heirs)
  ) {
    return null;
  }
  return { noticeStartDate: result.noticeStartDate, notarizedDate: result.notarizedDate, heirs: result.heirs };
}
