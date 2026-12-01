import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { AuditLog } from '@shared/types';
import { DEFAULT_PERSONA_ID_BY_ROLE, findPersona, personaDisplayName, STAFF_PERSONAS } from '@shared/personas';
import { flushPendingActorSwitches } from '@server/engine/actor-switch';
import { closeHttp, countRows, http, inject, newSession, runDetail, staff, testIp } from './helpers';

afterAll(closeHttp);

/** Headers of a persona-based request (the role is derived from the persona). */
function persona(sessionId: string, personaId: string): Record<string, string> {
  return { 'X-Demo-Session': sessionId, 'X-Actor-Persona': personaId, 'X-Forwarded-For': testIp(sessionId) };
}

function roleSwitchRows(logs: AuditLog[]): AuditLog[] {
  return logs.filter((l) => l.action === 'ROLE_SWITCHED');
}

describe('H14-a — persona registry', () => {
  it('has 1–2 personas per role, unique ids, and keeps the legacy default ids', () => {
    expect(new Set(STAFF_PERSONAS.map((p) => p.id)).size).toBe(STAFF_PERSONAS.length);
    for (const role of ['CSKH_TIER1', 'RISK_OPS_TIER2'] as const) {
      const count = STAFF_PERSONAS.filter((p) => p.role === role).length;
      expect(count).toBeGreaterThanOrEqual(1);
      expect(count).toBeLessThanOrEqual(2);
      expect(findPersona(DEFAULT_PERSONA_ID_BY_ROLE[role])?.role).toBe(role);
    }
    expect(DEFAULT_PERSONA_ID_BY_ROLE).toEqual({ CSKH_TIER1: 'staff-cskh_tier1', RISK_OPS_TIER2: 'staff-risk_ops_tier2' });
    expect(personaDisplayName('staff-risk_ops_tier2')).toBe('Hoàng Đức Minh');
    expect(personaDisplayName('worker-01')).toBe('worker-01');
  });
});

