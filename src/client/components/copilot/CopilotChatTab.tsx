import { useState, type FormEvent } from 'react';
import { useWorkspace } from '@client/context/workspace-context';
import { Send } from 'lucide-react';

export function CopilotChatTab() {
  const { copilotMessages, sendCopilotMessage } = useWorkspace();
  const [input, setInput] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    setInput('');
    await sendCopilotMessage(trimmed);
  };

  return (
    <div className="flex flex-col h-full gap-3">
      <div className="flex-1 overflow-y-auto space-y-2 pr-1">
        {copilotMessages.length === 0 && (
          <div className="text-xs text-slate-400">
            Hỏi đáp tiếng Việt (202 Accepted + SSE streaming + Zero-PII-to-LLM).
          </div>
        )}
        {copilotMessages.map((msg) => (
          <div
            key={msg.id}
            className={`rounded-lg p-2.5 text-xs ${
              msg.sender === 'USER'
                ? 'bg-pink-950/40 border border-pink-700/40 text-pink-100 ml-6'
                : 'bg-slate-900 border border-slate-800 text-slate-200 mr-4'
            }`}
          >
            <div className="whitespace-pre-wrap">{msg.text}</div>
            {msg.aiMode && (
              <div className="mt-1 text-[10px] font-mono text-slate-400">
                aiMode: {msg.aiMode} {msg.stage ? `· ${msg.stage}` : ''}
              </div>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Đặt câu hỏi về hồ sơ đang mở..."
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-pink-500"
        />
        <button
          type="submit"
          className="rounded-lg bg-pink-600 hover:bg-pink-500 px-3 py-1.5 text-xs font-medium text-white flex items-center gap-1"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
