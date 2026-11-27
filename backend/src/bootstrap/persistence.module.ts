import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { JOB_STORE, type JobStore } from '../application/job/job.store.js';
import { WORKSPACES, type Workspaces } from '../application/job/workspaces.js';
import {
  REPOSITORY_STORE,
  type RepositoryStore,
} from '../application/repository/repository.store.js';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import {
  openSqlite,
  runMigrations,
  type SqliteHandle,
} from '../infrastructure/persistence/sqlite/database.js';
import { SqliteJobStore } from '../infrastructure/persistence/sqlite/sqlite-job.store.js';
import { SqliteRepositoryStore } from '../infrastructure/persistence/sqlite/sqlite-repository.store.js';
import { FileSystemWorkspaces } from '../infrastructure/workspace/file-system-workspaces.js';
import { APP_CONFIG, SQLITE } from './tokens.js';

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
    {
      provide: REPOSITORY_STORE,
      inject: [SQLITE],
      useFactory: (sqlite: SqliteHandle): RepositoryStore => new SqliteRepositoryStore(sqlite),
    },
    {
      provide: JOB_STORE,
      inject: [SQLITE],
      useFactory: (sqlite: SqliteHandle): JobStore => new SqliteJobStore(sqlite),
    },
    {
      provide: WORKSPACES,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Workspaces => new FileSystemWorkspaces(config.workspacesDir),
    },
  ],
  exports: [SQLITE, REPOSITORY_STORE, JOB_STORE, WORKSPACES],
})
export class PersistenceModule implements OnApplicationShutdown {
  constructor(@Inject(SQLITE) private readonly sqlite: SqliteHandle) {}

  onApplicationShutdown(): void {
    this.sqlite.close();
  }
}