describe('H14-b — resolveActor: one entry point for staff identity', () => {
  it('a legacy X-Actor-Role request acts as that role’s default persona (backward compatible)', async () => {
    const sid = newSession('persona-legacy');
    const { runId } = await inject(sid, 'duplicate-clean');
    const res = await http()
      .post(`/api/runs/${runId}/approve`)
      .set(staff(sid, 'CSKH_TIER1'))
      .send({ decision: 'APPROVED', idempotencyKey: `approve:${runId}:APPROVED` });
    expect(res.status).toBe(200);
    const detail = await runDetail(sid, runId);
    expect(detail.approvals[0].approver_id).toBe('staff-cskh_tier1');
  });

  it('X-Actor-Persona drives the role and is written to approvals and audit_logs', async () => {
    const sid = newSession('persona-header');
    const { runId } = await inject(sid, 'duplicate-clean');
    const res = await http()
      .post(`/api/runs/${runId}/approve`)
      .set(persona(sid, 'staff-cskh_tier1-bao'))
      .send({ decision: 'APPROVED', idempotencyKey: `approve:${runId}:APPROVED` });
    expect(res.status).toBe(200);

    const detail = await runDetail(sid, runId);
    expect(detail.approvals[0]).toMatchObject({ approver_id: 'staff-cskh_tier1-bao', approver_role: 'CSKH_TIER1' });
    expect(detail.auditLogs.find((l) => l.action === 'HUMAN_APPROVED')?.actor_id).toBe('staff-cskh_tier1-bao');
  });

  it('a Tier 2 persona via ?persona= sees unmasked PII and the audit names that persona', async () => {
    const sid = newSession('persona-query');
    const { runId } = await inject(sid, 'duplicate-clean');
    const res = await http()
      .get(`/api/runs/${runId}?persona=staff-legal_tier2-linh`)
      .set({ 'X-Demo-Session': sid, 'X-Forwarded-For': testIp(sid) });
    expect(res.status).toBe(200);
    expect(res.body.viewerRole).toBe('RISK_OPS_TIER2');
    expect(
      countRows(
        "SELECT COUNT(*) AS n FROM audit_logs WHERE session_id = ? AND action = 'PII_UNMASKED_VIEW' AND actor_id = ?",
        sid,
        'staff-legal_tier2-linh',
      ),
    ).toBeGreaterThan(0);
  });

  it('an unknown persona → 400 ERR_UNKNOWN_PERSONA, before any session is created', async () => {
    const sid = newSession('persona-unknown');
    const res = await http().get('/api/tickets').set(persona(sid, 'staff-ceo'));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('ERR_UNKNOWN_PERSONA');
    expect(countRows('SELECT COUNT(*) AS n FROM demo_sessions WHERE session_id = ?', sid)).toBe(0);
  });

  it('a persona and a role that disagree → 400 ERR_ACTOR_MISMATCH (a Tier 1 persona cannot claim Tier 2)', async () => {
    const sid = newSession('persona-mismatch');
    const res = await http()
      .get('/api/tickets')
      .set({ ...persona(sid, 'staff-cskh_tier1'), 'X-Actor-Role': 'RISK_OPS_TIER2' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('ERR_ACTOR_MISMATCH');
  });

  it('only session-context.ts reads identity headers or ?role= / ?persona= in src/server', () => {
    const serverDir = path.resolve(__dirname, '../../src/server');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.ts$/.test(entry.name) && entry.name !== 'session-context.ts') {
          const src = fs.readFileSync(full, 'utf8');
          if (/X-Actor-(Role|Persona)|query\.(role|persona)\b|query\[['"](role|persona)['"]\]/i.test(src)) offenders.push(full);
        }
      }
    };
    walk(serverDir);
    expect(offenders).toEqual([]);
  });
});

describe('H14-e — POST /api/runs/:runId/actor-switch', () => {
  it('3 switches within the window become one ROLE_SWITCHED row: first from → last to', async () => {
    const sid = newSession('switch-coalesce');
    const { runId } = await inject(sid, 'duplicate-clean');

    const first = await http()
      .post(`/api/runs/${runId}/actor-switch`)
      .set(persona(sid, 'staff-cskh_tier1'))
      .send({ toPersonaId: 'staff-risk_ops_tier2' });
    expect(first.status).toBe(202);
    expect(first.body).toMatchObject({
      runId,
      from: { personaId: 'staff-cskh_tier1', role: 'CSKH_TIER1' },
      to: { personaId: 'staff-risk_ops_tier2', role: 'RISK_OPS_TIER2' },
      coalesced: false,
    });

    const second = await http()
      .post(`/api/runs/${runId}/actor-switch`)
      .set(persona(sid, 'staff-risk_ops_tier2'))
      .send({ toPersonaId: 'staff-cskh_tier1-bao' });
    const third = await http()
      .post(`/api/runs/${runId}/actor-switch`)
      .set(persona(sid, 'staff-cskh_tier1-bao'))
      .send({ toPersonaId: 'staff-legal_tier2-linh' });
    expect([second.body.coalesced, third.body.coalesced]).toEqual([true, true]);

    expect(roleSwitchRows((await runDetail(sid, runId)).auditLogs)).toHaveLength(0); // still inside the window
    flushPendingActorSwitches();

    const rows = roleSwitchRows((await runDetail(sid, runId)).auditLogs);
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_id).toBe('staff-cskh_tier1');
    expect(rows[0].detail_json).toMatchObject({
      from_persona_id: 'staff-cskh_tier1',
      from_role: 'CSKH_TIER1',
      to_persona_id: 'staff-legal_tier2-linh',
      to_role: 'RISK_OPS_TIER2',
      switch_count: 3,
    });

    // A new window after the flush writes a second row.
    await http()
      .post(`/api/runs/${runId}/actor-switch`)
      .set(persona(sid, 'staff-legal_tier2-linh'))
      .send({ toPersonaId: 'staff-cskh_tier1' });
    flushPendingActorSwitches();
    expect(roleSwitchRows((await runDetail(sid, runId)).auditLogs)).toHaveLength(2);
  });

  it('switching away and back inside the window writes nothing', async () => {
    const sid = newSession('switch-noop');
    const { runId } = await inject(sid, 'duplicate-clean');
    await http().post(`/api/runs/${runId}/actor-switch`).set(persona(sid, 'staff-cskh_tier1')).send({ toPersonaId: 'staff-risk_ops_tier2' });
    await http().post(`/api/runs/${runId}/actor-switch`).set(persona(sid, 'staff-risk_ops_tier2')).send({ toPersonaId: 'staff-cskh_tier1' });
    flushPendingActorSwitches();
    expect(roleSwitchRows((await runDetail(sid, runId)).auditLogs)).toHaveLength(0);
  });

  it('unknown target persona → 400; run of another session → 404', async () => {
    const sid = newSession('switch-errors');
    const other = newSession('switch-other');
    const { runId } = await inject(sid, 'duplicate-clean');

    const bad = await http().post(`/api/runs/${runId}/actor-switch`).set(persona(sid, 'staff-cskh_tier1')).send({ toPersonaId: 'nobody' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('ERR_UNKNOWN_PERSONA');

    const foreign = await http()
      .post(`/api/runs/${runId}/actor-switch`)
      .set(persona(other, 'staff-cskh_tier1'))
      .send({ toPersonaId: 'staff-risk_ops_tier2' });
    expect(foreign.status).toBe(404);
    flushPendingActorSwitches();
  });
});
