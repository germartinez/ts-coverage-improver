import * as fs from 'node:fs';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.js';

export type AppDatabase = BetterSQLite3Database<typeof schema>;

export interface SqliteHandle {
  /** Typed Drizzle client for queries. */
  readonly db: AppDatabase;
  /** Underlying connection, for pragmas and explicit `BEGIN IMMEDIATE` transactions. */
  readonly connection: Database.Database;
  close(): void;
}

/**
 * Committed migrations live in `backend/drizzle`. The relative path is the same
 * from `src/…` (Vitest) and `dist/…` (compiled build).
 */
export const DEFAULT_MIGRATIONS_DIR = path.resolve(import.meta.dirname, '../../../../drizzle');

/** How long a connection waits for a competing writer before failing with SQLITE_BUSY. */
const BUSY_TIMEOUT_MS = 5_000;

/**
 * Opens a SQLite connection configured for a single-host, multi-connection workload:
 * - WAL: readers never block the writer (API reads while workers write job progress).
 * - busy_timeout: concurrent writers queue instead of failing immediately.
 * - foreign_keys: SQLite disables FK enforcement by default.
 * - synchronous=NORMAL: durable across application crashes in WAL mode.
 */
export function openSqlite(databasePath: string): SqliteHandle {
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }

  const connection = new Database(databasePath);
  connection.pragma('journal_mode = WAL');
  connection.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
  connection.pragma('foreign_keys = ON');
  connection.pragma('synchronous = NORMAL');

  return {
    db: drizzle(connection, { schema }),
    connection,
    close: () => {
      if (connection.open) connection.close();
    },
  };
}

/** Applies pending migrations. Idempotent: already-applied migrations are skipped. */
export function runMigrations(
  handle: SqliteHandle,
  migrationsFolder: string = DEFAULT_MIGRATIONS_DIR,
): void {
  migrate(handle.db, { migrationsFolder });
}
