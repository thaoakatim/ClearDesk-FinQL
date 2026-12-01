import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface LightboxProps {
  src: string;
  alt: string;
  caption?: string;
  onClose: () => void;
}

/** Full-size image viewer (720px max, 70vh image). Escape, backdrop click or the X button close it. */
export function Lightbox({ src, alt, caption, onClose }: LightboxProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Once per opening: parent re-renders (SSE refreshes) must not move the focus around.
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previousFocus?.focus();
    };
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-[92vw] max-w-[720px] rounded-2xl border border-slate-700 bg-slate-900 p-4 space-y-2"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="truncate text-xs font-semibold text-slate-100">{caption ?? alt}</div>
          <button
            ref={closeRef}
            type="button"
            aria-label="Đóng ảnh"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <img src={src} alt={alt} className="max-h-[70vh] w-full rounded-xl border border-slate-700 bg-slate-950 object-contain" />
      </div>
    </div>
  );
}
