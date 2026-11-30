import type { AiMode } from '@shared/types';
import { aiRouter } from './provider';

export interface BillVisionResult {
  extractedTxnId: string;
  claimedAmountVnd: number;
  visualAnomalyScore: number;
  notes: string;
  aiMode: AiMode;
}

export interface EstateVisionResult {
  documentType: 'DEATH_CERTIFICATE' | 'NOTARIZED_HEIR_AGREEMENT';
  subjectRef: string;
  deathDate: string;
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

export async function analyzeEstateDocuments(
  imageBuffer: Buffer,
  mimeType: string,
  hintPrompt = 'Estate OCR (death certificate / notarized heir documents): extract documentType, subjectRef, deathDate, and visual tampering indicators.',
): Promise<EstateVisionResult> {
  const res = await aiRouter.analyzeImage<Omit<EstateVisionResult, 'aiMode'>>(
    imageBuffer,
    mimeType,
    hintPrompt,
    { type: 'object', required: ['documentType', 'subjectRef', 'deathDate', 'visualAnomalyScore', 'notes'] },
  );
  return { ...res.data, aiMode: res.aiMode };
}
