import { Module } from '@nestjs/common';
import { GetLatestSyncUseCase } from '../application/job/get-latest-sync.js';
import { JOB_STORE, type JobStore } from '../application/job/job.store.js';
import { RemoveRepositoryWorkspacesUseCase } from '../application/job/remove-repository-workspaces.js';
import { RequestSyncUseCase } from '../application/job/request-sync.js';
import { WORKSPACES, type Workspaces } from '../application/job/workspaces.js';
import { GetRepositoryUseCase } from '../application/repository/get-repository.js';
import { ListRepositoriesUseCase } from '../application/repository/list-repositories.js';
import { ListRepositoryFilesUseCase } from '../application/repository/list-repository-files.js';
import { RegisterRepositoryUseCase } from '../application/repository/register-repository.js';
import { RemoveRepositoryUseCase } from '../application/repository/remove-repository.js';
import {
  REPOSITORY_FILES_SOURCE,
  type RepositoryFilesSource,
} from '../application/repository/repository-files.source.js';
import {
  REPOSITORY_STORE,
  type RepositoryStore,
} from '../application/repository/repository.store.js';
import { RepositoriesController } from '../presentation/http/repositories/repositories.controller.js';
import { GitHubModule } from './github.module.js';

@Module({
  imports: [GitHubModule],
  controllers: [RepositoriesController],
  providers: [
    {
      provide: RegisterRepositoryUseCase,
      inject: [REPOSITORY_STORE],
      useFactory: (store: RepositoryStore) => new RegisterRepositoryUseCase(store),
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
      inject: [REPOSITORY_STORE, REPOSITORY_FILES_SOURCE],
      useFactory: (store: RepositoryStore, source: RepositoryFilesSource) =>
        new ListRepositoryFilesUseCase(store, source),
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
      inject: [REPOSITORY_STORE, JOB_STORE],
      useFactory: (store: RepositoryStore, jobs: JobStore) => new RequestSyncUseCase(store, jobs),
    },
    {
      provide: GetLatestSyncUseCase,
      inject: [REPOSITORY_STORE, JOB_STORE],
      useFactory: (store: RepositoryStore, jobs: JobStore) => new GetLatestSyncUseCase(store, jobs),
    },
  ],
})
export class RepositoriesModule {}
