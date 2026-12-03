import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { cx } from '@client/lib/cx';

export interface SheetHeaderProps {
  /** Id referenced by the dialog's `labelledBy`. */
  titleId: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeLabel?: string;
  /** Optional element shown before the title (icon tile). */
  leading?: ReactNode;
  className?: string;
}

/** Title row shared by the hub sheets and drawer: title, optional subtitle and a 36px close button. */
export function SheetHeader({ titleId, title, subtitle, onClose, closeLabel = 'Đóng', leading, className }: SheetHeaderProps) {
  return (
    <div className={cx('flex items-start gap-3 px-5 pb-3 pt-4', className)}>
      {leading}
      <div className="min-w-0 flex-1">
        <h2 id={titleId} className="text-[17px] font-bold leading-[1.3] tracking-[-0.01em] text-ink">
          {title}
        </h2>
        {subtitle ? <p className="type-caption mt-0.5 text-ink-muted">{subtitle}</p> : null}
      </div>
      <button
        type="button"
        aria-label={closeLabel}
        onClick={onClose}
        className="transition-momo -mr-1.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1"
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
