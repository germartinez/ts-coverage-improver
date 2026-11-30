import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import {
  COVERAGE_REPORT_STORE,
  type CoverageReportStore,
} from '../application/coverage/coverage-report.store.js';
import {
  IMPROVEMENT_STORE,
  type ImprovementStore,
} from '../application/improvement/improvement.store.js';
import { JOB_STORE, type JobStore } from '../application/job/job.store.js';
import {
  TEST_VARIABLE_STORE,
  type TestVariableStore,
} from '../application/repository/test-variable.store.js';
import { WORKSPACES, type Workspaces } from '../application/workspace/workspaces.js';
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
import { SqliteCoverageReportStore } from '../infrastructure/persistence/sqlite/sqlite-coverage-report.store.js';
import { SqliteImprovementStore } from '../infrastructure/persistence/sqlite/sqlite-improvement.store.js';
import { SqliteJobStore } from '../infrastructure/persistence/sqlite/sqlite-job.store.js';
import { SqliteRepositoryStore } from '../infrastructure/persistence/sqlite/sqlite-repository.store.js';
import { SqliteTestVariableStore } from '../infrastructure/persistence/sqlite/sqlite-test-variable.store.js';
import { loadSecretKey, SecretCipher } from '../infrastructure/secrets/secret-cipher.js';
import { FileSystemWorkspaces } from '../infrastructure/workspace/file-system-workspaces.js';
import { APP_CONFIG, SQLITE } from './tokens.js';
import { ID_GENERATOR, type IdGenerator } from '../application/shared/id-generator.js';
import { RandomIdGenerator } from '../infrastructure/ids/random-id-generator.js';

@Global()
@Module({
  providers: [
    { provide: ID_GENERATOR, useFactory: (): IdGenerator => new RandomIdGenerator() },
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
      provide: IMPROVEMENT_STORE,
      inject: [SQLITE],
      useFactory: (sqlite: SqliteHandle): ImprovementStore => new SqliteImprovementStore(sqlite),
    },
    {
      provide: COVERAGE_REPORT_STORE,
      inject: [SQLITE],
      useFactory: (sqlite: SqliteHandle): CoverageReportStore =>
        new SqliteCoverageReportStore(sqlite),
    },
    {
      provide: TEST_VARIABLE_STORE,
      inject: [SQLITE, APP_CONFIG],
      useFactory: (sqlite: SqliteHandle, config: AppConfig): TestVariableStore =>
        new SqliteTestVariableStore(
          sqlite,
          new SecretCipher(loadSecretKey(config.secrets.key, config.secrets.keyFile)),
        ),
    },
    {
      provide: WORKSPACES,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): Workspaces => new FileSystemWorkspaces(config.workspacesDir),
    },
  ],
  exports: [
    ID_GENERATOR,
    SQLITE,
    REPOSITORY_STORE,
    JOB_STORE,
    IMPROVEMENT_STORE,
    COVERAGE_REPORT_STORE,
    TEST_VARIABLE_STORE,
    WORKSPACES,
  ],
})
export class PersistenceModule implements OnApplicationShutdown {
  constructor(@Inject(SQLITE) private readonly sqlite: SqliteHandle) {}

  onApplicationShutdown(): void {
    this.sqlite.close();
  }
}
