import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyText } from '@client/lib/clipboard';
import { cx } from '@client/lib/cx';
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
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-[10px] border px-3 py-1.5 text-xs font-semibold transition-momo',
        'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
        copied
          ? 'border-success-border bg-success-bg text-success-text'
          : 'border-momo-pink-minus1 bg-momo-pink-minus2 text-momo-pink-plus2 hover:border-momo-pink-plus1 hover:bg-momo-pink-minus1/60 hover:text-momo-pink-hover active:bg-momo-pink-minus1',
        className,
      )}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? copiedLabel : label}
    </button>
  );
}
