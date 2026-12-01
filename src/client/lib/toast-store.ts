export type ToastTone = 'error' | 'warning' | 'success' | 'info';

export interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  message?: string;
  /** Machine error code shown in a mono chip (e.g. ERR_POLICY_BLOCKED). */
  code?: string;
}

const MAX_VISIBLE = 4;
const DEFAULT_DURATION_MS = 6000;

let toasts: readonly Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const timers = new Map<number, number>();

function emit(): void {
  for (const listener of listeners) listener();
}

function clearTimer(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    timers.delete(id);
  }
}

function scheduleDismiss(id: number, durationMs: number): void {
  clearTimer(id);
  timers.set(
    id,
    window.setTimeout(() => dismissToast(id), durationMs),
  );
}

export function dismissToast(id: number): void {
  clearTimer(id);
  const next = toasts.filter((t) => t.id !== id);
  if (next.length === toasts.length) return;
  toasts = next;
  emit();
}

/**
 * Shows a toast. An identical toast that is still visible only gets its timer refreshed, so a
 * failing background poll never stacks the same message.
 */
export function pushToast(input: Omit<Toast, 'id'>, durationMs: number = DEFAULT_DURATION_MS): number {
  const duplicate = toasts.find(
    (t) => t.tone === input.tone && t.title === input.title && t.message === input.message && t.code === input.code,
  );
  if (duplicate) {
    scheduleDismiss(duplicate.id, durationMs);
    return duplicate.id;
  }
  const toast: Toast = { ...input, id: nextId++ };
  const next = [...toasts, toast];
  for (const dropped of next.slice(0, Math.max(0, next.length - MAX_VISIBLE))) clearTimer(dropped.id);
  toasts = next.slice(-MAX_VISIBLE);
  scheduleDismiss(toast.id, durationMs);
  emit();
  return toast.id;
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getToastsSnapshot(): readonly Toast[] {
  return toasts;
}
