import type { ReactNode } from 'react';
import { CircleAlert, Info, Loader2, ShieldCheck, TriangleAlert } from 'lucide-react';
import { cx } from '@client/lib/cx';

export type StepNoticeTone = 'info' | 'warning' | 'danger' | 'success';

const TONE_CLASS: Record<StepNoticeTone, string> = {
  info: 'border-info-border bg-info-bg text-info-text',
  warning: 'border-warning-border bg-warning-bg text-warning-text',
  danger: 'border-danger-border bg-danger-bg text-danger-text',
  success: 'border-success-border bg-success-bg text-success-text',
};

const TONE_ICON_CLASS: Record<StepNoticeTone, string> = {
  info: 'text-info-solid',
  warning: 'text-warning-solid',
  danger: 'text-danger-solid',
  success: 'text-success-solid',
};

export interface StepNoticeProps {
  tone: StepNoticeTone;
  title?: string;
  /** Shows a spinner instead of the tone icon (work in progress). */
  busy?: boolean;
  /** `alert` for errors the user must notice at once; `status` (default) for the rest. */
  role?: 'status' | 'alert';
  className?: string;
  children?: ReactNode;
}

/** Inline notice box of the PB1 steps (semantic palette, never a toast, never colour-only). */
export function StepNotice({ tone, title, busy = false, role = 'status', className, children }: StepNoticeProps) {
  const Icon = tone === 'danger' ? CircleAlert : tone === 'warning' ? TriangleAlert : tone === 'success' ? ShieldCheck : Info;
  return (
    <div role={role} className={cx('type-caption flex items-start gap-2 rounded-xl border px-3 py-2.5', TONE_CLASS[tone], className)}>
      {busy ? (
        <Loader2 aria-hidden="true" className={cx('mt-0.5 size-4 shrink-0 animate-spin', TONE_ICON_CLASS[tone])} />
      ) : (
        <Icon aria-hidden="true" className={cx('mt-0.5 size-4 shrink-0', TONE_ICON_CLASS[tone])} />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className="break-words">{children}</div>}
      </div>
    </div>
  );
}
