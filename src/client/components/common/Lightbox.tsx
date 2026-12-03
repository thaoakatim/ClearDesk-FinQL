import { useRef } from 'react';
import { X } from 'lucide-react';
import { Modal } from '@client/components/ui';

interface LightboxProps {
  src: string;
  alt: string;
  caption?: string;
  onClose: () => void;
}

/**
 * Full-size image viewer (720px max / 92vw, radius 20, image max 70vh) on the shared Modal overlay.
 * Escape, backdrop click or the X button close it; focus starts on the X button and returns to the opener.
 */
export function Lightbox({ src, alt, caption, onClose }: LightboxProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  return (
    <Modal open onClose={onClose} width={720} ariaLabel={alt} initialFocusRef={closeRef} className="space-y-3 p-4 md:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="type-card-label truncate text-ink">{caption ?? alt}</div>
        <button
          ref={closeRef}
          type="button"
          aria-label="Đóng ảnh"
          onClick={onClose}
          className="rounded-[10px] p-1.5 text-ink-secondary transition-momo hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <img src={src} alt={alt} className="max-h-[70vh] w-full rounded-xl border border-line bg-subtle object-contain" />
    </Modal>
  );
}
