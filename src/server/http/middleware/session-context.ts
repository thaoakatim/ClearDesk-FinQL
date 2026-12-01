import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { StaffRole } from '@shared/types';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { getDb } from '@server/db/client';
import { ensureSession, SessionCapacityError } from '@server/db/repositories/session.repo';

const VALID_STAFF_ROLES = new Set<StaffRole>(['CSKH_TIER1', 'RISK_OPS_TIER2']);

/**
 * Every unknown X-Demo-Session seeds a full Sandbox, so new sessions are capped (H8-e).
 * The 5-minute Session Janitor frees slots after 24h idle.
 */
export const MAX_ACTIVE_SESSIONS = 500;

export interface SessionContext {
  demoSessionId: string;
  actorRole: StaffRole;
  actorId: string;
}

const requestSessionMap = new WeakMap<Request, SessionContext>();

export function getSessionContext(req: Request): SessionContext {
  const cached = requestSessionMap.get(req);
  if (cached) {
    return cached;
  }
  const headerSid = req.header('X-Demo-Session');
  const querySid = typeof req.query.session === 'string' ? req.query.session : undefined;
  const sessionId = (headerSid || querySid || 'anon').trim().slice(0, 128);
  const rawRole = (req.header('X-Actor-Role') || 'CSKH_TIER1') as StaffRole;
  const actorRole: StaffRole = VALID_STAFF_ROLES.has(rawRole) ? rawRole : 'CSKH_TIER1';
  return {
    demoSessionId: sessionId,
    actorRole,
    actorId: `staff-${actorRole.toLowerCase()}`,
  };
}

export function attachSessionContext(req: Request, res: Response, next: NextFunction): void {
  const headerSid = req.header('X-Demo-Session');
  const querySid = typeof req.query.session === 'string' ? req.query.session : undefined;
  const sessionId = (headerSid || querySid || `sess-${crypto.randomUUID()}`).trim().slice(0, 128);

  const headerRole = req.header('X-Actor-Role');
  const queryRole = typeof req.query.role === 'string' ? req.query.role : undefined;
  const rawRole = (headerRole || queryRole || 'CSKH_TIER1') as StaffRole;
  const actorRole: StaffRole = VALID_STAFF_ROLES.has(rawRole) ? rawRole : 'CSKH_TIER1';

  const db = getDb();
  try {
    ensureSession(db, sessionId, seedSandboxForSession, { maxSessions: MAX_ACTIVE_SESSIONS });
  } catch (err) {
    if (err instanceof SessionCapacityError) {
      res.setHeader('Retry-After', '60');
      res.status(503).json({
        error: {
          code: err.code,
          message: 'Hệ thống demo đang đủ số phiên hoạt động. Vui lòng thử lại sau ít phút.',
        },
      });
      return;
    }
    throw err;
  }

  requestSessionMap.set(req, {
    demoSessionId: sessionId,
    actorRole,
    actorId: `staff-${actorRole.toLowerCase()}`,
  });
  next();
}
