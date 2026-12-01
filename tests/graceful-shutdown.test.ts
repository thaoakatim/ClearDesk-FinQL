import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '@server/app';
import { closeDb, initDb } from '@server/db/client';
import { recordActorSwitch } from '@server/engine/actor-switch';
import { sseHub } from '@server/engine/sse-hub';
import { startBackgroundWorker, stopBackgroundWorker } from '@server/engine/worker';
import { createGracefulShutdown } from '@server/shutdown';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardesk-shutdown-'));
const dbPath = path.join(tmpDir, 'shutdown.db');
const walPath = `${dbPath}-wal`;
// An accidental re-open after closeDb() must stay in the temp dir, never ./data/cleardesk.db.
process.env.SQLITE_DB_PATH = dbPath;

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => {
  stopBackgroundWorker();
  closeDb(); // no-op when the shutdown already closed it
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

interface SseClient {
  text: () => string;
  connected: Promise<void>;
  ended: Promise<'end' | 'close'>;
}

/** Real EventSource-like client over node:http (no keep-alive agent). */
function openSse(port: number, urlPath: string): SseClient {
  let buffer = '';
  let markConnected: () => void = () => undefined;
  const connected = new Promise<void>((resolve) => {
    markConnected = resolve;
  });
  const ended = new Promise<'end' | 'close'>((resolve, reject) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: urlPath, headers: { Accept: 'text/event-stream' }, agent: false },
      (res) => {
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buffer += chunk;
          if (buffer.includes(': connected')) markConnected();
        });
        res.on('end', () => resolve('end'));
        res.on('close', () => resolve('close'));
        res.on('error', reject);
      },
    );
    req.on('error', reject);
  });
  return { text: () => buffer, connected, ended };
}

async function waitUntil(check: () => boolean, timeoutMs = 2_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return true;
}

describe('H7 — graceful shutdown with open SSE streams', () => {
  it('SIGTERM: server.shutdown reaches the stream, the stream ends, the WAL is checkpointed and exit(0) runs in < 3s', async () => {
    const db = initDb(dbPath);
    startBackgroundWorker(db);
    const server = createApp({ logRequest: () => undefined }).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const { port } = server.address() as AddressInfo;

    // Real rows in the WAL: a seeded demo session, a ticket/run/FinQL task and its Decision Brief.
    const sid = `sess-shutdown-${crypto.randomUUID()}`;
    const injected = await request(server)
      .post('/api/sandbox/inject/duplicate-clean')
      .set({ 'X-Demo-Session': sid, 'X-Actor-Role': 'CSKH_TIER1' });
    expect(injected.status).toBe(201);
    const runId = injected.body.runId as string;
    const ticketId = injected.body.ticketId as string;
    const briefWritten = await waitUntil(() => {
      const row = db.prepare('SELECT decision_brief_json FROM tickets WHERE ticket_id = ?').get(ticketId) as
        | { decision_brief_json: string | null }
        | undefined;
      return Boolean(row?.decision_brief_json);
    });
    expect(briefWritten).toBe(true);
    expect(fs.statSync(walPath).size).toBeGreaterThan(0);

    // A persona switch still inside its 5s window must be written before SQLite closes.
    recordActorSwitch(db, {
      sessionId: sid,
      runId,
      from: { personaId: 'staff-cskh_tier1', role: 'CSKH_TIER1' },
      to: { personaId: 'staff-risk_ops_tier2', role: 'RISK_OPS_TIER2' },
    });

    const sse = openSse(port, `/api/runs/${runId}/stream?session=${encodeURIComponent(sid)}&role=CSKH_TIER1`);
    await sse.connected;
    expect(sseHub.countForSession(sid)).toBe(1);

    const lines: string[] = [];
    const exit = vi.fn<(code: number) => void>();
    const poll = vi.spyOn(console, 'error');
    const shutdown = createGracefulShutdown({
      server,
      stopWorker: stopBackgroundWorker,
      closeDb,
      exit,
      log: (line) => lines.push(line),
      timeoutMs: 2_000,
    });

    const startedAt = Date.now();
    const code = await shutdown('SIGTERM');
    const elapsedMs = Date.now() - startedAt;
    await expect(sse.ended).resolves.toBeDefined();

    expect(code).toBe(0);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
    expect(elapsedMs).toBeLessThan(3_000);
    expect(sse.text()).toContain(
      'event: server.shutdown\ndata: {"type":"server.shutdown","payload":{"reason":"SIGTERM"}}\n\n',
    );
    expect(sseHub.countForSession(sid)).toBe(0);
    expect(server.listening).toBe(false);
    expect(lines).toContain('[Server] SQLite WAL closed cleanly.');
    expect(!fs.existsSync(walPath) || fs.statSync(walPath).size === 0).toBe(true);

    // A second signal (SIGINT after SIGTERM) does not run the sequence again.
    await expect(shutdown('SIGINT')).resolves.toBe(0);
    expect(exit).toHaveBeenCalledTimes(1);

    // Worker intervals are stopped: no poll runs against the closed database.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(poll.mock.calls.some((call) => String(call[0]).includes('[Worker]'))).toBe(false);

    // The checkpoint moved everything into the main file, including the flushed persona switch.
    const reopened = new Database(dbPath, { fileMustExist: true });
    try {
      const count = (sql: string, ...params: unknown[]) => (reopened.prepare(sql).get(...params) as { n: number }).n;
      expect(count('SELECT COUNT(*) AS n FROM demo_sessions WHERE session_id = ?', sid)).toBe(1);
      expect(count('SELECT COUNT(*) AS n FROM tickets WHERE ticket_id = ? AND decision_brief_json IS NOT NULL', ticketId)).toBe(1);
      expect(count("SELECT COUNT(*) AS n FROM audit_logs WHERE run_id = ? AND action = 'ROLE_SWITCHED'", runId)).toBe(1);
    } finally {
      reopened.close();
    }
  });

  it('closes SQLite even when the HTTP server never finishes closing (timeout path)', async () => {
    const order: string[] = [];
    const fakeServer = {
      close: vi.fn(() => order.push('server.close')), // never calls back
      closeAllConnections: vi.fn(() => order.push('server.closeAllConnections')),
    } as unknown as Server;
    const lines: string[] = [];
    const exit = vi.fn<(code: number) => void>();

    const code = await createGracefulShutdown({
      server: fakeServer,
      stopWorker: () => order.push('stopWorker'),
      closeDb: () => order.push('closeDb'),
      exit,
      log: (line) => lines.push(line),
      timeoutMs: 50,
    })('SIGTERM');

    expect(code).toBe(0);
    expect(exit).toHaveBeenCalledWith(0);
    expect(order).toEqual(['stopWorker', 'server.close', 'server.closeAllConnections', 'closeDb']);
    expect(lines).toContain('[Server] HTTP server did not close within 50ms; closing SQLite anyway.');
    expect(lines).toContain('[Server] SQLite WAL closed cleanly.');
  });

  it('exits 1 when the WAL checkpoint or close fails', async () => {
    const fakeServer = {
      close: (cb: (err?: Error) => void) => cb(),
      closeAllConnections: () => undefined,
    } as unknown as Server;
    const logError = vi.fn();
    const exit = vi.fn<(code: number) => void>();

    const code = await createGracefulShutdown({
      server: fakeServer,
      stopWorker: () => undefined,
      closeDb: () => {
        throw new Error('SQLITE_BUSY');
      },
      exit,
      log: () => undefined,
      logError,
    })('SIGINT');

    expect(code).toBe(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(logError).toHaveBeenCalledWith('[Server] Error closing SQLite:', expect.any(Error));
  });
});
