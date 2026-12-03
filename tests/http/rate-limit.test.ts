import { afterAll, describe, expect, it, vi } from 'vitest';
import { MAX_ACTIVE_SESSIONS } from '@server/http/middleware/session-context';
import { MAX_NEW_SESSIONS_PER_IP, rateLimitBucketCounts, sweepRateLimitBuckets } from '@server/http/middleware/rate-limiter';
import { closeHttp, countRows, db, http, newSession } from './helpers';

afterAll(closeHttp);

function injectFrom(sessionId: string, ip: string) {
  return http()
    .post('/api/sandbox/inject/duplicate-clean')
    .set({ 'X-Demo-Session': sessionId, 'X-Actor-Role': 'CSKH_TIER1', 'X-Forwarded-For': ip });
}

describe('H8 — 2-tier AI rate limit behind Caddy (trust proxy) and capacity caps', () => {
  it('the 41st inject of one session within 10 minutes → 429 ERR_RATE_LIMIT_SESSION', async () => {
    const sid = newSession('rl-session');
    for (let i = 0; i < 40; i++) {
      expect((await injectFrom(sid, '198.51.100.10')).status).toBe(201);
    }
    const res = await injectFrom(sid, '198.51.100.10');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('ERR_RATE_LIMIT_SESSION');
  });

  it('IP buckets follow X-Forwarded-For: one client IP over 250 → 429 while another IP still passes', async () => {
    const ipA = '198.51.100.20';
    for (let i = 0; i < 250; i++) {
      const res = await injectFrom(`sess-rl-ip-${Math.floor(i / 40)}`, ipA);
      expect(res.status).toBe(201);
    }
    const blocked = await injectFrom('sess-rl-ip-fresh', ipA);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('ERR_RATE_LIMIT_IP');

    // Without `trust proxy` both judges would share Caddy's address and be blocked together.
    expect((await injectFrom('sess-rl-ip-other', '198.51.100.21')).status).toBe(201);
    // 251 requests one after another: 1.6 s alone, but over the default 5 s when the whole suite runs in parallel.
  }, 30_000);

  it('expired buckets are swept so the maps do not grow forever', () => {
    expect(rateLimitBucketCounts().sessions).toBeGreaterThan(0);
    sweepRateLimitBuckets(Date.now() + 11 * 60 * 1000);
    expect(rateLimitBucketCounts()).toEqual({ sessions: 0, ips: 0, keyed: 0 });
  });

  it(`a new session beyond ${MAX_ACTIVE_SESSIONS} active ones → 503 ERR_CAPACITY; existing sessions keep working`, async () => {
    const existing = newSession('cap-existing');
    expect((await http().get('/api/tickets').set('X-Demo-Session', existing)).status).toBe(200);

    const active = countRows('SELECT COUNT(*) AS n FROM demo_sessions');
    const now = new Date().toISOString();
    const insert = db().prepare('INSERT INTO demo_sessions (session_id, created_at, last_active_at) VALUES (?, ?, ?)');
    const fillers: string[] = [];
    db().transaction(() => {
      for (let i = active; i < MAX_ACTIVE_SESSIONS; i++) {
        const id = `sess-cap-filler-${i}`;
        insert.run(id, now, now);
        fillers.push(id);
      }
    })();

    const refused = await http().get('/api/tickets').set('X-Demo-Session', newSession('cap-new'));
    expect(refused.status).toBe(503);
    expect(refused.body.error.code).toBe('ERR_CAPACITY');
    expect(refused.headers['retry-after']).toBe('60');
    expect((await http().get('/api/tickets').set('X-Demo-Session', existing)).status).toBe(200);

    const remove = db().prepare('DELETE FROM demo_sessions WHERE session_id = ?');
    db().transaction(() => fillers.forEach((id) => remove.run(id)))();
  });

  it('at the cap, the least recently active session idle ≥ 30 min gives its slot to a new session', async () => {
    const active = countRows('SELECT COUNT(*) AS n FROM demo_sessions');
    const now = new Date().toISOString();
    const longAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const insert = db().prepare('INSERT INTO demo_sessions (session_id, created_at, last_active_at) VALUES (?, ?, ?)');
    const fillers: string[] = [];
    db().transaction(() => {
      for (let i = active; i < MAX_ACTIVE_SESSIONS; i++) {
        const id = `sess-evict-filler-${i}`;
        insert.run(id, now, i === active ? longAgo : now);
        fillers.push(id);
      }
    })();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const fresh = newSession('cap-evict');
    expect((await http().get('/api/tickets').set('X-Demo-Session', fresh)).status).toBe(200);
    expect(countRows('SELECT COUNT(*) AS n FROM demo_sessions WHERE session_id = ?', fillers[0])).toBe(0);
    expect(countRows('SELECT COUNT(*) AS n FROM demo_sessions')).toBe(MAX_ACTIVE_SESSIONS);

    const remove = db().prepare('DELETE FROM demo_sessions WHERE session_id = ?');
    db().transaction(() => [...fillers, fresh].forEach((id) => remove.run(id)))();
    vi.restoreAllMocks();
  });

  it(`one client IP may create at most ${MAX_NEW_SESSIONS_PER_IP} new sessions per 10 minutes; its existing sessions keep working`, async () => {
    const ip = '198.51.100.40';
    const created: string[] = [];
    for (let i = 0; i < MAX_NEW_SESSIONS_PER_IP; i++) {
      const sid = newSession(`rl-new-${i}`);
      expect((await http().get('/api/tickets').set({ 'X-Demo-Session': sid, 'X-Forwarded-For': ip })).status).toBe(200);
      created.push(sid);
    }
    const refused = await http().get('/api/tickets').set({ 'X-Demo-Session': newSession('rl-new-over'), 'X-Forwarded-For': ip });
    expect(refused.status).toBe(429);
    expect(refused.body.error.code).toBe('ERR_RATE_LIMIT_NEW_SESSION');
    expect((await http().get('/api/tickets').set({ 'X-Demo-Session': created[0], 'X-Forwarded-For': ip })).status).toBe(200);
  });

  it('FinQL Console: the 61st query of a session within 10 minutes → 429 ERR_RATE_LIMIT_FINQL', async () => {
    const sid = newSession('rl-console');
    const headers = { 'X-Demo-Session': sid, 'X-Actor-Role': 'CSKH_TIER1', 'X-Forwarded-For': '198.51.100.50' };
    const runId = (await http().post('/api/sandbox/inject/duplicate-clean').set(headers)).body.runId as string;
    const query = 'DELETE FROM wallet_accounts';
    for (let i = 0; i < 60; i++) {
      expect((await http().post('/api/finql/execute').set(headers).send({ runId, query })).status).toBe(200);
    }
    const res = await http().post('/api/finql/execute').set(headers).send({ runId, query });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('ERR_RATE_LIMIT_FINQL');
  });
});
