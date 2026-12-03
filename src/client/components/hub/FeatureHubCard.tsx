import {
  Activity,
  FileCheck2,
  FlaskConical,
  GitMerge,
  LockKeyhole,
  ScanSearch,
  ShieldAlert,
  Smartphone,
  type LucideIcon,
} from 'lucide-react';
import { IconTile, InteractiveCard } from '@client/components/ui';
import { FEATURE_NEW_BADGE } from '@client/lib/copy/terms';
import type { FeatureTileId, FeatureTileSpec } from './hub-logic';

const TILE_ICON: Record<FeatureTileId, LucideIcon> = {
  pb1: GitMerge,
  pb2: ScanSearch,
  pb3: ShieldAlert,
  pb4: FileCheck2,
  handoff: Smartphone,
  insider: LockKeyhole,
  scenarios: FlaskConical,
  audit: Activity,
};

export interface FeatureHubCardProps {
  /** Tiles to show (already filtered by the search). */
  tiles: readonly FeatureTileSpec[];
  /** True while a search query is active: shows the empty state when nothing matches. */
  searching: boolean;
  onSelect: (id: FeatureTileId) => void;
}

/**
 * The 8 feature tiles: an icon and a name each, no description. The grid is 2 columns on a phone, 4 from `sm`,
 * and on a screen that fits the page (`desk:`) it is 4 by 2 and stretches to the height the page leaves it.
 */
export function FeatureHubCard({ tiles, searching, onSelect }: FeatureHubCardProps) {
  return (
    <section aria-labelledby="hub-feature-title" className="flex min-h-0 flex-col">
      <h2 id="hub-feature-title" className="sr-only">
        Chức năng
      </h2>

      {tiles.length === 0 ? (
        <p
          role="status"
          className="type-body rounded-tile border border-dashed border-line-strong bg-subtle p-6 text-center text-ink-muted"
        >
          {searching ? 'Không có chức năng nào khớp với từ khóa tìm kiếm.' : 'Chưa có chức năng để hiển thị.'}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:gap-4 desk:min-h-0 desk:flex-1 desk:grid-rows-2">
          {tiles.map((tile) => (
            <li key={tile.id} className="relative flex min-h-0">
              <InteractiveCard
                padding="none"
                onClick={() => onSelect(tile.id)}
                aria-label={tile.isNew ? `${tile.title}. Mới` : tile.title}
                className="flex! min-h-[112px] flex-1 flex-col items-center justify-center gap-3 px-3 py-4 text-center! lg:gap-4"
              >
                <IconTile
                  icon={TILE_ICON[tile.id]}
                  size={48}
                  tint={tile.tint}
                  className="lg:size-16 lg:rounded-[18px] lg:[&>svg]:size-8"
                />
                <span className="text-[13px] font-semibold leading-[1.35] text-ink lg:text-base">{tile.title}</span>
              </InteractiveCard>
              {tile.isNew ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2.5 top-2.5 rounded-full bg-momo-pink-plus1 px-1.5 py-0.5 text-[10px] font-bold leading-none tracking-[0.02em] text-white"
                >
                  {FEATURE_NEW_BADGE}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
