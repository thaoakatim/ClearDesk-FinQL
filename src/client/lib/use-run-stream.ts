import { useEffect } from 'react';
import type { SseEvent, StaffRole } from '@shared/types';
import { getOrCreateDemoSessionId } from './session';

export function useRunStream(
  runId: string | null,
  role: StaffRole,
  onEvent: (event: SseEvent) => void,
  onFallbackPoll: () => void,
): void {
  useEffect(() => {
    if (!runId || import.meta.env.VITE_USE_MOCK === 'true') {
      return;
    }

    const sessionId = getOrCreateDemoSessionId();
    const url = `/api/runs/${encodeURIComponent(runId)}/stream?session=${encodeURIComponent(sessionId)}&role=${encodeURIComponent(role)}`;

    let pollTimer: number | null = null;
    const source = new EventSource(url);

    const handleType = (type: SseEvent['type']) => (evt: MessageEvent) => {
      try {
        const parsed = JSON.parse(evt.data) as SseEvent;
        onEvent(parsed);
      } catch {
        // ignore malformed heartbeat/comment frames
      }
      if (type === 'run.updated' || type === 'saga.step') {
        onFallbackPoll();
      }
    };

    const types: SseEvent['type'][] = [
      'task.updated',
      'saga.step',
      'copilot.progress',
      'run.updated',
      'audit.appended',
    ];
    for (const t of types) {
      source.addEventListener(t, handleType(t));
    }

    source.onerror = () => {
      source.close();
      if (pollTimer === null) {
        pollTimer = window.setInterval(onFallbackPoll, 1500);
      }
    };

    return () => {
      source.close();
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
    };
  }, [runId, role, onEvent, onFallbackPoll]);
}
