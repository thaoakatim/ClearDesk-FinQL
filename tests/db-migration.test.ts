import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedSandboxForSession } from '@server/adapter/sandbox/seed-data';
import { closeDb, initDb } from '@server/db/client';
import { backupPathFor, findSchemaDrift, SCHEMA_VERSION } from '@server/db/migrate';
import { ensureSession } from '@server/db/repositories/session.repo';

const SCHEMA_SQL = fs.readFileSync(path.resolve(process.cwd(), 'src/server/db/schema.sql'), 'utf8');

let dir: string;
let dbFile: string;
let logs: string[];
const log = (line: string) => logs.push(line);

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleardesk-migrate-'));
  dbFile = path.join(dir, 'data', 'cleardesk.db');
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  logs = [];
});

afterEach(() => {
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

function backupsOf(file: string): string[] {
  const folder = path.dirname(file);
  return fs.readdirSync(folder).filter((n) => n.startsWith(`${path.basename(file)}.bak-`) && !/-(wal|shm)$/.test(n));
}

function insertSession(db: Database.Database, id: string): void {
  const now = new Date().toISOString();
  db.prepare('INSERT INTO demo_sessions (session_id, created_at, last_active_at) VALUES (?, ?, ?)').run(id, now, now);
}

/** A file written by the v1.2 schema: `wallet_accounts` has no is_sensitive_flagged columns, plus a KYB leftover. */
function writeLegacyDb(file: string): void {
  const db = new Database(file);
  db.exec(SCHEMA_SQL);
  db.exec('ALTER TABLE wallet_accounts DROP COLUMN is_sensitive_flagged');
  db.exec('ALTER TABLE wallet_accounts DROP COLUMN sensitive_flag_reason');
  db.exec('CREATE TABLE merchants_kyb (merchant_id TEXT PRIMARY KEY)');
  insertSession(db, 'legacy-session');
  db.close();
}

function writeCurrentDb(file: string, userVersion: number): void {
  const db = new Database(file);
  db.exec(SCHEMA_SQL);
  insertSession(db, 'keep-me');
  db.pragma(`user_version = ${userVersion}`);
  db.close();
}

function columnsOf(db: Database.Database, table: string): string[] {
  return (db.prepare(`PRAGMA table_info("${table}")`).all() as Array<{ name: string }>).map((c) => c.name);
}

describe('P2 — SQLite schema versioning and recovery', () => {
  it('reproduces the bug: seeding a session into a v1.2 database fails', () => {
    writeLegacyDb(dbFile);
    const legacy = new Database(dbFile);
    legacy.pragma('foreign_keys = ON');
    expect(() => ensureSession(legacy, 'new-session', seedSandboxForSession)).toThrow();
    legacy.close();
  });

  it('detects the missing columns of an old file but ignores leftover tables', () => {
    writeLegacyDb(dbFile);
    const legacy = new Database(dbFile, { readonly: true });
    const drift = findSchemaDrift(legacy, SCHEMA_SQL);
    legacy.close();
    expect(drift).toHaveLength(1);
    expect(drift[0]).toContain('wallet_accounts');
    expect(drift[0]).toContain('is_sensitive_flagged');
    expect(drift.join(' ')).not.toContain('merchants_kyb');
  });

  it('backs up an outdated file, recreates it, and the next session seeds fine', () => {
    writeLegacyDb(dbFile);

    const db = initDb(dbFile, { log });

    expect(logs.join('\n')).toMatch(/Outdated database .*wallet_accounts lacks column/);
    const backups = backupsOf(dbFile);
    expect(backups).toHaveLength(1);
    const backup = new Database(path.join(path.dirname(dbFile), backups[0]), { readonly: true });
    expect(backup.prepare('SELECT session_id FROM demo_sessions').all()).toEqual([{ session_id: 'legacy-session' }]);
    expect(columnsOf(backup, 'wallet_accounts')).not.toContain('is_sensitive_flagged');
    backup.close();

    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(columnsOf(db, 'wallet_accounts')).toEqual(expect.arrayContaining(['is_sensitive_flagged', 'sensitive_flag_reason']));
    expect(db.prepare('SELECT COUNT(*) AS n FROM demo_sessions').get()).toEqual({ n: 0 });
    expect(() => ensureSession(db, 'new-session', seedSandboxForSession)).not.toThrow();
    expect((db.prepare('SELECT COUNT(*) AS n FROM wallet_accounts').get() as { n: number }).n).toBeGreaterThan(0);
  });

  it('v2 -> v3: a version-2 file without tasks.next_attempt_at is backed up and recreated', () => {
    const v2 = new Database(dbFile);
    v2.exec(SCHEMA_SQL);
    v2.exec('ALTER TABLE tasks DROP COLUMN next_attempt_at');
    insertSession(v2, 'v2-session');
    v2.pragma('user_version = 2');
    v2.close();
    const db = initDb(dbFile, { log });
    expect(logs.join('\n')).toMatch(/Outdated database .*tasks lacks column\(s\) next_attempt_at/);
    expect(backupsOf(dbFile)).toHaveLength(1);
    expect(db.pragma('user_version', { simple: true })).toBe(3);
    expect(columnsOf(db, 'runs')).toContain('retry_of_run_id');
    expect(columnsOf(db, 'tasks')).toContain('next_attempt_at');
    expect(db.prepare("SELECT COUNT(*) AS n FROM demo_sessions WHERE session_id = 'v2-session'").get()).toEqual({ n: 0 });
  });
  it('a file stamped with the current version but missing a column is backed up and recreated', () => {
    const stamped = new Database(dbFile);
    stamped.exec(SCHEMA_SQL);
    stamped.exec('ALTER TABLE tasks DROP COLUMN next_attempt_at');
    insertSession(stamped, 'mis-stamped');
    stamped.pragma(`user_version = ${SCHEMA_VERSION}`);
    stamped.close();
    const db = initDb(dbFile, { log });
    expect(logs.join('\n')).toMatch(/Outdated database .*tasks lacks column\(s\) next_attempt_at/);
    expect(backupsOf(dbFile)).toHaveLength(1);
    expect(columnsOf(db, 'tasks')).toContain('next_attempt_at');
    expect(db.prepare('SELECT COUNT(*) AS n FROM demo_sessions').get()).toEqual({ n: 0 });
  });
  it('keeps a current-schema file that predates versioning (user_version 0) and stamps it', () => {
    writeCurrentDb(dbFile, 0);

    const db = initDb(dbFile, { log });

    expect(backupsOf(dbFile)).toEqual([]);
    expect(logs.join('\n')).toContain('stamping user_version');
    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(db.prepare('SELECT session_id FROM demo_sessions').all()).toEqual([{ session_id: 'keep-me' }]);
  });

  it('leaves a file already at the current version untouched and silent', () => {
    writeCurrentDb(dbFile, SCHEMA_VERSION);

    const db = initDb(dbFile, { log });

    expect(logs).toEqual([]);
    expect(backupsOf(dbFile)).toEqual([]);
    expect(db.prepare('SELECT session_id FROM demo_sessions').all()).toEqual([{ session_id: 'keep-me' }]);
  });

  it('never wipes or downgrades a file written by a newer build (rollback)', () => {
    writeCurrentDb(dbFile, SCHEMA_VERSION + 5);

    const db = initDb(dbFile, { log });

    expect(backupsOf(dbFile)).toEqual([]);
    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION + 5);
    expect(db.prepare('SELECT session_id FROM demo_sessions').all()).toEqual([{ session_id: 'keep-me' }]);
  });

  it('moves a corrupt file aside instead of crashing the server', () => {
    fs.writeFileSync(dbFile, 'this is not a sqlite database '.repeat(40));

    const db = initDb(dbFile, { log });

    expect(logs.join('\n')).toContain('Outdated database');
    expect(backupsOf(dbFile)).toHaveLength(1);
    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
    expect(() => ensureSession(db, 'after-corrupt', seedSandboxForSession)).not.toThrow();
  });

  it('creates a new file (and its folder) without any backup', () => {
    const nested = path.join(dir, 'a', 'b', 'cleardesk.db');

    const db = initDb(nested, { log });

    expect(fs.existsSync(nested)).toBe(true);
    expect(logs).toEqual([]);
    expect(backupsOf(nested)).toEqual([]);
    expect(db.pragma('user_version', { simple: true })).toBe(SCHEMA_VERSION);
  });

  it('never overwrites an earlier backup made in the same second', () => {
    const when = new Date('2026-12-02T04:34:07.123Z');
    const first = backupPathFor(dbFile, when);
    expect(first).toBe(`${dbFile}.bak-20261202T043407Z`);
    fs.writeFileSync(first, 'x');
    expect(backupPathFor(dbFile, when)).toBe(`${first}-1`);
  });
});