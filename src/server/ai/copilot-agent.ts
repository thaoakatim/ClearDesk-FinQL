import type { AiMode, DecisionBrief, EstateAuditResult, HtkhEstateAdvisory, PlaybookType } from '@shared/types';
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

// -----------------------------------------------------------------------------
// PB4: Bản nháp Thông báo Chia buồn & Hướng dẫn Gia đình (Block 3 of HtkhEstateAdvisory)
// -----------------------------------------------------------------------------

type FamilyCondolenceDraft = HtkhEstateAdvisory['familyCondolenceDraft'];

const FAMILY_GREETING = 'Kính gửi Quý gia đình,';

/** Fixed legal guidance (not model-generated): the 15-day notice, notarization and partner services. */
const FAMILY_NEXT_STEPS: readonly string[] = [
  'Niêm yết thông báo thừa kế tại UBND cấp xã tối thiểu 15 ngày theo Điều 59 Luật Công chứng 2024.',
  'Công chứng Văn bản thỏa thuận phân chia di sản, ghi rõ tỷ lệ hưởng của từng người thừa kế (tổng đúng 100%).',
  'Chủ động đóng hoặc hủy các dịch vụ liên kết tại đối tác (ngân hàng, Apple, Google...) nếu Quý gia đình không muốn tiếp tục.',
  'Mang Văn bản công chứng và giấy tờ tùy thân của người thừa kế đến quầy để hoàn tất Pha 2.',
];

function deterministicFamilyBody(hasAutoDebits: boolean): string {
  const autoDebitSentence = hasAutoDebits
    ? ' Các lệnh trích nợ tự động liên kết với ví đã được tạm dừng để tránh phát sinh khoản trừ ngoài ý muốn.'
    : '';
  return (
    'MoMo xin gửi lời chia buồn sâu sắc tới Quý gia đình. ' +
    'Chúng tôi đã tạm giữ tài sản trong ví để bảo vệ di sản trong thời gian Quý gia đình hoàn tất thủ tục thừa kế.' +
    autoDebitSentence +
    ' Mọi khoản tiền chỉ được chi trả cho người thừa kế hợp pháp sau khi hồ sơ được Hội sở xác nhận.'
  );
}

/**
 * Data minimization first: the model gets counts and flags only (no identifiers, names, balances).
 * `sanitizePayloadForLlm` still runs over the context as a backstop for any field added later.
 */
function buildFamilyDraftContext(audit: EstateAuditResult): Record<string, unknown> {
  const open = audit.obligations.filter((o) => o.status !== 'DEDUCTED' && o.status !== 'CANCELLED');
  const count = (category: string) => open.filter((o) => o.category === category).length;
  return sanitizePayloadForLlm({
    effectiveDate: audit.effectiveDate,
    autoDebitCount: count('AUTO_DEBIT_BANK') + count('RECURRING_SUBSCRIPTION'),
    hasPartnerLoan: count('PARTNER_LOAN') > 0,
    hasPendingDispute: count('PENDING_DISPUTE_FEE') > 0,
    hasPostDeathActivity: audit.postDateTransactions.length > 0,
  });
}

/**
 * Fixed family notice (no model call). The PB4 Saga releases this text through the Transactional
 * Outbox, and it is also the fallback draft below, so both always say the same thing.
 */
export function buildFamilyNoticeTemplate(audit: EstateAuditResult): Omit<FamilyCondolenceDraft, 'aiMode'> {
  const hasAutoDebits = Number(buildFamilyDraftContext(audit).autoDebitCount) > 0;
  return { greeting: FAMILY_GREETING, body: deterministicFamilyBody(hasAutoDebits), nextSteps: [...FAMILY_NEXT_STEPS] };
}

/**
 * Drafts the family condolence notice. Zero-PII-to-LLM: the prompt is built only from
 * `buildFamilyDraftContext`. In fallback mode (no provider, 429/5xx, timeout) the body is a
 * deterministic Vietnamese template, never the generic fallback summary string.
 */
export async function synthesizeFamilyCondolenceDraft(audit: EstateAuditResult): Promise<FamilyCondolenceDraft> {
  const context = buildFamilyDraftContext(audit);

  const prompt =
    'Bạn là chuyên viên Hỗ trợ Khách hàng của ví điện tử MoMo. Viết phần thân (2–4 câu) của thư chia buồn gửi gia đình ' +
    'người dùng đã mất bằng tiếng Việt, giọng văn nhân văn, chuẩn mực. Không nêu tên, số tiền, số định danh hay số điện thoại. ' +
    'Chỉ nói rằng ví đã được tạm giữ để bảo vệ di sản và các lệnh trích nợ tự động (nếu có) đã được tạm dừng. ' +
    'Không hứa thời điểm chi trả. Không viết lời chào đầu thư hay danh sách các bước.\n' +
    `Dữ liệu đã che PII: ${JSON.stringify(context)}`;

  const res = await aiRouter.synthesizeText(prompt);
  const aiBody = res.data.trim();
  if (res.aiMode === 'fallback' || aiBody === '') {
    return { ...buildFamilyNoticeTemplate(audit), aiMode: 'fallback' };
  }
  return { greeting: FAMILY_GREETING, body: aiBody, nextSteps: [...FAMILY_NEXT_STEPS], aiMode: res.aiMode };
}
