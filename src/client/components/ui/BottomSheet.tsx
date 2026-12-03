import type { CSSProperties } from 'react';
import { cx } from '@client/lib/cx';
import { Overlay } from './Overlay';
import type { OverlayShellProps } from './Modal';

export interface BottomSheetProps extends OverlayShellProps {
  /** Show the small drag-handle bar above the content. Default true. */
  showHandle?: boolean;
  /**
   * From 768px up, show as a centered dialog (radius 20, scale-in) instead of a sheet.
   * `desktopWidth` (px, default 440) applies in that mode.
   */
  centerOnDesktop?: boolean;
  desktopWidth?: number;
}

/** Mobile bottom sheet: full width, top radius 20, 180ms slide-up, safe-area padding at the bottom. */
export function BottomSheet({
  showHandle = true,
  centerOnDesktop = false,
  desktopWidth = 440,
  className,
  children,
  ...overlay
}: BottomSheetProps) {
  const style = { '--sheet-width': `${desktopWidth}px` } as CSSProperties;
  return (
    <Overlay
      {...overlay}
      placement="bottom"
      containerClassName={cx('items-end justify-center', centerOnDesktop && 'md:items-center md:p-4')}
      panelClassName={cx(
        'w-full overflow-y-auto rounded-t-modal bg-surface pb-safe shadow-modal animate-momo-slide-up',
        centerOnDesktop
          ? 'max-h-[90dvh] md:max-h-[calc(100dvh-2rem)] md:max-w-(--sheet-width) md:rounded-modal md:pb-0 md:animate-momo-scale-in'
          : 'max-h-[90dvh] md:max-w-[560px]',
        className,
      )}
      panelStyle={style}
    >
      {showHandle ? (
        <div aria-hidden="true" className={cx('mx-auto mb-1 mt-2 h-1 w-10 rounded-full bg-line-strong', centerOnDesktop && 'md:hidden')} />
      ) : null}
      {children}
    </Overlay>
  );
}
