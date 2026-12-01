import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { createFintechAdapter } from '@server/adapter/sandbox/sandbox-adapter';
import { getDb } from '@server/db/client';
import { appendAuditLog } from '@server/db/repositories/audit.repo';
import { getHandoffByTokenHash } from '@server/db/repositories/workflow.repo';
import { completePlaybook1Phase2 } from '@server/engine/saga-orchestrator';
import { runTtlReaperOnce } from '@server/engine/worker';
import { applyRbacPiiMask } from '@server/finql/pii-masker';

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
  const handoff = getHandoffByTokenHash(db, hashToken(req.params.token));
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

handoffRoutes.post('/:token/check-phone', async (req, res, next) => {
  try {
    const body = CheckPhoneSchema.parse(req.body);
    const db = getDb();
    const handoff = getHandoffByTokenHash(db, hashToken(req.params.token));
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

handoffRoutes.post('/:token/verify', async (req, res, next) => {
  try {
    const body = VerifySchema.parse(req.body);
    const db = getDb();
    const handoff = getHandoffByTokenHash(db, hashToken(req.params.token));
    if (!handoff) {
      res.status(404).json({ error: { code: 'ERR_HANDOFF_NOT_FOUND', message: 'Invalid handoff token' } });
      return;
    }

    if (handoff.status !== 'PENDING') {
      res.status(409).json({
        error: { code: 'ERR_HANDOFF_INACTIVE', message: `Handoff token status is ${handoff.status}` },
      });
      return;
    }

    if (new Date(handoff.expires_at).getTime() <= Date.now()) {
      await runTtlReaperOnce(db);
      res.status(410).json({ error: { code: 'ERR_HANDOFF_EXPIRED', message: 'Handoff link expired' } });
      return;
    }

    if (!body.biometricMatch || body.otpCode !== '123456') {
      const nextAttempts = handoff.failed_attempts + 1;
      const nextStatus = nextAttempts >= 3 ? 'LOCKED_FRAUD' : 'PENDING';
      db.prepare('UPDATE customer_handoffs SET failed_attempts = ?, status = ? WHERE handoff_id = ?').run(
        nextAttempts,
        nextStatus,
        handoff.handoff_id,
      );
      res.status(401).json({
        error: {
          code: nextStatus === 'LOCKED_FRAUD' ? 'ERR_LOCKED_FRAUD' : 'ERR_VERIFICATION_FAILED',
          message:
            nextStatus === 'LOCKED_FRAUD'
              ? 'Đã khóa liên kết do sai xác thực 3 lần.'
              : `Sai OTP (mặc định demo: 123456) hoặc không khớp sinh trắc học (${nextAttempts}/3).`,
        },
      });
      return;
    }

    db.prepare(
      `UPDATE customer_handoffs
       SET status = 'VERIFIED', new_phone_input = ?, otp_verified = 1, biometric_verified = 1, completed_at = ?
       WHERE handoff_id = ?`,
    ).run(body.phone, new Date().toISOString(), handoff.handoff_id);

    await completePlaybook1Phase2(db, handoff.session_id, handoff.run_id, {
      sourceAccountId: handoff.source_account_id,
      targetAccountId: handoff.target_account_id,
      newPhone: body.phone,
    });

    res.json({ status: 'VERIFIED', runId: handoff.run_id });
  } catch (err) {
    next(err);
  }
});

handoffRoutes.post('/:token/expire-now', async (req, res, next) => {
  try {
    const db = getDb();
    const handoff = getHandoffByTokenHash(db, hashToken(req.params.token));
    if (!handoff) {
      res.status(404).json({ error: { code: 'ERR_HANDOFF_NOT_FOUND', message: 'Invalid handoff token' } });
      return;
    }

    const pastIso = new Date(Date.now() - 1000).toISOString();
    db.prepare('UPDATE customer_handoffs SET expires_at = ? WHERE handoff_id = ?').run(
      pastIso,
      handoff.handoff_id,
    );

    appendAuditLog(db, {
      sessionId: handoff.session_id,
      runId: handoff.run_id,
      actorType: 'CUSTOMER_HANDOFF',
      actorId: 'judge-demo-trigger',
      action: 'SIMULATE_TTL_EXPIRY',
      detail: { handoff_id: handoff.handoff_id },
    });

    await runTtlReaperOnce(db);
    res.json({ expired: true, runId: handoff.run_id });
  } catch (err) {
    next(err);
  }
});
