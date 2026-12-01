export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded bg-slate-800/80 ${className}`} />;
}

/** Placeholder of a card with a title line and a few text lines. */
export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-hidden="true" className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 space-y-2">
      <SkeletonBlock className="h-3.5 w-1/3" />
      {Array.from({ length: lines }, (_, i) => (
        <SkeletonBlock key={i} className={`h-2.5 ${i % 2 === 0 ? 'w-full' : 'w-4/5'}`} />
      ))}
    </div>
  );
}

export function LoadingLabel({ text }: { text: string }) {
  return (
    <div role="status" className="text-[11px] text-slate-400 animate-pulse">
      {text}
    </div>
  );
}
