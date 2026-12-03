// Relative on purpose: tests load this module under tsconfig.server.json, which has no `@client/*` path.
import { explainErrorCode, isKnownErrorCode } from '../../lib/copy/error-explainer';

/**
 * Plain-Vietnamese text of the assistant chat. Pure: no React, no DOM.
 *
 * The server streams progress events while it answers (`GENERATING_SPEC`, `EXECUTING_FINQL`, `SYNTHESIZING`, then
 * `COMPLETED` with the answer, or `FAILED`). The workspace context keeps the latest event of each question as one chat
 * item whose `stage` is that code, so the chat must not print the code or the server's progress sentence (it names the
 * query language, the database and the privacy step). `describeChatMessage` turns an item into what a person reads.
 * A refusal of the request itself carries an `ERR_*` code as its stage and is explained with `explainErrorCode`.
 */

export interface ChatMessageInput {
  sender: 'USER' | 'COPILOT';
  text: string;
  /** A progress stage of the server, or the `ERR_*` code of a request that failed. */
  stage?: string;
  failed?: boolean;
}

export interface ChatMessageView {
  text: string;
  /** The assistant is still working: the text is a progress line, not the answer. */
  pending: boolean;
  failed: boolean;
  /** Small error code to show under a failed message, or null. */
  code: string | null;
}

/** Progress lines by server stage. */
export const CHAT_PROGRESS_TEXT: Readonly<Record<string, string>> = {
  GENERATING_SPEC: 'Đang hiểu câu hỏi và chuẩn bị tra cứu…',
  EXECUTING_FINQL: 'Đang tra cứu dữ liệu của ticket…',
  SYNTHESIZING: 'Đang soạn câu trả lời…',
};

/** The assistant could not answer (the server stage `FAILED`). The reason stays in the server log. */
export const CHAT_FAILED_TEXT = 'Trợ lý chưa trả lời được câu hỏi này. Hãy thử hỏi lại, hoặc hỏi ngắn gọn hơn.';

/** Shown in the empty chat of an open ticket. They only ask for data the assistant looks up in the ticket. */
export const CHAT_EXAMPLE_QUESTIONS: readonly string[] = [
  'Khách này đang có những ví nào?',
  'Ví nào có dấu hiệu bất thường?',
  'Tóm tắt tình trạng hiện tại của ticket này.',
];

export function describeChatMessage(msg: ChatMessageInput): ChatMessageView {
  if (msg.sender === 'USER') return { text: msg.text, pending: false, failed: false, code: null };

  const stage = msg.stage ?? '';
  if (Object.hasOwn(CHAT_PROGRESS_TEXT, stage)) {
    return { text: CHAT_PROGRESS_TEXT[stage], pending: true, failed: false, code: null };
  }
  if (stage === 'FAILED') return { text: CHAT_FAILED_TEXT, pending: false, failed: true, code: null };

  if (stage.startsWith('ERR_')) {
    if (!isKnownErrorCode(stage)) return { text: msg.text, pending: false, failed: true, code: stage };
    const explanation = explainErrorCode(stage);
    return { text: `${explanation.cause} ${explanation.nextStep}`, pending: false, failed: true, code: stage };
  }
  return { text: msg.text, pending: false, failed: msg.failed === true, code: null };
}
