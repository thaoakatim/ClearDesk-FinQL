import { Activity, Bot, Database, type LucideIcon } from 'lucide-react';
import { Card } from '@client/components/ui';
import type { StatusTone } from '@client/lib/copy/status-labels';
import { cx } from '@client/lib/cx';
import { describeAiChain, describeHealth, type HealthItem, type HealthItemId } from './health-summary';
import { useProfileHealth } from './use-profile-health';

const HEALTH_ICONS: Readonly<Record<HealthItemId, LucideIcon>> = {
  database: Database,
  worker: Activity,
  ai: Bot,
};

/** The colour of the small status dot in front of a reading. */
const TONE_DOT: Readonly<Record<StatusTone, string>> = {
  success: 'bg-success-solid',
  warning: 'bg-warning-solid',
  danger: 'bg-danger-solid',
  info: 'bg-info-solid',
  brand: 'bg-momo-pink-plus1',
  neutral: 'bg-ink-disabled',
};

function HealthTile({ item }: { item: HealthItem }) {
  const Icon = HEALTH_ICONS[item.id];
  return (
    <div title={item.detail} className="min-w-0 rounded-squircle bg-subtle px-3 py-2">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
        <Icon aria-hidden="true" className="size-3.5 shrink-0" />
        {item.label}
      </div>
      <div className="mt-0.5 flex items-start gap-1.5 text-[12.5px] font-semibold leading-snug text-ink">
        <span aria-hidden="true" className={cx('mt-[5px] size-2 shrink-0 rounded-full', TONE_DOT[item.tone])} />
        {item.value}
      </div>
    </div>
  );
}

/**
 * "Tình trạng hệ thống": the three readings of the health check as plain sentences ("Cơ sở dữ liệu: kết nối tốt"), shown as
 * three tiles in a row when the card is wide enough, with the order in which the AI providers are tried next to the title.
 * The reading refreshes every 15 seconds (use-profile-health.ts).
 */
export function SystemHealthCard() {
  const { health, status } = useProfileHealth();
  const checks = health?.checks ?? null;

  return (
    <Card as="section" aria-labelledby="profile-health-title" padding="none" className="@container space-y-2.5 p-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 id="profile-health-title" className="type-h2 text-ink">
          Tình trạng hệ thống
        </h2>
        {checks && <p className="type-caption text-ink-muted">Thứ tự dùng AI: {describeAiChain(checks)}</p>}
      </div>

      {checks ? (
        <div className="space-y-1.5" aria-live="polite">
          <div className="grid gap-2 @lg:grid-cols-3">
            {describeHealth(checks).map((item) => (
              <HealthTile key={item.id} item={item} />
            ))}
          </div>
          {status === 'error' && (
            <p role="status" className="type-caption px-1 text-warning-text">
              Không cập nhật được lần gần nhất, đang hiển thị số liệu cũ.
            </p>
          )}
        </div>
      ) : (
        <p role="status" className="type-caption rounded-squircle bg-subtle px-3 py-2 text-ink-muted">
          {status === 'error' ? 'Chưa đọc được tình trạng hệ thống. Sẽ thử lại sau 15 giây.' : 'Đang đọc tình trạng hệ thống…'}
        </p>
      )}
    </Card>
  );
}
