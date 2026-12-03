import type { Response } from 'express';
import type { ActorRole, SseEvent } from '@shared/types';
import { applyRbacPiiMask } from '@server/finql/pii-masker';

/** Streams one demo session may hold open; a 6th connection closes the oldest (H8-d). */
export const MAX_STREAMS_PER_SESSION = 5;

/** Shutdown waits at most this long for the final frames to reach the OS; a stuck client never blocks it. */
const SHUTDOWN_FLUSH_TIMEOUT_MS = 1_000;

interface Subscriber {
  res: Response;
  sessionId: string;
  runId: string;
  role: ActorRole;
  /** Persona id of the viewer (PII_UNMASKED_VIEW actor). */
  actorId: string;
}

/** A frame that carried data Tier 1 would only see masked, delivered to an unmasking role. */
export interface UnmaskedDelivery {
  sessionId: string;
  runId: string;
  role: ActorRole;
  actorId: string;
  eventType: SseEvent['type'];
}

class SseHub {
  // Set iteration follows insertion order, so the first match of a session is its oldest stream.
  private readonly subscribers = new Set<Subscriber>();
  private unmaskedAuditor: ((delivery: UnmaskedDelivery) => void) | null = null;

  /** Installed by the HTTP layer: audits Tier 2 deliveries (PII_UNMASKED_VIEW, source SSE). */
  setUnmaskedDeliveryAuditor(auditor: ((delivery: UnmaskedDelivery) => void) | null): void {
    this.unmaskedAuditor = auditor;
  }

  subscribe(res: Response, sessionId: string, runId: string, role: ActorRole, actorId = `role:${role}`): () => void {
    const sameSession = [...this.subscribers].filter((s) => s.sessionId === sessionId);
    for (const oldest of sameSession.slice(0, Math.max(0, sameSession.length - MAX_STREAMS_PER_SESSION + 1))) {
      this.drop(oldest, true);
    }

    const sub: Subscriber = { res, sessionId, runId, role, actorId };
    this.subscribers.add(sub);
    res.on('error', () => this.drop(sub, false));
    return () => this.drop(sub, false);
  }

  publish(sessionId: string, runId: string, event: SseEvent): void {
    let asTier1: string | null = null;
    for (const sub of this.subscribers) {
      if (sub.sessionId !== sessionId || sub.runId !== runId) {
        continue;
      }
      // Mask-on-Read per subscriber role right before pushing SSE frame
      const maskedPayload = applyRbacPiiMask(event.payload, sub.role);
      const serialized = JSON.stringify(maskedPayload);
      this.write(sub, `event: ${event.type}\ndata: ${JSON.stringify({ type: event.type, payload: maskedPayload })}\n\n`);

      if (sub.role === 'RISK_OPS_TIER2' && this.unmaskedAuditor) {
        asTier1 ??= JSON.stringify(applyRbacPiiMask(event.payload, 'CSKH_TIER1'));
        if (asTier1 !== serialized) {
          try {
            this.unmaskedAuditor({ sessionId, runId, role: sub.role, actorId: sub.actorId, eventType: event.type });
          } catch (err) {
            console.error(`[SSE] PII_UNMASKED_VIEW audit failed for run ${runId}:`, err);
          }
        }
      }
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

  /**
   * Graceful shutdown (H7): sends `server.shutdown` to every open stream, ends it and forgets it.
   * Resolves with the number of streams once their last frame was handed to the OS (or after
   * `flushTimeoutMs`), so destroying the sockets afterwards cannot drop the event.
   */
  async closeAll(reason: string, flushTimeoutMs = SHUTDOWN_FLUSH_TIMEOUT_MS): Promise<number> {
    const subs = [...this.subscribers];
    this.subscribers.clear();
    const event: SseEvent = { type: 'server.shutdown', payload: { reason } };
    const frame = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, flushTimeoutMs);
    });
    await Promise.race([Promise.all(subs.map((sub) => this.endWithFrame(sub, frame))), timeout]);
    clearTimeout(timer);
    return subs.length;
  }

  private endWithFrame(sub: Subscriber, frame: string): Promise<void> {
    return new Promise((resolve) => {
      if (sub.res.writableEnded || sub.res.destroyed) {
        resolve();
        return;
      }
      try {
        sub.res.once('close', () => resolve());
        sub.res.write(frame);
        sub.res.end(() => resolve());
      } catch (err) {
        console.warn(`[SSE] Could not send server.shutdown to a stream of run ${sub.runId}:`, err);
        resolve();
      }
    });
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
