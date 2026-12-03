import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeDb, initDb, SCHEMA_VERSION } from '@server/db/client';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { ensureSession } from '@server/db/repositories/session.repo';

let dir: string;
let dbPath: string;

function backups(): string[] {
  return fs.readdirSync(dir).filter((f) => f.includes('.bak-'));
}

/** A database as the first Live release created it: no versioning, no estate/outbox tables or new columns. */
function createLegacyDb(): void {
  const legacy = new Database(dbPath);
  legacy.pragma('journal_mode = WAL');
  legacy.exec(`
    CREATE TABLE demo_sessions (session_id TEXT PRIMARY KEY, created_at TEXT NOT NULL, last_active_at TEXT NOT NULL);
    CREATE TABLE wallet_accounts (session_id TEXT NOT NULL, account_id TEXT NOT NULL, PRIMARY KEY (session_id, account_id));
    CREATE TABLE customer_handoffs (handoff_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, token_hash TEXT NOT NULL);
    INSERT INTO demo_sessions VALUES ('old-session', '2026-11-27T00:00:00.000Z', '2026-11-27T00:00:00.000Z');
  `);
  legacy.close();
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardesk-db-'));
  dbPath = path.join(dir, 'cleardesk.db');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

afterEach(() => {
  closeDb();
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('P2 — schema versioning guard', () => {
  it('creates a fresh database at the current version without a backup', () => {
    const db = initDb(dbPath);
    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(backups()).toHaveLength(0);
  });

  it('backs up and recreates a legacy database, then seeds a new session', () => {
    createLegacyDb();

    const db = initDb(dbPath);

    expect(backups()).toHaveLength(1);
    const backup = new Database(path.join(dir, backups()[0]), { readonly: true });
    expect(backup.prepare("SELECT COUNT(*) AS n FROM demo_sessions WHERE session_id = 'old-session'").get()).toEqual({ n: 1 });
    backup.close();

    // The recreated database has the new tables/columns and the old data is gone.
    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(db.prepare("SELECT COUNT(*) AS n FROM demo_sessions WHERE session_id = 'old-session'").get()).toEqual({ n: 0 });
    const columns = (db.prepare('PRAGMA table_info(customer_handoffs)').all() as Array<{ name: string }>).map((c) => c.name);
    expect(columns).toContain('demo_handoff_token');
    expect(() => ensureSession(db, 'fresh-session', seedSandboxForSession)).not.toThrow();
    const seeded = db.prepare("SELECT COUNT(*) AS n FROM wallet_accounts WHERE session_id = 'fresh-session'").get() as { n: number };
    expect(seeded.n).toBeGreaterThan(0);
  });

  it('v2 → v3: a version-2 database (no retry_of_run_id / next_attempt_at, old audit hash) is backed up and recreated', () => {
    const v2 = new Database(dbPath);
    v2.exec(`
      CREATE TABLE demo_sessions (session_id TEXT PRIMARY KEY, created_at TEXT NOT NULL, last_active_at TEXT NOT NULL);
      CREATE TABLE estate_outbox (outbox_id TEXT PRIMARY KEY);
      CREATE TABLE estate_obligations (obligation_id TEXT PRIMARY KEY);
      CREATE TABLE merchants (merchant_id TEXT PRIMARY KEY);
      CREATE TABLE customer_handoffs (handoff_id TEXT PRIMARY KEY, demo_handoff_token TEXT);
      CREATE TABLE wallet_accounts (account_id TEXT PRIMARY KEY, is_sensitive_flagged INTEGER);
      CREATE TABLE runs (run_id TEXT PRIMARY KEY, parent_run_id TEXT);
      CREATE TABLE tasks (task_id TEXT PRIMARY KEY, lease_expires_at TEXT);
      INSERT INTO demo_sessions VALUES ('v2-session', 'a', 'b');
    `);
    v2.pragma('user_version = 2');
    v2.close();

    const db = initDb(dbPath);

    expect(backups()).toHaveLength(1);
    expect(db.pragma('user_version', { simple: true })).toBe(3);
    const runColumns = (db.prepare('PRAGMA table_info(runs)').all() as Array<{ name: string }>).map((c) => c.name);
    const taskColumns = (db.prepare('PRAGMA table_info(tasks)').all() as Array<{ name: string }>).map((c) => c.name);
    expect(runColumns).toContain('retry_of_run_id');
    expect(taskColumns).toContain('next_attempt_at');
    expect(db.prepare("SELECT COUNT(*) AS n FROM demo_sessions WHERE session_id = 'v2-session'").get()).toEqual({ n: 0 });
  });

  it('keeps the data of a database already at the current version', () => {
    initDb(dbPath).prepare("INSERT INTO demo_sessions VALUES ('keep-me', 'a', 'b')").run();
    closeDb();

    const db = initDb(dbPath);

    expect(db.prepare("SELECT COUNT(*) AS n FROM demo_sessions WHERE session_id = 'keep-me'").get()).toEqual({ n: 1 });
    expect(backups()).toHaveLength(0);
  });

  it('stamps an unversioned database that already has the current shape instead of wiping it', () => {
    initDb(dbPath).prepare("INSERT INTO demo_sessions VALUES ('keep-me', 'a', 'b')").run();
    closeDb();
    const unversioned = new Database(dbPath);
    unversioned.pragma('user_version = 0');
    unversioned.close();

    const db = initDb(dbPath);

    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(db.prepare("SELECT COUNT(*) AS n FROM demo_sessions WHERE session_id = 'keep-me'").get()).toEqual({ n: 1 });
    expect(backups()).toHaveLength(0);
  });

  it('refuses a database written by a newer build and leaves it untouched', () => {
    const future = new Database(dbPath);
    future.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
    future.exec('CREATE TABLE marker (id INTEGER)');
    future.close();

    expect(() => initDb(dbPath)).toThrow(/ERR_DB_SCHEMA_NEWER/);

    const check = new Database(dbPath, { readonly: true });
    expect(check.prepare("SELECT name FROM sqlite_master WHERE name = 'marker'").get()).toBeDefined();
    check.close();
    expect(backups()).toHaveLength(0);
  });
});
