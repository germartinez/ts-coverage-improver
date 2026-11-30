import { Module } from '@nestjs/common';
import {
  COVERAGE_REPORT_STORE,
  type CoverageReportStore,
} from '../application/coverage/coverage-report.store.js';
import { GetLatestScanUseCase } from '../application/job/get-latest-scan.js';
import { GetLatestSyncUseCase } from '../application/job/get-latest-sync.js';
import { JOB_STORE, type JobStore } from '../application/job/job.store.js';
import { RemoveRepositoryWorkspacesUseCase } from '../application/workspace/remove-repository-workspaces.js';
import { RequestSyncUseCase } from '../application/job/request-sync.js';
import { WORKSPACES, type Workspaces } from '../application/workspace/workspaces.js';
import { GetRepositoryUseCase } from '../application/repository/get-repository.js';
import { ListRepositoriesUseCase } from '../application/repository/list-repositories.js';
import { ListRepositoryFilesUseCase } from '../application/repository/list-repository-files.js';
import { ListTestVariablesUseCase } from '../application/repository/list-test-variables.js';
import { RegisterRepositoryUseCase } from '../application/repository/register-repository.js';
import { RemoveRepositoryUseCase } from '../application/repository/remove-repository.js';
import { RemoveTestVariableUseCase } from '../application/repository/remove-test-variable.js';
import { SetTestVariableUseCase } from '../application/repository/set-test-variable.js';
import {
  TEST_VARIABLE_STORE,
  type TestVariableStore,
} from '../application/repository/test-variable.store.js';
import {
  REPOSITORY_FILES_SOURCE,
  type RepositoryFilesSource,
} from '../application/repository/repository-files.source.js';
import {
  REPOSITORY_STORE,
  type RepositoryStore,
} from '../application/repository/repository.store.js';
import { CoveragePolicy } from '../domain/coverage/coverage-policy.js';
import { Percentage } from '../domain/coverage/coverage.js';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import { RepositoriesController } from '../presentation/http/repositories/repositories.controller.js';
import { TestVariablesController } from '../presentation/http/repositories/test-variables.controller.js';
import { GitHubModule } from './github.module.js';
import { APP_CONFIG } from './tokens.js';
import { ID_GENERATOR, type IdGenerator } from '../application/shared/id-generator.js';

@Module({
  imports: [GitHubModule],
  controllers: [RepositoriesController, TestVariablesController],
  providers: [
    {
      provide: RegisterRepositoryUseCase,
      inject: [REPOSITORY_STORE, ID_GENERATOR],
      useFactory: (store: RepositoryStore, ids: IdGenerator) =>
        new RegisterRepositoryUseCase(store, ids),
    },
    {
      provide: ListRepositoriesUseCase,
      inject: [REPOSITORY_STORE],
      useFactory: (store: RepositoryStore) => new ListRepositoriesUseCase(store),
    },
    {
      provide: GetRepositoryUseCase,
      inject: [REPOSITORY_STORE],
      useFactory: (store: RepositoryStore) => new GetRepositoryUseCase(store),
    },
    {
      provide: ListRepositoryFilesUseCase,
      inject: [
        REPOSITORY_STORE,
        JOB_STORE,
        REPOSITORY_FILES_SOURCE,
        COVERAGE_REPORT_STORE,
        APP_CONFIG,
      ],
      useFactory: (
        store: RepositoryStore,
        jobs: JobStore,
        source: RepositoryFilesSource,
        reports: CoverageReportStore,
        config: AppConfig,
      ) =>
        new ListRepositoryFilesUseCase(
          store,
          jobs,
          source,
          reports,
          new CoveragePolicy(Percentage.of(config.coverage.threshold)),
        ),
    },
    {
      provide: RemoveRepositoryWorkspacesUseCase,
      inject: [JOB_STORE, WORKSPACES],
      useFactory: (jobs: JobStore, workspaces: Workspaces) =>
        new RemoveRepositoryWorkspacesUseCase(jobs, workspaces),
    },
    {
      provide: RemoveRepositoryUseCase,
      inject: [REPOSITORY_STORE, RemoveRepositoryWorkspacesUseCase],
      useFactory: (store: RepositoryStore, removeWorkspaces: RemoveRepositoryWorkspacesUseCase) =>
        new RemoveRepositoryUseCase(store, removeWorkspaces),
    },
    {
      provide: RequestSyncUseCase,
      inject: [REPOSITORY_STORE, JOB_STORE, ID_GENERATOR],
      useFactory: (store: RepositoryStore, jobs: JobStore, ids: IdGenerator) =>
        new RequestSyncUseCase(store, jobs, ids),
    },
    {
      provide: ListTestVariablesUseCase,
      inject: [REPOSITORY_STORE, TEST_VARIABLE_STORE],
      useFactory: (store: RepositoryStore, variables: TestVariableStore) =>
        new ListTestVariablesUseCase(store, variables),
    },
    {
      provide: SetTestVariableUseCase,
      inject: [REPOSITORY_STORE, TEST_VARIABLE_STORE, JOB_STORE, APP_CONFIG, ID_GENERATOR],
      useFactory: (
        store: RepositoryStore,
        variables: TestVariableStore,
        jobs: JobStore,
        config: AppConfig,
        ids: IdGenerator,
      ) =>
        new SetTestVariableUseCase(
          store,
          variables,
          jobs,
          [config.github.token, config.ai.apiKey].filter((value) => value !== undefined),
          ids,
        ),
    },
    {
      provide: RemoveTestVariableUseCase,
      inject: [REPOSITORY_STORE, TEST_VARIABLE_STORE, JOB_STORE, ID_GENERATOR],
      useFactory: (
        store: RepositoryStore,
        variables: TestVariableStore,
        jobs: JobStore,
        ids: IdGenerator,
      ) => new RemoveTestVariableUseCase(store, variables, jobs, ids),
    },
    {
      provide: GetLatestScanUseCase,
      inject: [REPOSITORY_STORE, JOB_STORE],
      useFactory: (store: RepositoryStore, jobs: JobStore) => new GetLatestScanUseCase(store, jobs),
    },
    {
      provide: GetLatestSyncUseCase,
      inject: [REPOSITORY_STORE, JOB_STORE],
      useFactory: (store: RepositoryStore, jobs: JobStore) => new GetLatestSyncUseCase(store, jobs),
    },
  ],
})
export class RepositoriesModule {}
