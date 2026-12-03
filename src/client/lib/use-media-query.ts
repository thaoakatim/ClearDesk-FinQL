import { useCallback, useSyncExternalStore } from 'react';

/**
 * Live result of a CSS media query, for example `(min-width: 1024px)`. Re-renders when the answer changes.
 * Use it only when the markup itself must differ (popover on desktop, bottom sheet on mobile);
 * everything else belongs in Tailwind breakpoints.
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  const getSnapshot = useCallback(() => window.matchMedia(query).matches, [query]);
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
