import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '@server/app';
import { initDb } from '@server/db/client';
import { apiErrorHandler } from '@server/http/middleware/error-handler';
import { requestContext, type RequestLogEntry } from '@server/http/middleware/request-context';

process.env.SQLITE_DB_PATH = ':memory:';
initDb(':memory:');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function throwingApp() {
  const app = express();
  app.use(requestContext(() => undefined));
  app.get('/api/boom', () => {
    throw new Error('SQLITE_ERROR near "x" at /app/src/server/db/client.ts:42');
  });
  app.use(apiErrorHandler);
  return app;
}

describe('H10 — errors never leak internals in production', () => {
  it('a 500 returns only ERR_INTERNAL + requestId; details go to the server log', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await request(throwingApp()).get('/api/boom');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'ERR_INTERNAL', message: expect.any(String), requestId: res.headers['x-request-id'] },
    });
    const body = JSON.stringify(res.body);
    for (const leak of ['SQLITE_ERROR', 'client.ts', '/app/src', ' at ']) expect(body).not.toContain(leak);
    expect(String(logged.mock.calls[0]?.[0])).toContain(res.headers['x-request-id'] as string);
    expect(String(logged.mock.calls[0]?.[0])).toContain('SQLITE_ERROR');
  });

  it('outside production the message is kept for debugging', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await request(throwingApp()).get('/api/boom');
    expect(res.body.error.message).toContain('SQLITE_ERROR');
  });

  it('malformed JSON is a 400 client error, not a 500', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const res = await request(createApp({ logRequest: () => undefined }))
      .post('/api/tickets')
      .set({ 'Content-Type': 'application/json', 'X-Demo-Session': 'sess-bad-json' })
      .send('{"title": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('ERR_BAD_REQUEST');
  });
});

describe('H10 — structured request log', () => {
  it('logs method, path, status, ms and an 8-char session prefix; the Handoff token is redacted', async () => {
    const entries: RequestLogEntry[] = [];
    const app = createApp({ logRequest: (e) => entries.push(e) });

    await request(app).get('/api/tickets').set('X-Demo-Session', 'sess-abcdef12-3456-7890');
    await request(app).get('/api/handoff/0123456789abcdef0123456789abcdef');

    expect(entries[0]).toMatchObject({
      level: 'info',
      msg: 'http_request',
      method: 'GET',
      path: '/api/tickets',
      status: 200,
      session: 'abcdef12',
    });
    expect(entries[0].ms).toEqual(expect.any(Number));
    expect(entries[1]).toMatchObject({ path: '/api/handoff/:token', status: 404, level: 'warn' });
    expect(JSON.stringify(entries)).not.toContain('0123456789abcdef');
  });
});
