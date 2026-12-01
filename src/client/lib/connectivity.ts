/**
 * Reachability of the API (F10), fed by every request: a network failure (or a proxy answering 5xx
 * for a dead backend) flips it to `offline`; any API answer flips it back to `online`.
 * `restarting` is set when the SSE stream announces `server.shutdown`.
 */
export type ConnectivityStatus = 'online' | 'offline' | 'restarting';

/** A success right after `server.shutdown` comes from the old process; keep the notice this long. */
const RESTART_NOTICE_MIN_MS = 2000;

let status: ConnectivityStatus = 'online';
let restartingSince = 0;
const listeners = new Set<() => void>();

function setStatus(next: ConnectivityStatus): void {
  if (status === next) return;
  status = next;
  for (const listener of listeners) listener();
}

export function getConnectivityStatus(): ConnectivityStatus {
  return status;
}

export function subscribeConnectivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function reportNetworkFailure(): void {
  if (status === 'online') setStatus('offline');
}

export function reportServerRestarting(): void {
  restartingSince = Date.now();
  setStatus('restarting');
}

export function reportNetworkSuccess(): void {
  if (status === 'restarting' && Date.now() - restartingSince < RESTART_NOTICE_MIN_MS) return;
  setStatus('online');
}
