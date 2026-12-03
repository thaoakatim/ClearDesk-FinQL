import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MessageSquareText, Send } from 'lucide-react';
import type { AiMode } from '@shared/types';
import { useWorkspace } from '@client/context/workspace-context';
import { AiModeBadge } from '@client/components/common/AiModeBadge';
import { Button, IconTile } from '@client/components/ui';
import { cx } from '@client/lib/cx';
import { CHAT_EXAMPLE_QUESTIONS, describeChatMessage } from './chat-messages';

function asAiMode(value: string | undefined): AiMode | null {
  return value === 'bedrock' || value === 'gemini' || value === 'fallback' ? value : null;
}

function TypingDots() {
  return (
    <span className="flex gap-1" aria-hidden="true">
      <span className="size-1.5 animate-pulse rounded-full bg-momo-pink-plus1" />
      <span className="size-1.5 animate-pulse rounded-full bg-momo-pink-plus1 [animation-delay:150ms]" />
      <span className="size-1.5 animate-pulse rounded-full bg-momo-pink-plus1 [animation-delay:300ms]" />
    </span>
  );
}

/** What the empty chat says: how to use the assistant, or that a ticket has to be opened first. */
function ChatEmptyState({ hasTicket }: { hasTicket: boolean }) {
  return (
    <div className="m-auto flex max-w-md flex-col items-center gap-2 px-4 py-6 text-center">
      <IconTile icon={MessageSquareText} size={44} tint="brand" />
      {hasTicket ? (
        <>
          <p className="type-card-label text-ink">Hỏi trợ lý về ticket đang xem</p>
          <p className="type-caption text-ink-secondary">
            Trợ lý tra cứu dữ liệu của ticket rồi trả lời bằng tiếng Việt. Thông tin cá nhân của khách được che trước khi gửi
            cho AI. Ví dụ bạn có thể hỏi:
          </p>
          <ul className="space-y-1 text-xs text-ink-secondary">
            {CHAT_EXAMPLE_QUESTIONS.map((question) => (
              <li key={question}>“{question}”</li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p className="type-card-label text-ink">Chưa mở ticket nào</p>
          <p className="type-caption text-ink-secondary">Hãy chọn một ticket để hỏi trợ lý về ticket đó.</p>
        </>
      )}
    </div>
  );
}

/**
 * "Hỏi trợ lý": the chat of the open ticket. The pane gives it the whole height; the message list scrolls inside and stays
 * on the newest message, the question box stays at the bottom. On a wide screen the chat is a centered column.
 * What a message says comes from `describeChatMessage` (progress lines and error explanations in plain words).
 */
export function CopilotChatTab() {
  const { activeRunId, copilotMessages, sendCopilotMessage } = useWorkspace();
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const lastMessage = copilotMessages.at(-1);
  const waiting = sending || (lastMessage !== undefined && lastMessage.sender === 'USER');

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [copilotMessages, waiting]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending || !activeRunId) return;
    setInput('');
    setSending(true);
    try {
      await sendCopilotMessage(trimmed);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[880px] flex-col gap-3 text-[13px]">
      <div ref={listRef} className="flex min-h-[160px] flex-1 flex-col gap-2 overflow-y-auto pr-1" aria-live="polite">
        {copilotMessages.length === 0 && <ChatEmptyState hasTicket={activeRunId !== null} />}
        {copilotMessages.map((msg) => {
          const view = describeChatMessage(msg);
          const mode = view.pending ? null : asAiMode(msg.aiMode);
          const isUser = msg.sender === 'USER';
          return (
            <div
              key={msg.id}
              className={cx(
                'w-fit max-w-[85%] rounded-2xl border px-3 py-2.5',
                isUser && 'self-end rounded-br-md border-momo-pink-plus2 bg-momo-pink-plus2 text-white',
                !isUser && !view.failed && 'self-start rounded-bl-md border-line bg-subtle text-ink',
                !isUser && view.failed && 'self-start rounded-bl-md border-danger-border bg-danger-bg text-danger-text',
              )}
            >
              <div className={cx('flex items-center gap-2', view.pending && 'text-ink-secondary')}>
                {view.pending && <TypingDots />}
                <div className="whitespace-pre-wrap break-words leading-relaxed">{view.text}</div>
              </div>
              {!isUser && (mode || view.code) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {mode && <AiModeBadge mode={mode} />}
                  {view.code && <code className="font-mono text-[11px] text-ink-muted">{view.code}</code>}
                </div>
              )}
            </div>
          );
        })}
        {waiting && (
          <div
            role="status"
            className="inline-flex w-fit items-center gap-2 self-start rounded-2xl rounded-bl-md border border-line bg-subtle px-3 py-2 text-xs text-ink-secondary"
          >
            <TypingDots />
            Trợ lý đang soạn câu trả lời…
          </div>
        )}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex shrink-0 gap-2">
        <input
          value={input}
          disabled={!activeRunId}
          onChange={(e) => setInput(e.target.value)}
          aria-label="Câu hỏi cho trợ lý"
          placeholder={activeRunId ? 'Hỏi về ticket đang xem…' : 'Chưa chọn ticket'}
          className="h-10 min-w-0 flex-1 rounded-[10px] border border-line-strong bg-surface px-3 text-[13px] text-ink placeholder:text-ink-muted focus-visible:border-momo-pink-plus2 disabled:cursor-not-allowed disabled:bg-disabled disabled:text-ink-disabled"
        />
        <Button
          type="submit"
          variant="primary"
          size="md"
          aria-label="Gửi câu hỏi"
          loading={sending}
          disabled={!activeRunId || input.trim() === ''}
          leftIcon={<Send className="size-4" />}
          className="px-3.5"
        />
      </form>
    </div>
  );
}
