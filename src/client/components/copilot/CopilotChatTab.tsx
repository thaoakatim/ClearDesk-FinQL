import { useState, type FormEvent } from 'react';
import { Loader2, Send } from 'lucide-react';
import { useWorkspace } from '@client/context/workspace-context';

export function CopilotChatTab() {
  const { activeRunId, copilotMessages, sendCopilotMessage } = useWorkspace();
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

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
    <div className="flex flex-col h-full gap-3">
      <div className="flex-1 overflow-y-auto space-y-2 pr-1">
        {copilotMessages.length === 0 && (
          <div className="text-xs text-slate-400">
            {activeRunId
              ? 'Hỏi đáp tiếng Việt (202 Accepted + SSE streaming + Zero-PII-to-LLM).'
              : 'Chọn một run để hỏi Copilot về hồ sơ đó.'}
          </div>
        )}
        {copilotMessages.map((msg) => (
          <div
            key={msg.id}
            className={`rounded-lg p-2.5 text-xs ${
              msg.sender === 'USER'
                ? 'bg-pink-950/40 border border-pink-700/40 text-pink-100 ml-6'
                : msg.failed
                  ? 'bg-rose-950/40 border border-rose-700/50 text-rose-100 mr-4'
                  : msg.outOfScope
                    ? 'bg-amber-950/40 border border-amber-700/50 text-amber-100 mr-4'
                    : 'bg-slate-900 border border-slate-800 text-slate-200 mr-4'
            }`}
          >
            <div className="whitespace-pre-wrap">{msg.text}</div>
            {(msg.aiMode || msg.stage || msg.outOfScope) && (
              <div className="mt-1 text-[10px] font-mono text-slate-400">
                {msg.aiMode ? `aiMode: ${msg.aiMode}` : ''} {msg.stage ? `· ${msg.stage}` : ''}
                {msg.outOfScope && <span className="ml-1 text-amber-300">· Ngoài phạm vi</span>}
              </div>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex gap-2">
        <input
          value={input}
          disabled={!activeRunId}
          onChange={(e) => setInput(e.target.value)}
          placeholder={activeRunId ? 'Đặt câu hỏi về hồ sơ đang mở...' : 'Chưa chọn run'}
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-pink-500 disabled:opacity-60"
        />
        <button
          type="submit"
          aria-label="Gửi câu hỏi"
          disabled={!activeRunId || sending}
          className="rounded-lg bg-pink-600 hover:bg-pink-500 px-3 py-1.5 text-xs font-medium text-white flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
        </button>
      </form>
    </div>
  );
}
