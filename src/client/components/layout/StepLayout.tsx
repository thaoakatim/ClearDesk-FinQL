import type { ComponentPropsWithoutRef, ElementType } from 'react';
import { cx } from '@client/lib/cx';

/**
 * Column split of a workflow screen from `desk` (>= 1024px wide and >= 560px tall):
 * `6:4` and `3:2` are the same 60/40 split (the plan uses both spellings), `1:1` two equal columns, `single` one column.
 */
export type StepGridCols = '6:4' | '3:2' | '1:1' | 'single';

/** Written out in full so the Tailwind scanner finds each class. `minmax(0, ...)` lets a pane shrink below its content. */
const GRID_COLS_CLASS: Readonly<Record<StepGridCols, string>> = {
  '6:4': 'desk:grid-cols-[minmax(0,6fr)_minmax(0,4fr)]',
  '3:2': 'desk:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]',
  '1:1': 'desk:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]',
  single: 'desk:grid-cols-[minmax(0,1fr)]',
};

export interface StepGridProps extends ComponentPropsWithoutRef<'div'> {
  cols: StepGridCols;
}

/**
 * Body of a workflow screen (plan 05, section 1): the `StepPane`s of one screen side by side.
 * - Below `desk`: the panes stack in one column and the page scrolls as usual.
 * - From `desk`: a CSS grid exactly as tall as the screen body (`h-full` of the wizard frame, one row, `min-h-0`), so each
 *   `StepPane` scrolls on its own and the page never does. Rule for the screen: `StepGrid` is the root of the step, or
 *   the child that takes the rest of a flex column (`<div className="flex h-full min-h-0 flex-col gap-3">`, a banner,
 *   then `<StepGrid className="flex-1" ...>`). Keep every wrapper between the frame and the grid `h-full`.
 */
export function StepGrid({ cols, className, children, ...rest }: StepGridProps) {
  return (
    <div
      {...rest}
      className={cx(
        'flex flex-col gap-3',
        'desk:grid desk:h-full desk:min-h-0 desk:grid-rows-[minmax(0,1fr)]',
        GRID_COLS_CLASS[cols],
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface StepPaneProps extends ComponentPropsWithoutRef<'div'> {
  /** Element to render: `div` (default), `section` or `aside`. Give a `section` an `aria-label`. */
  as?: ElementType;
}

/**
 * One column of a `StepGrid`. Its cards stack with 12px between them. From `desk` it is `min-h-0` and scrolls inside
 * itself (`overflow-y-auto`); the 4px padding (cancelled by a -4px margin) keeps card shadows and focus rings from being
 * clipped at the pane edge.
 */
export function StepPane({ as: Tag = 'div', className, children, ...rest }: StepPaneProps) {
  return (
    <Tag
      {...rest}
      className={cx(
        'min-w-0 space-y-3',
        'desk:-m-1 desk:min-h-0 desk:overflow-y-auto desk:p-1 desk:[scrollbar-color:#d0d5dd_transparent] desk:[scrollbar-width:thin]',
        className,
      )}
    >
      {children}
    </Tag>
  );
}
