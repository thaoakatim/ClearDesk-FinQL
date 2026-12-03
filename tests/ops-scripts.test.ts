import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { backupDatabase, restoreDatabase } from '../scripts/backup-db.mjs';
import { runSmoke } from '../scripts/smoke-live.mjs';
import { createApp } from '@server/app';
import { closeDb, initDb } from '@server/db/client';
import { runJanitorOnce, startBackgroundWorker, stopBackgroundWorker } from '@server/engine/worker';

describe('P6 — scripts/backup-db.mjs', () => {
  let dir: string;
  let dbPath: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardesk-backup-'));
    dbPath = path.join(dir, 'cleardesk.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.exec("CREATE TABLE t (v TEXT); INSERT INTO t VALUES ('before')");
    db.close();
  });
  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
  const readValue = () => {
    const check = new Database(dbPath, { readonly: true });
    const row = check.prepare('SELECT v FROM t').get();
    check.close();
    return row;
  };

  it('backs up online (WAL included) and restores it over the live file, keeping the old file aside', async () => {
    const before = await backupDatabase(dbPath, 5);
    expect(fs.existsSync(before.file)).toBe(true);

    const db = new Database(dbPath);
    db.exec("UPDATE t SET v = 'after'");
    db.close();
    expect(readValue()).toEqual({ v: 'after' });

    const out = restoreDatabase(dbPath, before.file);
    expect(out.previous).toMatch(/pre-restore-/);
    expect(readValue()).toEqual({ v: 'before' });
  });

  it('keeps only the newest N backups', async () => {
    const made: string[] = [];
    for (let i = 0; i < 3; i++) {
      await pause();
      made.push((await backupDatabase(dbPath, 2)).file);
    }
    const left = fs.readdirSync(path.join(dir, 'backups')).map((f) => path.join(dir, 'backups', f));
    expect(left.sort()).toEqual(made.slice(1).sort());
  });

  it('refuses a missing database or backup', async () => {
    await expect(backupDatabase(path.join(dir, 'nope.db'))).rejects.toThrow(/not found/);
    expect(() => restoreDatabase(dbPath, path.join(dir, 'nope.db'))).toThrow(/not found/);
  });
});

describe('P6 — Session Janitor checkpoints the WAL', () => {
  it('runJanitorOnce truncates a grown -wal file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardesk-wal-'));
    const file = path.join(dir, 'wal.db');
    const db = new Database(file);
    db.pragma('journal_mode = WAL');
    db.exec('CREATE TABLE demo_sessions (session_id TEXT PRIMARY KEY, created_at TEXT, last_active_at TEXT)');
    const insert = db.prepare('INSERT INTO demo_sessions VALUES (?, ?, ?)');
    const now = new Date().toISOString();
    db.transaction(() => {
      for (let i = 0; i < 2_000; i++) insert.run(`s-${i}-${'x'.repeat(200)}`, now, now);
    })();
    expect(fs.statSync(`${file}-wal`).size).toBeGreaterThan(100_000);

    const out = runJanitorOnce(db, 24);

    expect(out).toEqual({ purged: 0, walBusy: false });
    expect(fs.statSync(`${file}-wal`).size).toBe(0);
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('P7 — scripts/smoke-live.mjs against a real server', () => {
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;
  let baseUrl: string;

  beforeAll(async () => {
    process.env.SQLITE_DB_PATH = ':memory:';
    const db = initDb(':memory:');
    startBackgroundWorker(db, 24);
    server = createApp().listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterAll(() => {
    stopBackgroundWorker();
    server.closeAllConnections();
    server.close();
    closeDb();
    vi.restoreAllMocks();
  });

  it('every check passes, including the optional rate-limit check', async () => {
    const results = await runSmoke(baseUrl, { rateLimit: true });
    const failed = results.filter((r) => !r.ok);
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
    expect(results.length).toBeGreaterThanOrEqual(13);
  }, 60_000);
});
