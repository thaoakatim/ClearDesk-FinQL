import { useEffect, useState } from 'react';

/**
 * The current time in ms, refreshed every `intervalMs` while `active` (default every second). While it is not active the
 * value stays where it was, so a finished ticket does not re-render every second for nothing.
 */
export function useNow(active: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [active, intervalMs]);

  return now;
}
