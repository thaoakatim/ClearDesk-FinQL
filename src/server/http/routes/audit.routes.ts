import { Router } from 'express';
import type { AuditVerifyResponse } from '@shared/types';
import { getDb } from '@server/db/client';
import { verifyAuditChain } from '@server/db/repositories/audit.repo';
import { getSessionContext } from '../middleware/session-context';

export const auditRoutes = Router();

/** Recomputes the caller's session hash chain (every row, in insert order). Read-only. */
auditRoutes.get('/audit/verify', (req, res) => {
  const sReq = getSessionContext(req);
  const body: AuditVerifyResponse = verifyAuditChain(getDb(), sReq.demoSessionId);
  res.json(body);
});
