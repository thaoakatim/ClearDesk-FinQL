import type { Response } from 'express';
import type { ActorRole, SseEvent } from '@shared/types';
import { applyRbacPiiMask } from '@server/finql/pii-masker';

/** Streams one demo session may hold open; a 6th connection closes the oldest (H8-d). */
export const MAX_STREAMS_PER_SESSION = 5;

interface Subscriber {
  res: Response;
  sessionId: string;
  runId: string;
  role: ActorRole;
}

class SseHub {
  // Set iteration follows insertion order, so the first match of a session is its oldest stream.
  private readonly subscribers = new Set<Subscriber>();

  subscribe(res: Response, sessionId: string, runId: string, role: ActorRole): () => void {
    const sameSession = [...this.subscribers].filter((s) => s.sessionId === sessionId);
    for (const oldest of sameSession.slice(0, Math.max(0, sameSession.length - MAX_STREAMS_PER_SESSION + 1))) {
      this.drop(oldest, true);
    }

    const sub: Subscriber = { res, sessionId, runId, role };
    this.subscribers.add(sub);
    res.on('error', () => this.drop(sub, false));
    return () => this.drop(sub, false);
  }

  publish(sessionId: string, runId: string, event: SseEvent): void {
    for (const sub of this.subscribers) {
      if (sub.sessionId !== sessionId || sub.runId !== runId) {
        continue;
      }
      // Mask-on-Read per subscriber role right before pushing SSE frame
      const maskedPayload = applyRbacPiiMask(event.payload, sub.role);
      this.write(sub, `event: ${event.type}\ndata: ${JSON.stringify({ type: event.type, payload: maskedPayload })}\n\n`);
    }
  }

  heartbeat(): void {
    for (const sub of this.subscribers) {
      this.write(sub, ': ping\n\n');
    }
  }

  countForSession(sessionId: string): number {
    let count = 0;
    for (const sub of this.subscribers) if (sub.sessionId === sessionId) count++;
    return count;
  }

  /** A dead connection is removed instead of throwing into the publisher (e.g. a Saga step). */
  private write(sub: Subscriber, frame: string): void {
    if (sub.res.writableEnded || sub.res.destroyed) {
      this.drop(sub, false);
      return;
    }
    try {
      sub.res.write(frame);
    } catch (err) {
      console.warn(`[SSE] Dropping subscriber of run ${sub.runId} after write error:`, err);
      this.drop(sub, false);
    }
  }

  private drop(sub: Subscriber, end: boolean): void {
    if (!this.subscribers.delete(sub)) return;
    if (!end) return;
    try {
      sub.res.end();
    } catch (err) {
      console.warn(`[SSE] Could not close evicted stream of run ${sub.runId}:`, err);
    }
  }
}

export const sseHub = new SseHub();
