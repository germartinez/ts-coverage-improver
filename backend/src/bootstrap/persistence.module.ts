import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import {
  openSqlite,
  runMigrations,
  type SqliteHandle,
} from '../infrastructure/persistence/sqlite/database.js';
import { APP_CONFIG, SQLITE } from './tokens.js';

/**
 * Owns the SQLite connection lifecycle: opens it, applies pending migrations
 * before the application accepts requests, and closes it on shutdown.
 */
@Global()
@Module({
  providers: [
    {
      provide: SQLITE,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): SqliteHandle => {
        const handle = openSqlite(config.databasePath);
        try {
          runMigrations(handle);
        } catch (error) {
          handle.close();
          throw error;
        }
        new Logger('Persistence').log('SQLite ready, migrations applied');
        return handle;
      },
    },
  ],
  exports: [SQLITE],
})
export class PersistenceModule implements OnApplicationShutdown {
  constructor(@Inject(SQLITE) private readonly sqlite: SqliteHandle) {}

  onApplicationShutdown(): void {
    this.sqlite.close();
  }
}
