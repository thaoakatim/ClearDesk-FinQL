import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

let singletonDb: Database.Database | null = null;

function applyPragmas(db: Database.Database): void {
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
}

function loadSchemaSql(): string {
  return fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
}

export function initDb(dbPath = process.env.SQLITE_DB_PATH ?? './data/cleardesk.db'): Database.Database {
  if (singletonDb) {
    return singletonDb;
  }

  if (dbPath !== ':memory:') {
    const resolvedDir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(resolvedDir, { recursive: true });
  }

  const db = new Database(dbPath);
  applyPragmas(db);
  db.exec(loadSchemaSql());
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
  if (!singletonDb) {
    return;
  }
  try {
    singletonDb.pragma('wal_checkpoint(TRUNCATE)');
    singletonDb.close();
  } finally {
    singletonDb = null;
  }
}
