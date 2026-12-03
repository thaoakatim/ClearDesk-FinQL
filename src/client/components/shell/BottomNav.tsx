import { Home, MessageSquareCode, UserCircle, type LucideIcon } from 'lucide-react';
import { NAV_ARIA_LABEL, TAB_ARIA_LABELS, TAB_LABELS } from '@client/lib/copy/terms';
import { cx } from '@client/lib/cx';
import { useNavigation, type HubTab } from '@client/navigation/navigation-context';

interface NavTabConfig {
  tab: HubTab;
  icon: LucideIcon;
  /** The center tab renders its icon on an elevated 44px squircle. */
  hero?: boolean;
}

const TABS: readonly NavTabConfig[] = [
  { tab: 'HOME', icon: Home },
  { tab: 'FINQL_CHAT', icon: MessageSquareCode, hero: true },
  { tab: 'PROFILE', icon: UserCircle },
];

/**
 * Fixed bottom navigation of Hub Mode (docs/ui-design-system.md §2): 68px + safe area, 3 equal tabs,
 * the center `Trợ lý` tab is an elevated squircle. On >= 768px the bar stays full width while the
 * tabs sit in a centered 560px container. Tab text comes from lib/copy/terms.ts.
 */
export function BottomNav() {
  const { hubTab, setHubTab } = useNavigation();

  return (
    <nav
      aria-label={NAV_ARIA_LABEL}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface shadow-nav pb-safe"
    >
      <div className="mx-auto grid h-[68px] w-full max-w-[560px] grid-cols-3 items-center px-2">
        {TABS.map(({ tab, icon: Icon, hero }) => {
          const active = hubTab === tab;
          return (
            <button
              key={tab}
              type="button"
              aria-label={TAB_ARIA_LABELS[tab]}
              aria-current={active ? 'page' : undefined}
              onClick={() => setHubTab(tab)}
              className={cx(
                'transition-momo focus-ring-momo mx-1 flex min-h-[44px] flex-col items-center justify-center rounded-xl py-0.5',
                active
                  ? 'bg-momo-pink-minus2 text-momo-pink-plus2'
                  : 'text-ink-muted hover:bg-momo-pink-minus2/60 hover:text-momo-pink-plus2',
              )}
            >
              {hero ? (
                <span
                  aria-hidden="true"
                  className={cx(
                    'transition-momo flex size-11 items-center justify-center rounded-[14px] shadow-hero-tab',
                    active ? 'bg-momo-pink-plus2 text-white' : 'bg-momo-pink-minus2 text-momo-pink-plus2',
                  )}
                >
                  <Icon size={22} strokeWidth={2} />
                </span>
              ) : (
                <Icon aria-hidden="true" size={22} strokeWidth={active ? 2.4 : 2} />
              )}
              <span className={cx('mt-[3px] text-[11px] leading-[1.2]', active ? 'font-bold' : 'font-medium')}>
                {TAB_LABELS[tab]}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
