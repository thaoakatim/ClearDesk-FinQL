import type { ComponentPropsWithRef, ReactNode } from 'react';
import { cx } from '@client/lib/cx';

export type ButtonVariant = 'primary' | 'danger' | 'secondary-brand' | 'outline' | 'back' | 'ghost' | 'exit';
/**
 * sm = 36px / radius 10 (Exit), md = 40px / radius 10 (secondary brand), lg = 44px / radius 12 (modal footers),
 * xl = 48px (46px from 768px up) / radius 12 (wizard action bar).
 */
export type ButtonSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: 'h-9 rounded-[10px] px-3 text-[13px] gap-1.5',
  md: 'h-10 rounded-[10px] px-4 text-sm gap-1.5',
  lg: 'h-11 rounded-xl px-4 text-sm gap-2',
  xl: 'h-12 rounded-xl px-5 text-[15px] gap-2 md:h-[46px]',
};

/** Resting, hover and pressed looks per variant. Hover and pressed apply only while the button is enabled. */
const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: cx(
    'border-transparent bg-momo-pink-plus2 font-bold tracking-[0.01em] text-white shadow-cta',
    'enabled:hover:-translate-y-px enabled:hover:bg-momo-pink-hover enabled:hover:shadow-cta-hover',
    'enabled:active:translate-y-0 enabled:active:bg-momo-pink-active',
  ),
  danger: cx(
    'border-transparent bg-danger-solid font-bold tracking-[0.01em] text-white shadow-[0_4px_12px_rgba(217,45,32,0.24)]',
    'enabled:hover:-translate-y-px enabled:hover:bg-danger-hover enabled:hover:shadow-[0_6px_16px_rgba(217,45,32,0.3)]',
    'enabled:active:translate-y-0 enabled:active:bg-[#912018]',
  ),
  'secondary-brand': cx(
    'border-momo-pink-minus1 bg-momo-pink-minus2 font-semibold text-momo-pink-plus2',
    'enabled:hover:border-momo-pink-plus1 enabled:hover:bg-momo-pink-minus1/60 enabled:hover:text-momo-pink-hover',
    'enabled:active:bg-momo-pink-minus1',
  ),
  outline: cx(
    'border-line-strong bg-surface font-semibold text-ink',
    'enabled:hover:border-ink-disabled enabled:hover:bg-subtle',
    'enabled:active:bg-canvas',
  ),
  back: cx(
    'border-transparent bg-back-btn font-semibold text-[#344054]',
    'enabled:hover:bg-back-btn-hover enabled:hover:text-ink',
    'enabled:active:bg-back-btn-active',
  ),
  ghost: cx(
    'border-transparent bg-transparent font-semibold text-ink-secondary',
    'enabled:hover:bg-canvas enabled:hover:text-ink',
    'enabled:active:bg-back-btn',
  ),
  exit: cx(
    'border-line bg-canvas font-semibold text-[#344054]',
    'enabled:hover:border-danger-border enabled:hover:bg-danger-bg enabled:hover:text-danger-text',
    'enabled:active:bg-[#FEE4E2]',
  ),
};

/** Disabled look. Primary and danger use the spec's grey block; `back` uses #F4F5F7; the rest dim to 50%. */
const DISABLED_CLASS: Record<ButtonVariant, string> = {
  primary: 'disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled disabled:text-ink-disabled disabled:shadow-none',
  danger: 'disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled disabled:text-ink-disabled disabled:shadow-none',
  'secondary-brand': 'disabled:cursor-not-allowed disabled:opacity-50',
  outline: 'disabled:cursor-not-allowed disabled:opacity-50',
  back: 'disabled:cursor-not-allowed disabled:bg-canvas disabled:text-ink-disabled',
  ghost: 'disabled:cursor-not-allowed disabled:opacity-50',
  exit: 'disabled:cursor-not-allowed disabled:opacity-50',
};

export interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner in place of `leftIcon`, sets `aria-busy` and disables the button. */
  loading?: boolean;
  /** Stretches to the width of the container. */
  fullWidth?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

/** MoMo button. Forwards `ref` and every native button prop; `type` defaults to `button`. */
export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  leftIcon,
  rightIcon,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      data-destructive={variant === 'danger' ? 'true' : undefined}
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex select-none items-center justify-center whitespace-nowrap border transition-momo',
        'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
        SIZE_CLASS[size],
        VARIANT_CLASS[variant],
        DISABLED_CLASS[variant],
        fullWidth && 'w-full',
        className,
      )}
    >
      {loading ? <Spinner /> : leftIcon}
      {children}
      {rightIcon}
    </button>
  );
}
