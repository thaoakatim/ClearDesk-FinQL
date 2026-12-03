import { useSyncExternalStore } from 'react';

/**
 * One-shot hint from the Home hub to the "Trợ lý" tab (internal id `FINQL_CHAT`): "open the FinQL Console, focus the editor
 * and (optionally) preload a quick-test query". A tiny external store, so the hub can set it right before
 * `setHubTab('FINQL_CHAT')` and the tab view can read it when it mounts.
 *
 * Usage in the Trợ lý view (views/FinqlChatHubView.tsx):
 *   const intent = useFinqlIntent();
 *   <CopilotFinqlPane focusConsoleToken={intent?.token} initialQuickTest={intent?.quickTest ?? undefined} />
 *   // optional, once the pane has taken it: clearFinqlIntent();
 *
 * `token` changes on every `setFinqlIntent` call, so it can be passed straight to `focusConsoleToken`.
 */
export type FinqlIntentQuickTest = 'delete' | 'nd13';

export interface FinqlIntent {
  /** Quick-test query to load into the console editor (not run automatically); null = just focus the console. */
  readonly quickTest: FinqlIntentQuickTest | null;
  /** Changes with every request; never reused. */
  readonly token: number;
}

let current: FinqlIntent | null = null;
let lastToken = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Requests the FinQL Console. `token` defaults to the clock and is always larger than the previous one. */
export function setFinqlIntent(input: { quickTest: FinqlIntentQuickTest | null; token?: number }): void {
  const requested = input.token ?? Date.now();
  lastToken = requested > lastToken ? requested : lastToken + 1;
  current = { quickTest: input.quickTest, token: lastToken };
  emit();
}

/** Drops a pending intent (call it after the assistant pane has used it, so later visits start clean). */
export function clearFinqlIntent(): void {
  if (current === null) return;
  current = null;
  emit();
}

export function getFinqlIntent(): FinqlIntent | null {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Current intent, or null when none is pending. Re-renders when it changes. */
export function useFinqlIntent(): FinqlIntent | null {
  return useSyncExternalStore(subscribe, getFinqlIntent, getFinqlIntent);
}
