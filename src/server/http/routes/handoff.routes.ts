import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { getDb } from '@server/db/client';
import { getHandoffByTokenHash } from '@server/db/repositories/workflow.repo';
import { DEMO_OTP, expireHandoffNow, verifyHandoff } from '@server/engine/handoff-service';
import { applyRbacPiiMask } from '@server/finql/pii-masker';
import { handoffRateLimiter } from '../middleware/rate-limiter';

export const handoffRoutes = Router();

const CheckPhoneSchema = z.object({ phone: z.string().min(9).max(15) });
const VerifySchema = z.object({
  phone: z.string().min(9).max(15),
  otpCode: z.string().min(4).max(8),
  biometricMatch: z.boolean(),
});

function hashToken(plainToken: string): string {
  return crypto.createHash('sha256').update(plainToken).digest('hex');
}

handoffRoutes.get('/:token', (req, res) => {
  const db = getDb();
  const handoff = getHandoffByTokenHash(db, hashToken(String(req.params.token)));
  if (!handoff) {
    res.status(404).json({ error: { code: 'ERR_HANDOFF_NOT_FOUND', message: 'Invalid handoff token' } });
    return;
  }

  // Public customer view: never echo the token (hash or plain) or the staff session id. With the
  // session id a link holder could call the staff Workspace APIs of that demo session.
  const {
    token_hash: _tokenHash,
    demo_handoff_token: _demoToken,
    session_id: _sessionId,
    ...publicView
  } = handoff;
  res.json({ handoff: applyRbacPiiMask(publicView, 'CUSTOMER_HANDOFF') });
});

handoffRoutes.post('/:token/check-phone', handoffRateLimiter, async (req, res, next) => {
  try {
    const body = CheckPhoneSchema.parse(req.body);
    const db = getDb();
    const handoff = getHandoffByTokenHash(db, hashToken(String(req.params.token)));
    if (!handoff) {
      res.status(404).json({ error: { code: 'ERR_HANDOFF_NOT_FOUND', message: 'Invalid handoff token' } });
      return;
    }

    const adapter = createFintechAdapter(db, handoff.session_id);
    const result = await adapter.checkPhoneAvailability(body.phone);
    res.json({
      ...result,
      message: result.available
        ? 'Số điện thoại hợp lệ, chưa gắn với ví khác.'
        : result.isRecycledSim
          ? 'Số điện thoại thuộc SIM thu hồi hoặc đã gắn tài khoản khác.'
          : 'Số điện thoại đã tồn tại trên hệ thống.',
    });
  } catch (err) {
    next(err);
  }
});


function notFound(res: Response): void {
  res.status(404).json({ error: { code: 'ERR_HANDOFF_NOT_FOUND', message: 'Invalid handoff token' } });
}

handoffRoutes.post('/:token/verify', handoffRateLimiter, async (req, res, next) => {
  try {
    const body = VerifySchema.parse(req.body);
    const db = getDb();
    const handoff = getHandoffByTokenHash(db, hashToken(String(req.params.token)));
    if (!handoff) {
      notFound(res);
      return;
    }

    const outcome = await verifyHandoff(db, handoff, body);
    switch (outcome.kind) {
      case 'VERIFIED':
        res.json({ status: 'VERIFIED', runId: outcome.runId });
        return;
      case 'INACTIVE':
        res.status(409).json({ error: { code: 'ERR_HANDOFF_INACTIVE', message: `Handoff token status is ${outcome.status}` } });
        return;
      case 'EXPIRED':
        res.status(410).json({ error: { code: 'ERR_HANDOFF_EXPIRED', message: 'Handoff link expired' } });
        return;
      case 'FAILED_ATTEMPT':
        res.status(401).json({
          error: {
            code: 'ERR_VERIFICATION_FAILED',
            message: `Sai OTP (mặc định demo: ${DEMO_OTP}) hoặc không khớp sinh trắc học (${outcome.attempts}/3).`,
          },
        });
        return;
      case 'LOCKED':
        res.status(401).json({
          error: {
            code: 'ERR_LOCKED_FRAUD',
            message: outcome.rolledBack
              ? 'Đã khóa liên kết do sai xác thực 3 lần. Yêu cầu hợp nhất đã được hoàn nguyên để bảo vệ tài khoản.'
              : 'Đã khóa liên kết do sai xác thực 3 lần.',
          },
        });
        return;
      case 'PHASE2_FAILED':
        res.status(409).json({
          error: {
            code: 'ERR_HANDOFF_PHASE2_FAILED',
            message: outcome.rolledBack
              ? 'Không hoàn tất được việc gắn số điện thoại; yêu cầu hợp nhất đã được hoàn nguyên. Vui lòng liên hệ MoMo.'
              : 'Không hoàn tất được việc gắn số điện thoại. Vui lòng liên hệ MoMo.',
          },
        });
        return;
    }
  } catch (err) {
    next(err);
  }
});

handoffRoutes.post('/:token/expire-now', handoffRateLimiter, async (req, res, next) => {
  try {
    const db = getDb();
    const handoff = getHandoffByTokenHash(db, hashToken(String(req.params.token)));
    if (!handoff) {
      notFound(res);
      return;
    }
    if (!(await expireHandoffNow(db, handoff))) {
      res.status(409).json({ error: { code: 'ERR_HANDOFF_INACTIVE', message: `Handoff token status is ${handoff.status}` } });
      return;
    }
    res.json({ expired: true, runId: handoff.run_id });
  } catch (err) {
    next(err);
  }
});
