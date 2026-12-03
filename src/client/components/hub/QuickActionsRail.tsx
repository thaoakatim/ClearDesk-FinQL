import { ClipboardList, ScanLine, ShieldCheck, Zap, type LucideIcon } from 'lucide-react';
import { IconTile } from '@client/components/ui';
import {
  QUICK_ACTIONS_HEADING,
  QUICK_ACTION_ARIA_LABELS,
  QUICK_ACTION_LABELS,
  type QuickActionKey,
} from '@client/lib/copy/terms';

export type QuickActionId = QuickActionKey;

const QUICK_ACTIONS: readonly { id: QuickActionId; icon: LucideIcon }[] = [
  { id: 'scenarios', icon: Zap },
  { id: 'scan', icon: ScanLine },
  { id: 'finql', icon: ShieldCheck },
  { id: 'audit', icon: ClipboardList },
];

/**
 * The four quick actions. From `lg` they form a 240px column of full-width rows that shares the height of the
 * feature grid; below `lg` they are a row of four icon buttons with the label under each icon.
 */
export function QuickActionsRail({ onAction }: { onAction: (id: QuickActionId) => void }) {
  return (
    <section
      aria-labelledby="hub-quick-title"
      className="rounded-card border border-line bg-surface p-3 shadow-card lg:flex lg:min-h-0 lg:flex-col lg:p-4"
    >
      <h2
        id="hub-quick-title"
        className="sr-only lg:not-sr-only lg:mb-3 lg:text-[13px] lg:font-semibold lg:text-ink-secondary"
      >
        {QUICK_ACTIONS_HEADING}
      </h2>
      <div className="grid grid-cols-4 gap-2 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
        {QUICK_ACTIONS.map(({ id, icon }) => (
          <button
            key={id}
            type="button"
            aria-label={QUICK_ACTION_ARIA_LABELS[id]}
            onClick={() => onAction(id)}
            className="transition-momo flex min-h-[44px] flex-col items-center gap-2 rounded-squircle px-1 py-2 text-center hover:bg-momo-pink-minus2/60 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-momo-pink-minus1 active:bg-momo-pink-minus2 lg:min-h-[56px] lg:flex-1 lg:flex-row lg:justify-start lg:gap-3 lg:border lg:border-line lg:bg-subtle lg:px-3 lg:py-2 lg:text-left lg:hover:border-momo-pink-minus1"
          >
            <IconTile icon={icon} size={44} tint="brand" />
            <span className="text-xs font-semibold leading-[1.3] text-ink lg:text-sm">{QUICK_ACTION_LABELS[id]}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
