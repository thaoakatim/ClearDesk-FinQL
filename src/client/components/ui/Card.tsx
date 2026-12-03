import type { ComponentPropsWithoutRef, ElementType } from 'react';
import { cx } from '@client/lib/cx';

export type CardPadding = 'none' | 'sm' | 'md' | 'lg';
export type CardSurface = 'surface' | 'subtle';

export const CARD_PADDING_CLASS: Record<CardPadding, string> = {
  none: '',
  sm: 'p-3',
  md: 'p-4 md:p-5',
  lg: 'p-5 md:p-6',
};

export const CARD_SURFACE_CLASS: Record<CardSurface, string> = {
  surface: 'bg-surface',
  subtle: 'bg-subtle',
};

export interface CardProps extends ComponentPropsWithoutRef<'div'> {
  /** Rendered element, for example `section` or `article`. Defaults to `div`. */
  as?: ElementType;
  /** Inner padding. Default `md` (16px, 20px from 768px up). */
  padding?: CardPadding;
  /** Background. Default `surface` (#FFFFFF); `subtle` is #F9FAFB for inset boxes. */
  surface?: CardSurface;
}

/** Static reading surface (ledger, policy, brief). It never lifts or changes on hover. */
export function Card({ as: Tag = 'div', padding = 'md', surface = 'surface', className, children, ...rest }: CardProps) {
  return (
    <Tag
      className={cx(
        'rounded-card border border-momo-pink-minus1/85 shadow-card ring-1 ring-momo-pink-minus2/80',
        CARD_SURFACE_CLASS[surface],
        CARD_PADDING_CLASS[padding],
        className,
      )}
      {...rest}
    >
      {children}
    </Tag>
  );
}
