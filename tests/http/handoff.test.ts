import { afterAll, describe, expect, it } from 'vitest';
import { accountStatus, approve, balance, closeHttp, http, inject, newSession, runDetail } from './helpers';

afterAll(closeHttp);

/** Approves PB1 duplicate-clean and returns the one-time Customer Handoff token. */
async function startHandoff(label: string): Promise<{ sid: string; runId: string; token: string }> {
  const sid = newSession(label);
  const { runId } = await inject(sid, 'duplicate-clean');
  const res = await approve(sid, runId, 'CSKH_TIER1', { decision: 'APPROVED' });
  expect(res.status).toBe(200);
  return { sid, runId, token: res.body.demoHandoffToken as string };
}

describe('Customer Handoff (public, token-resolved routes)', () => {
  it('GET /api/handoff/:token works without X-Demo-Session and hides token fields and the session id', async () => {
    const { token } = await startHandoff('handoff-get');
    const res = await http().get(`/api/handoff/${token}`);
    expect(res.status).toBe(200);
    expect(res.body.handoff.status).toBe('PENDING');
    for (const hidden of ['token_hash', 'demo_handoff_token', 'session_id']) {
      expect(res.body.handoff).not.toHaveProperty(hidden);
    }
    expect(JSON.stringify(res.body)).not.toContain(token);
  });

  it('check-phone and verify with the demo OTP finish Steps 5–7; Tier 1 sees the new phone masked', async () => {
    const { sid, runId, token } = await startHandoff('handoff-verify');

    const check = await http().post(`/api/handoff/${token}/check-phone`).send({ phone: '0912345102' });
    expect(check.body).toMatchObject({ available: false, isRecycledSim: true });

    const verify = await http()
      .post(`/api/handoff/${token}/verify`)
      .send({ phone: '0977000111', otpCode: '123456', biometricMatch: true });
    expect(verify.status).toBe(200);
    expect(verify.body).toEqual({ status: 'VERIFIED', runId });

    expect(accountStatus(sid, 'ACC-OLD-A')).toBe('CLOSED_CONSOLIDATED');
    expect(accountStatus(sid, 'ACC-NEW-B')).toBe('ACTIVE');
    const tier1 = await runDetail(sid, runId, 'CSKH_TIER1');
    expect(tier1.run.status).toBe('COMPLETED');
    expect(tier1.sagaSteps.every((s) => s.status === 'SUCCEEDED')).toBe(true);
    expect(tier1.customerHandoff?.new_phone_input).toBe('097****111');
    expect((await runDetail(sid, runId, 'RISK_OPS_TIER2')).customerHandoff?.new_phone_input).toBe('0977000111');

    const reuse = await http()
      .post(`/api/handoff/${token}/verify`)
      .send({ phone: '0977000111', otpCode: '123456', biometricMatch: true });
    expect(reuse.status).toBe(409);
  });

  it('three wrong OTPs lock the link (LOCKED_FRAUD)', async () => {
    const { token } = await startHandoff('handoff-lock');
    const codes: string[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await http()
        .post(`/api/handoff/${token}/verify`)
        .send({ phone: '0977000222', otpCode: '000000', biometricMatch: true });
      expect(res.status).toBe(401);
      codes.push(res.body.error.code as string);
    }
    expect(codes).toEqual(['ERR_VERIFICATION_FAILED', 'ERR_VERIFICATION_FAILED', 'ERR_LOCKED_FRAUD']);
  });

  it('expire-now triggers the TTL rollback and restores both balances 100%', async () => {
    const { sid, runId, token } = await startHandoff('handoff-expire');
    expect(balance(sid, 'ACC-OLD-A').available_vnd).toBe(0);

    const res = await http().post(`/api/handoff/${token}/expire-now`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ expired: true, runId });

    expect(balance(sid, 'ACC-OLD-A').available_vnd).toBe(2_450_000);
    expect(balance(sid, 'ACC-NEW-B').available_vnd).toBe(150_000);
    expect(accountStatus(sid, 'ACC-OLD-A')).toBe('ACTIVE');
    expect(accountStatus(sid, 'ACC-NEW-B')).toBe('ACTIVE');
    const detail = await runDetail(sid, runId);
    expect(detail.run.status).toBe('ROLLED_BACK');
    expect(detail.ticket.status).toBe('WAITING_HUMAN');
    expect(detail.customerHandoff?.status).toBe('EXPIRED');
  });

  it('an unknown token is 404', async () => {
    const res = await http().get('/api/handoff/not-a-real-token');
    expect(res.status).toBe(404);
  });
});
