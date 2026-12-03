import fs from 'node:fs';
import Database from 'better-sqlite3';

/**
 * Schema versioning for the SQLite file (P2).
 *
 * `schema.sql` only uses `CREATE TABLE IF NOT EXISTS`, so a database file created by an older
 * schema never gains the new columns or foreign keys, and seeding a session then fails
 * (e.g. "FOREIGN KEY constraint failed"). All data is synthetic and sessions expire after 24h, so
 * an incompatible file is backed up and recreated instead of being migrated column by column.
 *
 * Bump SCHEMA_VERSION whenever `schema.sql` changes in a way `IF NOT EXISTS` cannot apply.
 * v3: `runs.retry_of_run_id`, `tasks.next_attempt_at`, and the audit hash chain v3 (a v2 chain does not
 * verify, so a v2 file is always recreated; the missing columns make `findSchemaDrift` report it).
 */
export const SCHEMA_VERSION = 3;

export type SchemaDecision =
  /** No file, or an empty one: create from schema.sql. */
  | { action: 'CREATE' }
  /** Same version, or an older stamp whose tables match schema.sql: keep the data. */
  | { action: 'KEEP'; stampVersion: boolean }
  /** Incompatible or unreadable: move the file aside and create a new one. */
  | { action: 'BACKUP_AND_RECREATE'; reason: string };

interface TableShape {
  columns: Set<string>;
  foreignKeys: Set<string>;
}

function readShapes(db: Database.Database): Map<string, TableShape> {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as Array<{ name: string }>;
  const shapes = new Map<string, TableShape>();
  for (const { name } of tables) {
    // Table names come from sqlite_master, never from user input.
    const columns = (db.prepare(`PRAGMA table_info("${name}")`).all() as Array<{ name: string }>).map((c) => c.name);
    const fks = (
      db.prepare(`PRAGMA foreign_key_list("${name}")`).all() as Array<{ table: string; from: string; to: string }>
    ).map((f) => `${f.from}->${f.table}.${f.to}`);
    shapes.set(name, { columns: new Set(columns), foreignKeys: new Set(fks) });
  }
  return shapes;
}

/**
 * Differences that make an existing file unusable for the current code: a table that lacks a column
 * or a foreign key that schema.sql defines. Missing tables are fine (IF NOT EXISTS creates them) and
 * leftovers of removed tables (e.g. `merchants_kyb`) are ignored.
 */
export function findSchemaDrift(existing: Database.Database, schemaSql: string): string[] {
  const fresh = new Database(':memory:');
  try {
    fresh.exec(schemaSql);
    const wanted = readShapes(fresh);
    const have = readShapes(existing);
    const drift: string[] = [];
    for (const [table, want] of wanted) {
      const current = have.get(table);
      if (!current) continue;
      const missingColumns = [...want.columns].filter((c) => !current.columns.has(c));
      if (missingColumns.length > 0) drift.push(`${table} lacks column(s) ${missingColumns.join(', ')}`);
      const missingFks = [...want.foreignKeys].filter((f) => !current.foreignKeys.has(f));
      if (missingFks.length > 0) drift.push(`${table} lacks foreign key(s) ${missingFks.join(', ')}`);
    }
    return drift;
  } finally {
    fresh.close();
  }
}

/** Looks at the file without changing it (opened read-only). */
export function decideSchemaAction(dbPath: string, schemaSql: string): SchemaDecision {
  if (!fs.existsSync(dbPath) || fs.statSync(dbPath).size === 0) return { action: 'CREATE' };

  let existing: Database.Database;
  try {
    existing = new Database(dbPath, { readonly: true, fileMustExist: true });
  } catch (err) {
    return { action: 'BACKUP_AND_RECREATE', reason: `file cannot be opened (${errorName(err)})` };
  }
  try {
    const version = existing.pragma('user_version', { simple: true }) as number;
    if (version > SCHEMA_VERSION) {
      // Written by a newer build (a rollback): never wipe it, the older code may still work on it.
      return { action: 'KEEP', stampVersion: false };
    }
    // Also checked at the current version: a file stamped with this version by an earlier build can still lack
    // columns (`no such column: retry_of_run_id` when schema.sql creates its index).
    const drift = findSchemaDrift(existing, schemaSql);
    if (drift.length > 0) {
      return {
        action: 'BACKUP_AND_RECREATE',
        reason: `schema version ${version}, expected ${SCHEMA_VERSION}, and ${drift.join('; ')}`,
      };
    }
    return { action: 'KEEP', stampVersion: version < SCHEMA_VERSION };
  } catch (err) {
    return { action: 'BACKUP_AND_RECREATE', reason: `file is not a readable database (${errorName(err)})` };
  } finally {
    existing.close();
  }
}

function errorName(err: unknown): string {
  return err instanceof Error ? err.name : 'unknown error';
}

/** `cleardesk.db` -> `cleardesk.db.bak-20261202T043407Z`; a numeric suffix avoids overwriting a backup. */
export function backupPathFor(dbPath: string, now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const base = `${dbPath}.bak-${stamp}`;
  let candidate = base;
  for (let n = 1; fs.existsSync(candidate); n++) candidate = `${base}-${n}`;
  return candidate;
}

/**
 * Moves the database aside as one consistent file. The WAL is folded in first when the file can be
 * opened; for an unreadable file the sidecar files are moved next to it unchanged.
 */
export function moveDatabaseToBackup(dbPath: string, now: Date = new Date()): string {
  try {
    const db = new Database(dbPath, { fileMustExist: true });
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } finally {
      db.close();
    }
  } catch (err) {
    console.warn(`[DB] Could not checkpoint ${dbPath} before backup (${errorName(err)}); moving the files as they are.`);
  }
  const backup = backupPathFor(dbPath, now);
  fs.renameSync(dbPath, backup);
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${dbPath}${suffix}`;
    if (fs.existsSync(sidecar)) fs.renameSync(sidecar, `${backup}${suffix}`);
  }
  return backup;
}