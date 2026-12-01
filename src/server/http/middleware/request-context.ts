import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface RequestLogEntry {
  level: 'info' | 'warn' | 'error';
  msg: 'http_request';
  requestId: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  /** First 8 characters of the demo session id (without the "sess-" prefix); never the full id. */
  session: string | null;
}

export type RequestLogSink = (entry: RequestLogEntry) => void;

/** Path without query string; the Handoff token in the path is a credential and is replaced. */
export function redactRequestPath(originalUrl: string): string {
  const path = originalUrl.split('?')[0] ?? '';
  return path.replace(/^\/api\/handoff\/[^/]+/, '/api/handoff/:token');
}

function sessionPrefix(req: Request): string | null {
  const raw = req.header('X-Demo-Session') ?? (typeof req.query.session === 'string' ? req.query.session : undefined);
  if (!raw) return null;
  return raw.trim().replace(/^sess-/, '').slice(0, 8) || null;
}

export function getRequestId(res: Response): string | undefined {
  const value: unknown = res.locals.requestId;
  return typeof value === 'string' ? value : undefined;
}

const defaultSink: RequestLogSink = (entry) => console.log(JSON.stringify(entry));

/**
 * Tags every request with a short request id (`X-Request-Id`) and logs one structured line per
 * `/api` request. Silent under `NODE_ENV=test` unless a sink is passed.
 */
export function requestContext(sink?: RequestLogSink) {
  const log = sink ?? (process.env.NODE_ENV === 'test' ? null : defaultSink);
  return (req: Request, res: Response, next: NextFunction): void => {
    const requestId = crypto.randomUUID().slice(0, 8);
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    if (log && req.originalUrl.startsWith('/api')) {
      const startedAt = process.hrtime.bigint();
      let logged = false;
      const emit = () => {
        if (logged) return;
        logged = true;
        const status = res.statusCode;
        log({
          level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
          msg: 'http_request',
          requestId,
          method: req.method,
          path: redactRequestPath(req.originalUrl),
          status,
          ms: Math.round(Number(process.hrtime.bigint() - startedAt) / 1e6),
          session: sessionPrefix(req),
        });
      };
      // SSE streams never 'finish'; they 'close' when the browser leaves.
      res.on('finish', emit);
      res.on('close', emit);
    }
    next();
  };
}
