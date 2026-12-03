import { Card } from '@client/components/ui';
import { cx } from '@client/lib/cx';

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={cx('animate-pulse rounded bg-back-btn', className)} />;
}

/** Placeholder of a card with a title line and a few text lines. */
export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <Card aria-hidden="true" padding="sm" className="space-y-2">
      <SkeletonBlock className="h-3.5 w-1/3" />
      {Array.from({ length: lines }, (_, i) => (
        <SkeletonBlock key={i} className={`h-2.5 ${i % 2 === 0 ? 'w-full' : 'w-4/5'}`} />
      ))}
    </Card>
  );
}

export function LoadingLabel({ text }: { text: string }) {
  return (
    <div role="status" className="type-caption animate-pulse text-ink-muted">
      {text}
    </div>
  );
}
