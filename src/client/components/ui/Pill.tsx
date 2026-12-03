import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { cx } from '@client/lib/cx';

export type PillTone = 'brand' | 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'accent';
export type PillSize = 'sm' | 'md';

export const PILL_TONE_CLASS: Record<PillTone, string> = {
  brand: 'border-momo-pink-minus1 bg-momo-pink-minus2 text-momo-pink-plus2',
  success: 'border-success-border bg-success-bg text-success-text',
  warning: 'border-warning-border bg-warning-bg text-warning-text',
  danger: 'border-danger-border bg-danger-bg text-danger-text',
  info: 'border-info-border bg-info-bg text-info-text',
  neutral: 'border-line bg-canvas text-ink-secondary',
  /** Solid highlight such as the "MỚI" badge: white on #F95396. */
  accent: 'border-transparent bg-momo-pink-plus1 text-white',
};

export interface PillProps extends ComponentPropsWithoutRef<'span'> {
  tone?: PillTone;
  /** `sm` is 2px 8px (spec micro badge); `md` is 3px 10px. */
  size?: PillSize;
  /** Optional leading element, for example a status dot or a 12px icon. */
  icon?: ReactNode;
}

/** Micro badge: 11px / 600 / 0.02em tracking, fully rounded. */
export function Pill({ tone = 'neutral', size = 'sm', icon, className, children, ...rest }: PillProps) {
  return (
    <span
      className={cx(
        'type-micro inline-flex items-center gap-1 whitespace-nowrap rounded-full border',
        size === 'sm' ? 'px-2 py-0.5' : 'px-2.5 py-[3px]',
        PILL_TONE_CLASS[tone],
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </span>
  );
}
