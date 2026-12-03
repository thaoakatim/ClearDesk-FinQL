import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { StaffRole } from '@shared/types';
import { defaultPersonaForRole, findPersona } from '@shared/personas';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { getDb } from '@server/db/client';
import { ensureSession, SessionCapacityError, SessionCreationRateError } from '@server/db/repositories/session.repo';
import { allowNewSession, clientIp, MAX_NEW_SESSIONS_PER_IP } from './rate-limiter';

const VALID_STAFF_ROLES = new Set<StaffRole>(['CSKH_TIER1', 'RISK_OPS_TIER2']);

/**
 * Every unknown X-Demo-Session seeds a full Sandbox, so new sessions are capped (H8-e).
 * The 5-minute Session Janitor frees slots after 24h idle.
 */
export const MAX_ACTIVE_SESSIONS = 500;
/** At the cap, a session idle this long gives its slot to a new one. */
export const EVICT_IDLE_SESSION_MS = 30 * 60 * 1000;

export interface ResolvedActor {
  /** Persona id: audit_logs.actor_id, approvals.approver_id, PII_UNMASKED_VIEW viewer. */
  id: string;
  displayName: string;
  role: StaffRole;
}

export interface SessionContext {
  demoSessionId: string;
  actorRole: StaffRole;
  actorId: string;
  actorName: string;
}

export class ActorResolutionError extends Error {
  constructor(
    readonly code: 'ERR_UNKNOWN_PERSONA' | 'ERR_ACTOR_MISMATCH',
    message: string,
  ) {
    super(message);
    this.name = 'ActorResolutionError';
  }
}

function readIdentityParam(req: Request, header: string, query: string): string | undefined {
  const fromHeader = req.header(header);
  if (fromHeader && fromHeader.trim() !== '') return fromHeader.trim();
  const fromQuery = req.query[query];
  return typeof fromQuery === 'string' && fromQuery.trim() !== '' ? fromQuery.trim() : undefined;
}

/**
 * The ONLY place that reads staff identity (H14-b). Persona comes from `X-Actor-Persona`
 * (SSE: `?persona=`) and the role is derived from it. A request with only the legacy
 * `X-Actor-Role` (SSE: `?role=`) acts as that role's default persona; no identity at all, or an
 * unknown legacy role, acts as the default Tier 1 persona (least privilege).
 * Production replaces this function with MoMo SSO claims.
 */
export function resolveActor(req: Request): ResolvedActor {
  const personaId = readIdentityParam(req, 'X-Actor-Persona', 'persona');
  const rawRole = readIdentityParam(req, 'X-Actor-Role', 'role');

  if (personaId !== undefined) {
    const persona = findPersona(personaId);
    if (!persona) {
      throw new ActorResolutionError('ERR_UNKNOWN_PERSONA', 'Persona không tồn tại trong danh sách nhân viên demo.');
    }
    if (rawRole !== undefined && rawRole !== persona.role) {
      throw new ActorResolutionError(
        'ERR_ACTOR_MISMATCH',
        `Persona ${persona.id} thuộc vai trò ${persona.role}, không khớp X-Actor-Role.`,
      );
    }
    return { id: persona.id, displayName: persona.displayName, role: persona.role };
  }

  const role: StaffRole = rawRole && VALID_STAFF_ROLES.has(rawRole as StaffRole) ? (rawRole as StaffRole) : 'CSKH_TIER1';
  return defaultActorForRole(role);
}

function defaultActorForRole(role: StaffRole): ResolvedActor {
  const persona = defaultPersonaForRole(role);
  return { id: persona.id, displayName: persona.displayName, role: persona.role };
}

function readSessionId(req: Request, fallback: () => string): string {
  const headerSid = req.header('X-Demo-Session');
  const querySid = typeof req.query.session === 'string' ? req.query.session : undefined;
  return (headerSid || querySid || fallback()).trim().slice(0, 128);
}

function toContext(sessionId: string, actor: ResolvedActor): SessionContext {
  return { demoSessionId: sessionId, actorRole: actor.role, actorId: actor.id, actorName: actor.displayName };
}

const requestSessionMap = new WeakMap<Request, SessionContext>();

export function getSessionContext(req: Request): SessionContext {
  const cached = requestSessionMap.get(req);
  if (cached) {
    return cached;
  }
  // Defensive path for a route mounted before attachSessionContext: a bad persona acts as Tier 1.
  let actor: ResolvedActor;
  try {
    actor = resolveActor(req);
  } catch (err) {
    if (!(err instanceof ActorResolutionError)) throw err;
    actor = defaultActorForRole('CSKH_TIER1');
  }
  return toContext(readSessionId(req, () => 'anon'), actor);
}

export function attachSessionContext(req: Request, res: Response, next: NextFunction): void {
  // Identity first: a bad persona is rejected before any session is created or seeded.
  let actor: ResolvedActor;
  try {
    actor = resolveActor(req);
  } catch (err) {
    if (err instanceof ActorResolutionError) {
      res.status(400).json({ error: { code: err.code, message: err.message } });
      return;
    }
    throw err;
  }

  const sessionId = readSessionId(req, () => `sess-${crypto.randomUUID()}`);
  const db = getDb();
  try {
    ensureSession(db, sessionId, seedSandboxForSession, {
      maxSessions: MAX_ACTIVE_SESSIONS,
      evictIdleMs: EVICT_IDLE_SESSION_MS,
      allowCreate: () => allowNewSession(clientIp(req)),
    });
  } catch (err) {
    if (err instanceof SessionCreationRateError) {
      res.setHeader('Retry-After', '600');
      res.status(429).json({
        error: {
          code: err.code,
          message: `Máy của bạn đã tạo quá ${MAX_NEW_SESSIONS_PER_IP} phiên demo mới trong 10 phút. Vui lòng dùng lại phiên hiện tại.`,
        },
      });
      return;
    }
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

  requestSessionMap.set(req, toContext(sessionId, actor));
  next();
}
