import { useCallback, useEffect, useRef, useState } from 'react';
import type { HealthResponse } from '@shared/types';

export type ProfileHealthStatus = 'loading' | 'ok' | 'error';

export interface ProfileHealth {
  /** Last successful /api/health body (kept on screen when a later poll fails). */
  health: HealthResponse | null;
  status: ProfileHealthStatus;
  refresh: () => void;
}

const POLL_INTERVAL_MS = 15_000;

function isHealthResponse(value: unknown): value is HealthResponse {
  if (value === null || typeof value !== 'object') return false;
  const checks = (value as { checks?: unknown }).checks;
  return checks !== null && typeof checks === 'object';
}

/**
 * Polls GET /api/health on mount and every 15s. A 503 "degraded" body is still a valid reading
 * (that is how a stalled worker shows up). Network or parse failures never throw: the last good
 * reading stays and `status` becomes `error` until the next success.
 */
export function useProfileHealth(): ProfileHealth {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [status, setStatus] = useState<ProfileHealthStatus>('loading');
  const inFlight = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    try {
      const res = await fetch('/api/health', {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      const body: unknown = await res.json();
      if (controller.signal.aborted) return;
      if (isHealthResponse(body)) {
        setHealth(body);
        setStatus('ok');
      } else {
        setStatus('error');
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      console.debug('[Profile] Không đọc được tình trạng hệ thống:', err);
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
      inFlight.current?.abort();
    };
  }, [load]);

  const refresh = useCallback(() => void load(), [load]);

  return { health, status, refresh };
}
