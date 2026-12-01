import type { NextFunction, Request, Response } from 'express';
import { getSessionContext } from './session-context';

interface Bucket {
  timestamps: number[];
}

const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_SESSION = 40;
const MAX_PER_IP = 250; // Safe for 7 judges sharing corporate NAT Wi-Fi at MoMo / The Adora
const SWEEP_INTERVAL_MS = 60 * 1000;

const sessionBuckets = new Map<string, Bucket>();
const ipBuckets = new Map<string, Bucket>();
let lastSweepAt = 0;

function checkAndRecord(store: Map<string, Bucket>, key: string, limit: number, now: number): boolean {
  const bucket = store.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < WINDOW_MS);
  if (bucket.timestamps.length >= limit) {
    store.set(key, bucket);
    return false;
  }
  bucket.timestamps.push(now);
  store.set(key, bucket);
  return true;
}

/** Drops buckets with no request inside the window, so the maps do not grow with every session/IP ever seen. */
export function sweepRateLimitBuckets(now = Date.now()): void {
  for (const store of [sessionBuckets, ipBuckets]) {
    for (const [key, bucket] of store) {
      if (!bucket.timestamps.some((ts) => now - ts < WINDOW_MS)) store.delete(key);
    }
  }
  lastSweepAt = now;
}

export function rateLimitBucketCounts(): { sessions: number; ips: number } {
  return { sessions: sessionBuckets.size, ips: ipBuckets.size };
}

export function aiRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  if (now - lastSweepAt >= SWEEP_INTERVAL_MS) sweepRateLimitBuckets(now);

  const sessionId = getSessionContext(req).demoSessionId || 'anon';
  // With `trust proxy` = 1 (app.ts) this is the client IP Caddy saw, not Caddy's own address.
  const ip = req.ip || req.socket.remoteAddress || 'unknown';

  if (!checkAndRecord(sessionBuckets, sessionId, MAX_PER_SESSION, now)) {
    res.status(429).json({
      error: {
        code: 'ERR_RATE_LIMIT_SESSION',
        message: 'Phiên demo đã vượt giới hạn 40 yêu cầu AI / 10 phút.',
      },
    });
    return;
  }

  if (!checkAndRecord(ipBuckets, ip, MAX_PER_IP, now)) {
    res.status(429).json({
      error: {
        code: 'ERR_RATE_LIMIT_IP',
        message: 'IP hiện tại vượt ngưỡng bảo vệ 250 yêu cầu AI / 10 phút.',
      },
    });
    return;
  }

  next();
}
