import * as fs from 'node:fs';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.js';

export type AppDatabase = BetterSQLite3Database<typeof schema>;

export interface SqliteHandle {
  readonly db: AppDatabase;
  readonly connection: Database.Database;
  close(): void;
}

export const DEFAULT_MIGRATIONS_DIR = path.resolve(import.meta.dirname, '../../../../drizzle');

const BUSY_TIMEOUT_MS = 5_000;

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

export function runMigrations(
  handle: SqliteHandle,
  migrationsFolder: string = DEFAULT_MIGRATIONS_DIR,
): void {
  migrate(handle.db, { migrationsFolder });
}
