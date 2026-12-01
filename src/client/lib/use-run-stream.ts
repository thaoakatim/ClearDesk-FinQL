import { useEffect, useRef, useState } from 'react';
import type { SseEvent } from '@shared/types';
import { getConnectivityStatus, reportNetworkSuccess, reportServerRestarting, subscribeConnectivity } from './connectivity';
import { USE_MOCK } from './env';
import { getOrCreateDemoSessionId } from './session';

export type StreamStatus = 'idle' | 'connecting' | 'open' | 'reconnecting';

/** Why a run refresh was asked: an SSE event type, the fallback poll, or a catch-up after reconnect. */
export type RefreshReason = 'task.updated' | 'saga.step' | 'run.updated' | 'audit.appended' | 'poll' | 'reconnect';

export interface RunStreamHandlers {
  onEvent?: (event: SseEvent) => void;
  /** Debounced: one call per burst of events, with every reason of the burst. */
  onRefresh: (reasons: ReadonlySet<RefreshReason>) => void;
}

export interface RunStreamOptions {
  url: string;
  onEvent: (event: SseEvent) => void;
  onRefresh: (reasons: ReadonlySet<RefreshReason>) => void;
  onStatus: (status: StreamStatus) => void;
  /** Injectable for tests; defaults to the browser EventSource. */
  createEventSource?: (url: string) => EventSource;
}

const LISTENED_TYPES: readonly SseEvent['type'][] = [
  'task.updated',
  'saga.step',
  'copilot.progress',
  'run.updated',
  'audit.appended',
  'server.shutdown',
];

export const REFRESH_DEBOUNCE_MS = 250;
/** A continuous stream of events still refreshes at least this often. */
export const REFRESH_MAX_WAIT_MS = 1000;
export const FALLBACK_POLL_MS = 1500;
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 15_000;
export const RESTART_RECONNECT_MS = 1500;
/** A connection that stayed open this long resets the backoff. */
const STABLE_CONNECTION_MS = 10_000;

function isRefreshReason(type: SseEvent['type']): type is Exclude<RefreshReason, 'poll' | 'reconnect'> {
  return type === 'task.updated' || type === 'saga.step' || type === 'run.updated' || type === 'audit.appended';
}

function parseEvent(raw: unknown): SseEvent | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed !== null && typeof parsed === 'object' && 'type' in parsed ? (parsed as SseEvent) : null;
  } catch (err) {
    console.warn('[SSE] Bỏ qua frame không phải JSON:', err);
    return null;
  }
}

/**
 * Connection state machine of one run stream, independent of React. At most one EventSource is
 * open at any time. On error or `server.shutdown` it polls every 1.5s and reconnects with
 * exponential backoff (1s → 15s, reset when connectivity comes back); the poll stops on reopen.
 * Events that need a run re-read are debounced (250ms, at most 1s apart). Returns `dispose`.
 */
