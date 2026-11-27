import type { AiMode } from '@shared/types';
import { aiRouter } from './provider';

export interface BillVisionResult {
  extractedTxnId: string;
  claimedAmountVnd: number;
  visualAnomalyScore: number;
  notes: string;
  aiMode: AiMode;
}

export interface KybVisionResult {
  businessName: string;
  ownerName: string;
  taxCode: string;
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

export async function analyzeKybDocuments(
  imageBuffer: Buffer,
  mimeType: string,
  hintPrompt = 'KYB OCR: Extract businessName, ownerName, taxCode, and storefront check.',
): Promise<KybVisionResult> {
  const res = await aiRouter.analyzeImage<Omit<KybVisionResult, 'aiMode'>>(
    imageBuffer,
    mimeType,
    hintPrompt,
    { type: 'object', required: ['businessName', 'ownerName', 'taxCode', 'visualAnomalyScore', 'notes'] },
  );
  return { ...res.data, aiMode: res.aiMode };
}
