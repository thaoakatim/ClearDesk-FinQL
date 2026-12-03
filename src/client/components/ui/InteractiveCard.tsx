import type { ComponentPropsWithoutRef, MouseEvent } from 'react';
import { cx } from '@client/lib/cx';
import { CARD_PADDING_CLASS, type CardPadding, type CardSurface } from './Card';

interface InteractiveCardOwnProps {
  padding?: CardPadding;
  /** Resting background. Default `surface` (#FFFFFF); `subtle` (#F9FAFB) turns white on hover. */
  surface?: CardSurface;
  /** Persistent "chosen" look (pink border and blush fill). When defined, sets `aria-pressed` on the button form. */
  selected?: boolean;
  /** Dims to 55%, ignores clicks and drops out of the tab order. */
  disabled?: boolean;
}

export type InteractiveCardButtonProps = InteractiveCardOwnProps &
  Omit<ComponentPropsWithoutRef<'button'>, 'disabled'> & { href?: undefined };

export type InteractiveCardAnchorProps = InteractiveCardOwnProps &
  Omit<ComponentPropsWithoutRef<'a'>, 'href'> & { href: string };

export type InteractiveCardProps = InteractiveCardButtonProps | InteractiveCardAnchorProps;

/**
 * Clickable card (feature tile, ticket row, sample tile). Renders a `<button>`, or an `<a>` when `href` is set.
 * Hover lifts 2px with a pink border and shadow; pressed state turns the border #A50064. Use `Card` for static content.
 */
export function InteractiveCard(props: InteractiveCardProps) {
  const { padding = 'md', surface = 'surface', selected, disabled = false, className, children, ...rest } = props;
  const isSelected = selected === true;

  const classes = cx(
    'block w-full rounded-card border text-left shadow-card transition-momo',
    'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1',
    CARD_PADDING_CLASS[padding],
    isSelected ? 'border-momo-pink-plus2 bg-momo-pink-minus2/60' : 'border-momo-pink-minus1/85 ring-1 ring-momo-pink-minus2/80',
    !isSelected && (surface === 'subtle' ? 'bg-subtle' : 'bg-surface'),
    disabled
      ? 'cursor-not-allowed opacity-55'
      : cx(
          'cursor-pointer hover:-translate-y-0.5 hover:shadow-card-hover',
          'active:translate-y-0 active:border-momo-pink-plus2 active:bg-momo-pink-minus2/60',
          !isSelected && 'hover:border-momo-pink-plus1',
          !isSelected && surface === 'subtle' && 'hover:bg-surface',
        ),
    className,
  );

  if (rest.href !== undefined) {
    const { onClick, tabIndex, ...anchorRest } = rest;
    const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
      if (disabled) {
        event.preventDefault();
        return;
      }
      onClick?.(event);
    };
    return (
      <a
        {...anchorRest}
        className={classes}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : tabIndex}
        onClick={handleClick}
      >
        {children}
      </a>
    );
  }

  const { type = 'button', ...buttonRest } = rest;
  return (
    <button
      {...buttonRest}
      type={type}
      className={classes}
      disabled={disabled}
      aria-pressed={selected ?? buttonRest['aria-pressed']}
    >
      {children}
    </button>
  );
}