export function startRunStream(options: RunStreamOptions): () => void {
  const createEventSource = options.createEventSource ?? ((url: string) => new EventSource(url));
  let disposed = false;
  let source: EventSource | null = null;
  let openedAt = 0;
  let everOpened = false;
  let attempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let burstStartedAt = 0;
  let pendingReasons = new Set<RefreshReason>();

  const flushRefresh = () => {
    debounceTimer = null;
    const reasons = pendingReasons;
    pendingReasons = new Set();
    options.onRefresh(reasons);
  };

  const scheduleRefresh = (reason: RefreshReason) => {
    pendingReasons.add(reason);
    const now = Date.now();
    if (debounceTimer === null) {
      burstStartedAt = now;
    } else {
      clearTimeout(debounceTimer);
    }
    const wait = Math.max(0, Math.min(REFRESH_DEBOUNCE_MS, REFRESH_MAX_WAIT_MS - (now - burstStartedAt)));
    debounceTimer = setTimeout(flushRefresh, wait);
  };

  const startPolling = () => {
    if (pollTimer !== null) return;
    pollTimer = setInterval(() => options.onRefresh(new Set<RefreshReason>(['poll'])), FALLBACK_POLL_MS);
  };

  const stopPolling = () => {
    if (pollTimer === null) return;
    clearInterval(pollTimer);
    pollTimer = null;
  };

  const closeSource = () => {
    if (!source) return;
    source.close();
    source = null;
  };

  const scheduleReconnect = (delayMs?: number) => {
    if (disposed || reconnectTimer !== null) return;
    const backoff = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** attempt);
    const delay = delayMs ?? backoff + Math.floor(Math.random() * 400);
    attempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  };

  const handleDown = (serverRestarting: boolean) => {
    if (openedAt && Date.now() - openedAt >= STABLE_CONNECTION_MS) attempt = 0;
    openedAt = 0;
    closeSource();
    if (disposed) return;
    options.onStatus('reconnecting');
    if (serverRestarting) reportServerRestarting();
    startPolling();
    scheduleReconnect(serverRestarting ? RESTART_RECONNECT_MS : undefined);
  };

  const handleMessage = (es: EventSource, type: SseEvent['type'], evt: MessageEvent) => {
    if (source !== es) return;
    if (type === 'server.shutdown') {
      console.info('[SSE] Máy chủ báo khởi động lại, sẽ kết nối lại.');
      handleDown(true);
      return;
    }
    const event = parseEvent(evt.data);
    if (!event) return;
    options.onEvent(event);
    if (isRefreshReason(type)) scheduleRefresh(type);
  };

  function connect(): void {
    if (disposed) return;
    options.onStatus(everOpened ? 'reconnecting' : 'connecting');
    const es = createEventSource(options.url);
    source = es;
    es.onopen = () => {
      if (source !== es) return;
      const isReconnect = everOpened || attempt > 0;
      everOpened = true;
      openedAt = Date.now();
      options.onStatus('open');
      stopPolling();
      reportNetworkSuccess();
      // Events published while the stream was down are lost: read the run once to catch up.
      if (isReconnect) scheduleRefresh('reconnect');
    };
    es.onerror = () => {
      if (source !== es) return;
      handleDown(false);
    };
    for (const type of LISTENED_TYPES) {
      es.addEventListener(type, (evt: MessageEvent) => handleMessage(es, type, evt));
    }
  }

  // Back online (health check or any request succeeded): skip the remaining backoff.
  const unsubscribeConnectivity = subscribeConnectivity(() => {
    if (getConnectivityStatus() !== 'online' || source !== null || reconnectTimer === null) return;
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    attempt = 0;
    connect();
  });

  connect();

  return () => {
    disposed = true;
    unsubscribeConnectivity();
    closeSource();
    stopPolling();
    if (reconnectTimer !== null) clearTimeout(reconnectTimer);
    if (debounceTimer !== null) clearTimeout(debounceTimer);
  };
}

/**
 * Live updates of one run (F4). Exactly one EventSource per (run, persona): the handlers live in a
 * ref, so re-renders never reconnect; only a different run or persona opens a new stream.
 */
export function useRunStream(runId: string | null, personaId: string, handlers: RunStreamHandlers): StreamStatus {
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });
  const [status, setStatus] = useState<StreamStatus>('idle');

  useEffect(() => {
    if (!runId || USE_MOCK) {
      setStatus('idle');
      return undefined;
    }
    const url =
      `/api/runs/${encodeURIComponent(runId)}/stream` +
      `?session=${encodeURIComponent(getOrCreateDemoSessionId())}&persona=${encodeURIComponent(personaId)}`;
    return startRunStream({
      url,
      onEvent: (event) => handlersRef.current.onEvent?.(event),
      onRefresh: (reasons) => handlersRef.current.onRefresh(reasons),
      onStatus: setStatus,
    });
  }, [runId, personaId]);

  return status;
}
