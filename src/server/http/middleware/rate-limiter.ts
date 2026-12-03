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

/** Stores of the limiters built by `createRateLimiter`, swept together with the AI limiter's. */
const keyedStores = new Set<Map<string, Bucket>>();

/** Drops buckets with no request inside the window, so the maps do not grow with every session/IP ever seen. */
export function sweepRateLimitBuckets(now = Date.now()): void {
  for (const store of [sessionBuckets, ipBuckets, ...keyedStores]) {
    for (const [key, bucket] of store) {
      if (!bucket.timestamps.some((ts) => now - ts < WINDOW_MS)) store.delete(key);
    }
  }
  lastSweepAt = now;
}

export function rateLimitBucketCounts(): { sessions: number; ips: number; keyed: number } {
  let keyed = 0;
  for (const store of keyedStores) keyed += store.size;
  return { sessions: sessionBuckets.size, ips: ipBuckets.size, keyed };
}

/** Client address Caddy saw (`trust proxy` = 1 in app.ts). */
export function clientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export interface KeyedRateLimit {
  /** Requests allowed per key within the 10-minute window. */
  limit: number;
  key: (req: Request) => string;
  code: string;
  /** Vietnamese, user-facing. */
  message: string;
}

/** Sliding-window limiter (same 10-minute window as the AI limiter) on one key per request. */
export function createRateLimiter(options: KeyedRateLimit): (req: Request, res: Response, next: NextFunction) => void {
  const store = new Map<string, Bucket>();
  keyedStores.add(store);
  return (req, res, next) => {
    const now = Date.now();
    if (now - lastSweepAt >= SWEEP_INTERVAL_MS) sweepRateLimitBuckets(now);
    if (!checkAndRecord(store, options.key(req), options.limit, now)) {
      res.setHeader('Retry-After', String(Math.ceil(WINDOW_MS / 1000)));
      res.status(429).json({ error: { code: options.code, message: options.message } });
      return;
    }
    next();
  };
}

const newSessionBuckets = new Map<string, Bucket>();
keyedStores.add(newSessionBuckets);
export const MAX_NEW_SESSIONS_PER_IP = 30;

/**
 * Records one NEW demo session for this client IP; false when the IP already created 30 in the
 * window. Each new session seeds a full Sandbox, so this keeps one client from filling the cap.
 */
export function allowNewSession(ip: string, now = Date.now()): boolean {
  return checkAndRecord(newSessionBuckets, ip, MAX_NEW_SESSIONS_PER_IP, now);
}

/** Public Customer Handoff actions: per client and link, so a leaked link cannot be brute-forced or used to probe phones. */
export const handoffRateLimiter = createRateLimiter({
  limit: 30,
  key: (req) => `${clientIp(req)}|${String(req.params.token ?? '')}`,
  code: 'ERR_RATE_LIMIT_HANDOFF',
  message: 'Liên kết đã vượt giới hạn 30 thao tác / 10 phút. Vui lòng thử lại sau.',
});

/** FinQL Console: each query reads the sandbox, so a session gets 60 queries per 10 minutes. */
export const finqlConsoleRateLimiter = createRateLimiter({
  limit: 60,
  key: (req) => getSessionContext(req).demoSessionId || clientIp(req),
  code: 'ERR_RATE_LIMIT_FINQL',
  message: 'Phiên demo đã vượt giới hạn 60 truy vấn FinQL Console / 10 phút.',
});

export function aiRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  if (now - lastSweepAt >= SWEEP_INTERVAL_MS) sweepRateLimitBuckets(now);

  const sessionId = getSessionContext(req).demoSessionId || 'anon';
  // With `trust proxy` = 1 (app.ts) this is the client IP Caddy saw, not Caddy's own address.
  const ip = clientIp(req);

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
