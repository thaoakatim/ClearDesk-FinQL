import type { NextFunction, Request, Response } from 'express';
import { getSessionContext } from './session-context';

interface Bucket {
  timestamps: number[];
}

const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_SESSION = 40;
const MAX_PER_IP = 250; // Safe for 7 judges sharing corporate NAT Wi-Fi at MoMo / The Adora

const sessionBuckets = new Map<string, Bucket>();
const ipBuckets = new Map<string, Bucket>();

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

export function aiRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const sessionId = getSessionContext(req).demoSessionId || 'anon';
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
