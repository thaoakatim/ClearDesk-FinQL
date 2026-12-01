import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { startBackgroundWorker, stopBackgroundWorker } from '@server/engine/worker';
import { closeHttp, countRows, db, http } from './helpers';

afterEach(() => {
  stopBackgroundWorker();
  vi.useRealTimers();
});
afterAll(closeHttp);

describe('GET /api/health (T4.3) and /robots.txt', () => {
  it('returns 200 ok while the worker heartbeat is fresh, without creating a demo session', async () => {
    http(); // boot the app + in-memory DB
    startBackgroundWorker(db());
    const sessionsBefore = countRows('SELECT COUNT(*) AS n FROM demo_sessions');

    const res = await http().get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      service: 'cleardesk-finql',
      checks: { database: 'connected', backgroundWorker: 'running', aiProvider: 'fallback', aiProviderConfigured: false },
    });
    expect(res.body.checks.workerHeartbeatAgeMs).toBeLessThan(5000);
    expect(countRows('SELECT COUNT(*) AS n FROM demo_sessions')).toBe(sessionsBefore);
  });

  it('returns 503 degraded once the heartbeat is older than 5 s', async () => {
    http();
    startBackgroundWorker(db());
    stopBackgroundWorker();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 10_000);

    const res = await http().get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.checks.backgroundWorker).toBe('stalled');
  });

  it('serves /robots.txt', async () => {
    const res = await http().get('/robots.txt');
    expect(res.status).toBe(200);
    expect(res.text).toContain('User-agent');
  });
});
