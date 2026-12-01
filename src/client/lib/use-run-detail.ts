import { useCallback, useEffect, useRef, useState } from 'react';
import type { RunDetailResponse } from '@shared/types';
import { apiClient } from './api-client';
import { toApiError, type ApiError } from './api-error';

interface LoadedRun {
  runId: string;
  detail: RunDetailResponse;
}

interface Flight {
  generation: number;
  promise: Promise<void>;
  /** A refresh was asked while this request was in flight: run exactly one more. */
  rerun: boolean;
  /** Report failures to `onError` as background (true) or user-visible (false). */
  silent: boolean;
}

export interface RunDetailState {
  /** Detail of the selected run (null while the first load of that run is pending). */
  detail: RunDetailResponse | null;
  /** A user-visible (non-silent) load is in flight. */
  loading: boolean;
  error: ApiError | null;
  /** Re-reads the selected run. Silent refreshes never toast. */
  refresh: (silent?: boolean) => Promise<void>;
}

/**
 * Detail of the selected run as the current persona sees it (masking depends on the role).
 * At most one GET per (run, persona) is in flight: refreshes asked meanwhile (SSE bursts, the 1.5s
 * fallback poll, actions) merge into one follow-up request, so they never pile up (F4). Answers that
 * belong to a previous run or persona are dropped, so fast ticket switching cannot show stale data.
 */
export function useRunDetail(
  runId: string | null,
  personaId: string,
  onError?: (error: ApiError, silent: boolean) => void,
): RunDetailState {
  const [loaded, setLoaded] = useState<LoadedRun | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const keyRef = useRef({ runId, personaId });
  const generationRef = useRef(0);
  const flightRef = useRef<Flight | null>(null);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const fetchOnce = useCallback(async (generation: number, silent: boolean): Promise<void> => {
    const { runId: rid, personaId: pid } = keyRef.current;
    if (!rid) return;
    try {
      const detail = await apiClient.getRunDetail(rid, pid);
      if (generationRef.current !== generation) return;
      setLoaded({ runId: rid, detail });
      setError(null);
    } catch (err) {
      if (generationRef.current !== generation) return;
      const apiErr = toApiError(err);
      setError(apiErr);
      onErrorRef.current?.(apiErr, silent);
    }
  }, []);

  const refresh = useCallback(
    (silent: boolean = true): Promise<void> => {
      if (!keyRef.current.runId) return Promise.resolve();
      const generation = generationRef.current;
      const current = flightRef.current;
      if (current && current.generation === generation) {
        current.rerun = true;
        current.silent = current.silent && silent;
        return current.promise;
      }
      const flight: Flight = { generation, promise: Promise.resolve(), rerun: false, silent };
      if (!silent) setLoading(true);
      flight.promise = (async () => {
        do {
          flight.rerun = false;
          const reportSilently = flight.silent;
          flight.silent = true;
          await fetchOnce(generation, reportSilently);
        } while (flight.rerun && generationRef.current === generation);
      })().finally(() => {
        if (flightRef.current !== flight) return;
        flightRef.current = null;
        setLoading(false);
      });
      flightRef.current = flight;
      return flight.promise;
    },
    [fetchOnce],
  );

  useEffect(() => {
    keyRef.current = { runId, personaId };
    generationRef.current += 1;
    flightRef.current = null;
    setError(null);
    if (!runId) {
      setLoading(false);
      return;
    }
    void refresh(false);
  }, [runId, personaId, refresh]);

  // A persona switch keeps the previous detail of the same run on screen until the re-read lands.
  const detail = loaded && loaded.runId === runId ? loaded.detail : null;
  return { detail, loading, error: runId ? error : null, refresh };
}
