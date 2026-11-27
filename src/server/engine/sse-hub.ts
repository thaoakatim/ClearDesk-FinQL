import type { Response } from 'express';
import type { ActorRole, SseEvent } from '@shared/types';
import { applyRbacPiiMask } from '@server/finql/pii-masker';

interface Subscriber {
  res: Response;
  sessionId: string;
  runId: string;
  role: ActorRole;
}

class SseHub {
  private readonly subscribers = new Set<Subscriber>();

  subscribe(res: Response, sessionId: string, runId: string, role: ActorRole): () => void {
    const sub: Subscriber = { res, sessionId, runId, role };
    this.subscribers.add(sub);
    return () => {
      this.subscribers.delete(sub);
    };
  }

  publish(sessionId: string, runId: string, event: SseEvent): void {
    for (const sub of this.subscribers) {
      if (sub.sessionId !== sessionId || sub.runId !== runId) {
        continue;
      }
      // Mask-on-Read per subscriber role right before pushing SSE frame
      const maskedPayload = applyRbacPiiMask(event.payload, sub.role);
      const frame = `event: ${event.type}\ndata: ${JSON.stringify({ type: event.type, payload: maskedPayload })}\n\n`;
      sub.res.write(frame);
    }
  }

  heartbeat(): void {
    for (const sub of this.subscribers) {
      sub.res.write(': ping\n\n');
    }
  }
}

export const sseHub = new SseHub();
