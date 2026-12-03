import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { decideSchemaAction, moveDatabaseToBackup, SCHEMA_VERSION } from './migrate';

let singletonDb: Database.Database | null = null;

function applyPragmas(db: Database.Database): void {
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
}

function loadSchemaSql(): string {
  return fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
}

export interface InitDbOptions {
  /** Receives one line per notable event (backup, recreate, version stamp). Defaults to console. */
  log?: (line: string) => void;
}

/**
 * Opens the singleton database. A file left by an older schema is backed up and recreated first
 * (P2, see migrate.ts), so a stale `data/cleardesk.db` can never break session seeding.
 */
export function initDb(
  dbPath = process.env.SQLITE_DB_PATH ?? './data/cleardesk.db',
  options: InitDbOptions = {},
): Database.Database {
  if (singletonDb) {
    return singletonDb;
  }
  const log = options.log ?? ((line: string) => console.log(line));
  const schemaSql = loadSchemaSql();

  let stampVersion = true;
  if (dbPath !== ':memory:') {
    const resolvedDir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(resolvedDir, { recursive: true });

    const decision = decideSchemaAction(dbPath, schemaSql);
    if (decision.action === 'BACKUP_AND_RECREATE') {
      const backup = moveDatabaseToBackup(dbPath);
      log(
        `[DB] Outdated database ${dbPath} (${decision.reason}). Backed up to ${backup}; creating a new one (schema v${SCHEMA_VERSION}).`,
      );
    } else if (decision.action === 'KEEP') {
      stampVersion = decision.stampVersion;
      if (decision.stampVersion) log(`[DB] ${dbPath} matches schema v${SCHEMA_VERSION}; stamping user_version.`);
    }
  }

  const db = new Database(dbPath);
  applyPragmas(db);
  db.exec(schemaSql);
  // A database written by a newer build keeps its higher version.
  if (stampVersion && (db.pragma('user_version', { simple: true }) as number) < SCHEMA_VERSION) {
    db.pragma(`user_version = ${SCHEMA_VERSION}`);
  }
  singletonDb = db;
  return db;
}

export function createTestDb(): Database.Database {
  const db = new Database(':memory:');
  applyPragmas(db);
  db.exec(loadSchemaSql());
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