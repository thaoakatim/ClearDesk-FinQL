import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyText } from '@client/lib/clipboard';
import { pushToast } from '@client/lib/toast-store';

interface CopyButtonProps {
  text: string;
  label: string;
  copiedLabel?: string;
  className?: string;
}

export function CopyButton({ text, label, copiedLabel = 'Đã sao chép', className = '' }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = async () => {
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
    } else {
      pushToast({ tone: 'warning', title: 'Không sao chép được', message: 'Trình duyệt chặn clipboard. Hãy bôi đen và sao chép thủ công.' });
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
        copied
          ? 'border-emerald-600/60 bg-emerald-950/40 text-emerald-200'
          : 'border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700'
      } ${className}`}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? copiedLabel : label}
    </button>
  );
}
