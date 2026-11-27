import type { AiMode, DecisionBrief, PlaybookType } from '@shared/types';
import { applyRbacPiiMask } from '@server/finql/pii-masker';
import { aiRouter } from './provider';

/**
 * Enforces Zero-PII-to-LLM: always masks any raw FinQL payload with CSKH_TIER1
 * before sending context to Bedrock/Gemini so unmasked CCCD/phone never leak into prose.
 */
export function sanitizePayloadForLlm<T>(rawPayload: T): T {
  return applyRbacPiiMask(rawPayload, 'CSKH_TIER1');
}

export async function synthesizeDecisionBrief(params: {
  playbook: PlaybookType;
  rawFinqlResult: Record<string, unknown>;
  citedTaskIds: string[];
}): Promise<DecisionBrief> {
  const sanitized = sanitizePayloadForLlm(params.rawFinqlResult);
  const prompt = `Bạn là trợ lý vận hành Fintech. Dựa trên dữ liệu FinQL đã che PII sau, tóm tắt ngắn gọn bằng tiếng Việt (không tự bịa số liệu):\nPlaybook: ${params.playbook}\nData: ${JSON.stringify(sanitized)}`;

  const res = await aiRouter.synthesizeText(prompt);
  return {
    summary: res.data,
    keyFindings: [`Đã đối chiếu qua FinQL (Task: ${params.citedTaskIds.join(', ')})`],
    recommendedAction: 'Kiểm tra Policy Card và ký duyệt nếu hợp lệ',
    citedTaskIds: params.citedTaskIds,
    aiMode: res.aiMode,
  };
}

export async function answerGroundedCopilotQuestion(params: {
  question: string;
  rawFinqlResult: Record<string, unknown>;
  citedTaskIds: string[];
}): Promise<{ answer: string; aiMode: AiMode; sanitizedContext: Record<string, unknown> }> {
  const sanitizedContext = sanitizePayloadForLlm(params.rawFinqlResult);
  const prompt = `Trả lời câu hỏi tiếng Việt của nhân viên Fintech CHỈ dựa trên dữ liệu đã che PII dưới đây và trích dẫn task_id ${params.citedTaskIds.join(', ')}:\nCâu hỏi: ${params.question}\nDữ liệu: ${JSON.stringify(sanitizedContext)}`;

  const res = await aiRouter.synthesizeText(prompt);
  return {
    answer: res.data,
    aiMode: res.aiMode,
    sanitizedContext,
  };
}
