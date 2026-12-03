import type { ComponentPropsWithoutRef, ComponentType } from 'react';
import { cx } from '@client/lib/cx';

export type IconTileSize = 32 | 44 | 48;
export type IconTileTint = 'brand' | 'info' | 'danger' | 'success' | 'warning' | 'neutral' | 'solid';

/** Any icon component taking `size`, such as a lucide-react icon. */
export type IconTileIcon = ComponentType<{ size?: number | string; 'aria-hidden'?: boolean | 'true' | 'false' }>;

/** Spec radii: 44px tile = 12px, 48px tile = 14px; the 32px summary tile uses 10px. */
const SIZE_CLASS: Record<IconTileSize, { box: string; icon: number }> = {
  32: { box: 'size-8 rounded-[10px]', icon: 16 },
  44: { box: 'size-11 rounded-squircle', icon: 22 },
  48: { box: 'size-12 rounded-tile', icon: 24 },
};

const TINT_CLASS: Record<IconTileTint, string> = {
  brand: 'bg-momo-pink-minus2 text-momo-pink-plus2',
  info: 'bg-info-bg text-info-text',
  danger: 'bg-danger-bg text-danger-solid',
  success: 'bg-success-bg text-success-text',
  warning: 'bg-warning-bg text-warning-text',
  neutral: 'bg-canvas text-ink-secondary',
  solid: 'bg-momo-pink-plus2 text-white',
};

export interface IconTileProps extends Omit<ComponentPropsWithoutRef<'span'>, 'children'> {
  icon: IconTileIcon;
  /** Tile edge in px: 32 (summary), 44 (quick action), 48 (feature tile). Default 44. */
  size?: IconTileSize;
  /** Pastel tint of the tile and its icon. Default `brand`. */
  tint?: IconTileTint;
}

/** Squircle icon tile. The icon is decorative (`aria-hidden`); label the surrounding control instead. */
export function IconTile({ icon: Icon, size = 44, tint = 'brand', className, ...rest }: IconTileProps) {
  const dims = SIZE_CLASS[size];
  return (
    <span
      className={cx('inline-flex shrink-0 items-center justify-center', dims.box, TINT_CLASS[tint], className)}
      {...rest}
    >
      <Icon size={dims.icon} aria-hidden="true" />
    </span>
  );
}
