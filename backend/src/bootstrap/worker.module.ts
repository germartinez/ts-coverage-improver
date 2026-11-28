import {
  type BeforeApplicationShutdown,
  Inject,
  Module,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ClaimNextJobUseCase } from '../application/job/claim-next-job.js';
import { JOB_STORE, type JobStore } from '../application/job/job.store.js';
import { RecoverInterruptedJobsUseCase } from '../application/job/recover-interrupted-jobs.js';
import {
  REPOSITORY_ARCHIVE_SOURCE,
  type RepositoryArchiveSource,
} from '../application/job/repository-archive.js';
import { RunSyncUseCase } from '../application/job/run-sync.js';
import { WORKSPACES, type Workspaces } from '../application/job/workspaces.js';
import {
  REPOSITORY_STORE,
  type RepositoryStore,
} from '../application/repository/repository.store.js';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import { JobWorker } from '../infrastructure/worker/job-worker.js';
import { GitHubModule } from './github.module.js';
import { APP_CONFIG } from './tokens.js';

@Module({
  imports: [GitHubModule],
  providers: [
    {
      provide: ClaimNextJobUseCase,
      inject: [JOB_STORE],
      useFactory: (jobs: JobStore) => new ClaimNextJobUseCase(jobs),
    },
    {
      provide: RecoverInterruptedJobsUseCase,
      inject: [JOB_STORE],
      useFactory: (jobs: JobStore) => new RecoverInterruptedJobsUseCase(jobs),
    },
    {
      provide: RunSyncUseCase,
      inject: [REPOSITORY_STORE, JOB_STORE, REPOSITORY_ARCHIVE_SOURCE, WORKSPACES],
      useFactory: (
        repositories: RepositoryStore,
        jobs: JobStore,
        archives: RepositoryArchiveSource,
        workspaces: Workspaces,
      ) => new RunSyncUseCase(repositories, jobs, archives, workspaces),
    },
    {
      provide: JobWorker,
      inject: [APP_CONFIG, ClaimNextJobUseCase, RecoverInterruptedJobsUseCase, RunSyncUseCase],
      useFactory: (
        config: AppConfig,
        claimNextJob: ClaimNextJobUseCase,
        recoverInterruptedJobs: RecoverInterruptedJobsUseCase,
        runSync: RunSyncUseCase,
      ) => new JobWorker(claimNextJob, recoverInterruptedJobs, runSync, config.worker.concurrency),
    },
  ],
})
export class WorkerModule implements OnApplicationBootstrap, BeforeApplicationShutdown {
  constructor(@Inject(JobWorker) private readonly worker: JobWorker) {}

  onApplicationBootstrap(): Promise<void> {
    return this.worker.start();
  }

  beforeApplicationShutdown(): Promise<void> {
    return this.worker.stop();
  }
}
