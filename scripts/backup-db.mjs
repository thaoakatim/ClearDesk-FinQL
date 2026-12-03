#!/usr/bin/env node
/**
 * SQLite backup / restore for ClearDesk FinQL (P6).
 *
 *   node scripts/backup-db.mjs                     online backup → <db dir>/backups/cleardesk-<timestamp>.db, keeps the 5 newest
 *   node scripts/backup-db.mjs --restore <file>    restore a backup (STOP the app first)
 *
 * Options: --db <path> (default $SQLITE_DB_PATH or ./data/cleardesk.db), --keep <n> (default 5).
 * Backups use better-sqlite3's online backup API, so the app may keep running while it copies;
 * the copy includes everything committed to the WAL. Data is 100% synthetic.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';

const DEFAULT_KEEP = 5;
const BACKUP_PATTERN = /^cleardesk-\d{4}-\d{2}-\d{2}T[\d-]+Z\.db$/;

function parseArgs(argv) {
  const args = { db: process.env.SQLITE_DB_PATH || './data/cleardesk.db', keep: DEFAULT_KEEP, restore: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--db') args.db = argv[++i];
    else if (arg === '--keep') args.keep = Number(argv[++i]);
    else if (arg === '--restore') args.restore = argv[++i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!Number.isInteger(args.keep) || args.keep < 1) throw new Error('--keep must be a positive integer');
  return args;
}

export function backupDir(dbPath) {
  return path.join(path.dirname(path.resolve(dbPath)), 'backups');
}

function integrityOk(file) {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    return db.pragma('integrity_check', { simple: true }) === 'ok';
  } finally {
    db.close();
  }
}

/** Online backup of `dbPath`; returns the new file and the backups removed by rotation. */
export async function backupDatabase(dbPath, keep = DEFAULT_KEEP) {
  if (!fs.existsSync(dbPath)) throw new Error(`Database not found: ${dbPath}`);
  const dir = backupDir(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(dir, `cleardesk-${stamp}.db`);

  const db = new Database(dbPath, { fileMustExist: true });
  try {
    await db.backup(target);
  } finally {
    db.close();
  }
  // The copy inherits WAL mode; a backup is one self-contained file (no -wal / -shm beside it).
  const copy = new Database(target);
  try {
    copy.pragma('journal_mode = DELETE');
  } finally {
    copy.close();
  }
  if (!integrityOk(target)) {
    fs.rmSync(target, { force: true });
    throw new Error(`Backup failed integrity_check: ${target}`);
  }

  const backups = fs
    .readdirSync(dir)
    .filter((f) => BACKUP_PATTERN.test(f))
    .sort()
    .reverse();
  const removed = backups.slice(keep).map((f) => path.join(dir, f));
  for (const file of removed) {
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${file}${suffix}`, { force: true });
  }
  return { file: target, removed };
}

/**
 * Replaces `dbPath` with `backupFile`. The current file (and its -wal/-shm) is kept as
 * `<db>.pre-restore-<timestamp>`. Run only while the app is stopped.
 */
export function restoreDatabase(dbPath, backupFile) {
  if (!fs.existsSync(backupFile)) throw new Error(`Backup not found: ${backupFile}`);
  if (!integrityOk(backupFile)) throw new Error(`Backup failed integrity_check: ${backupFile}`);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const keptAs = `${dbPath}.pre-restore-${stamp}`;
  if (fs.existsSync(dbPath)) {
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(`${dbPath}${suffix}`)) fs.renameSync(`${dbPath}${suffix}`, `${keptAs}${suffix}`);
    }
  }
  fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  fs.copyFileSync(backupFile, dbPath);
  return { restored: dbPath, previous: fs.existsSync(keptAs) ? keptAs : null };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.restore) {
    const out = restoreDatabase(args.db, args.restore);
    console.log(`[backup-db] restored ${args.restore} → ${out.restored}${out.previous ? ` (previous kept as ${out.previous})` : ''}`);
    return;
  }
  const out = await backupDatabase(args.db, args.keep);
  console.log(`[backup-db] backup ${out.file}${out.removed.length ? `; rotated out ${out.removed.length}` : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`[backup-db] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
