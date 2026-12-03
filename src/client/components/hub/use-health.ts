import { useCallback, useEffect, useRef, useState } from 'react';
import type { HealthResponse } from '@shared/types';

export type { HealthResponse } from '@shared/types';

export type HealthState = 'loading' | 'online' | 'offline';

export interface UseHealthOptions {
  /** Poll period. Default 30 000 ms. */
  intervalMs?: number;
  /** Abort a request that takes longer. Default 4 000 ms. */
  timeoutMs?: number;
}

export interface UseHealthResult {
  /** Last good `/api/health` body (also kept while a later poll fails); null before the first answer. */
  health: HealthResponse | null;
  /** `online` = the last poll got a health body (200 ok or 503 degraded), `offline` = it failed, `loading` = no poll finished yet. */
  state: HealthState;
  /** Polls now (for example after the user presses a "refresh" control). */
  refresh: () => void;
}

const DEFAULT_INTERVAL_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 4_000;

/** Minimal shape check: the body is an object with a `checks` object. */
export function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== 'object' || value === null) return false;
  const checks = (value as { checks?: unknown }).checks;
  return typeof checks === 'object' && checks !== null && typeof (checks as { aiProvider?: unknown }).aiProvider === 'string';
}

/**
 * Polls GET /api/health on mount and every `intervalMs` (skipped while the tab is hidden), with plain `fetch`
 * and a timeout. Stops and aborts on unmount. A failed poll flips `state` to `offline` and keeps the last body.
 */
export function useHealth(options: UseHealthOptions = {}): UseHealthResult {
  const { intervalMs = DEFAULT_INTERVAL_MS, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [state, setState] = useState<HealthState>('loading');
  const pollRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    let disposed = false;
    let controller: AbortController | null = null;

    const poll = async (): Promise<void> => {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const timer = window.setTimeout(() => current.abort(), timeoutMs);
      try {
        const res = await fetch('/api/health', {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
          signal: current.signal,
        });
        const body: unknown = await res.json();
        if (disposed || controller !== current) return;
        if (isHealthResponse(body)) {
          setHealth(body);
          setState('online');
        } else {
          setState('offline');
        }
      } catch {
        // Unreachable, timed out, aborted by a newer poll or a non-JSON body: shown as `offline` (a newer poll wins).
        if (disposed || controller !== current) return;
        setState('offline');
      } finally {
        window.clearTimeout(timer);
      }
    };

    pollRef.current = poll;
    void poll();
    const interval = window.setInterval(() => {
      if (!document.hidden) void poll();
    }, intervalMs);

    return () => {
      disposed = true;
      pollRef.current = null;
      window.clearInterval(interval);
      controller?.abort();
    };
  }, [intervalMs, timeoutMs]);

  const refresh = useCallback(() => {
    void pollRef.current?.();
  }, []);

  return { health, state, refresh };
}
