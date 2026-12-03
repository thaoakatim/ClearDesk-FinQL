import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { decideSchemaAction, moveDatabaseToBackup, SCHEMA_VERSION } from './migrate';

let singletonDb: Database.Database | null = null;

/**
 * Bump when `schema.sql` gains a table or column that `CREATE TABLE IF NOT EXISTS` cannot add to an
 * existing database. Stored in `PRAGMA user_version`. All data is synthetic, so an outdated file is
 * backed up and recreated instead of migrated in place.
 */
export const SCHEMA_VERSION = 3;

function applyPragmas(db: Database.Database): void {
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
}

function loadSchemaSql(): string {
  return fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
}

/** Tables and columns added after the first Live schema; a database without them cannot seed a session. */
const REQUIRED_TABLES = ['demo_sessions', 'estate_outbox', 'estate_obligations', 'merchants'] as const;
const REQUIRED_COLUMNS: ReadonlyArray<readonly [table: string, column: string]> = [
  ['customer_handoffs', 'demo_handoff_token'],
  ['wallet_accounts', 'is_sensitive_flagged'],
  // v3: retry runs after a rollback, retry backoff. The v3 audit hash also covers audit_id, task_id,
  // actor_type and actor_id, so a v2 chain would not verify: v2 files are always recreated.
  ['runs', 'retry_of_run_id'],
  ['tasks', 'next_attempt_at'],
];

function hasCurrentShape(db: Database.Database): boolean {
  const tables = new Set(
    (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map(
      (r) => r.name,
    ),
  );
  if (!REQUIRED_TABLES.every((t) => tables.has(t))) return false;
  return REQUIRED_COLUMNS.every(([table, column]) => {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    return columns.some((c) => c.name === column);
  });
}

function backupPath(dbPath: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `${dbPath}.bak-${stamp}`;
}

/**
 * Runs before the schema is applied to a file database.
 * - missing or empty file, or a database at SCHEMA_VERSION: nothing to do;
 * - user_version 0 but already the current shape (created before versioning): stamp it;
 * - older and outdated: checkpoint the WAL, copy to `<db>.bak-<timestamp>`, close the handle, then delete
 *   the db/-wal/-shm files so the caller creates a fresh database;
 * - newer than this build: refuse to start (never downgrade silently).
 */
function guardSchemaVersion(dbPath: string): void {
  if (!fs.existsSync(dbPath) || fs.statSync(dbPath).size === 0) return;

  const probe = new Database(dbPath);
  try {
    const userVersion = Number(probe.pragma('user_version', { simple: true }));
    if (userVersion > SCHEMA_VERSION) {
      throw new Error(
        `ERR_DB_SCHEMA_NEWER: ${dbPath} has schema version ${userVersion}, this build supports ${SCHEMA_VERSION}. Refusing to start.`,
      );
    }
    if (userVersion === SCHEMA_VERSION) return;
    if (hasCurrentShape(probe)) {
      probe.pragma(`user_version = ${SCHEMA_VERSION}`);
      console.info(`[DB] ${dbPath}: stamped schema version ${SCHEMA_VERSION} (shape already current).`);
      return;
    }
    // Flush the WAL into the main file so the copy below is complete.
    probe.pragma('wal_checkpoint(TRUNCATE)');
    const backup = backupPath(dbPath);
    fs.copyFileSync(dbPath, backup);
    console.warn(
      `[DB] ${dbPath} has schema version ${userVersion} (< ${SCHEMA_VERSION}) and an outdated shape. ` +
        `Backed up to ${backup}; recreating the database (data is synthetic).`,
    );
  } finally {
    // Close before any delete: an open handle would keep the -wal/-shm files alive.
    if (probe.open) probe.close();
  }

  // Reached only for the outdated case (the other paths return above).
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(`${dbPath}${suffix}`, { force: true });
  }
}

export function initDb(dbPath = process.env.SQLITE_DB_PATH ?? './data/cleardesk.db'): Database.Database {
  if (singletonDb) {
    return singletonDb;
  }
  const log = options.log ?? ((line: string) => console.log(line));
  const schemaSql = loadSchemaSql();

  let stampVersion = true;
  if (dbPath !== ':memory:') {
    const resolvedDir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(resolvedDir, { recursive: true });
    guardSchemaVersion(dbPath);
  }

  const db = new Database(dbPath);
  applyPragmas(db);
  db.exec(loadSchemaSql());
  db.pragma(`user_version = ${SCHEMA_VERSION}`);
  singletonDb = db;
  return db;
}

export function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  applyPragmas(db);
  db.exec(loadSchemaSql());
  db.pragma(`user_version = ${SCHEMA_VERSION}`);
  return db;
}

export function getDb(): Database.Database {
  if (!singletonDb) {
    return initDb();
  }
  return singletonDb;
}

export function closeDb(): void {
  const db = singletonDb;
  if (!db) {
    return;
  }
  singletonDb = null;
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } finally {
    // Close even when the checkpoint failed (the error still propagates): an open handle would
    // keep the WAL un-checkpointed until the process dies.
    db.close();
  }
}