import {
  type BeforeApplicationShutdown,
  Inject,
  Module,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import {
  COVERAGE_REPORT_STORE,
  type CoverageReportStore,
} from '../application/coverage/coverage-report.store.js';
import { COVERAGE_RUNNER, type CoverageRunner } from '../application/coverage/coverage-runner.js';
import { ClaimNextJobUseCase } from '../application/job/claim-next-job.js';
import { FailUnfinishedJobUseCase } from '../application/job/fail-unfinished-job.js';
import { JOB_STORE, type JobStore } from '../application/job/job.store.js';
import { RecoverInterruptedJobsUseCase } from '../application/job/recover-interrupted-jobs.js';
import {
  REPOSITORY_ARCHIVE_SOURCE,
  type RepositoryArchiveSource,
} from '../application/job/repository-archive.js';
import { RunScanUseCase } from '../application/job/run-scan.js';
import { RunSyncUseCase } from '../application/job/run-sync.js';
import { WORKSPACES, type Workspaces } from '../application/job/workspaces.js';
import {
  TEST_VARIABLE_STORE,
  type TestVariableStore,
} from '../application/repository/test-variable.store.js';
import {
  REPOSITORY_STORE,
  type RepositoryStore,
} from '../application/repository/repository.store.js';
import { CoveragePolicy } from '../domain/coverage/coverage-policy.js';
import { Percentage } from '../domain/coverage/coverage.js';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import { DockerCoverageRunner } from '../infrastructure/sandbox/docker-coverage-runner.js';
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
      inject: [JOB_STORE, COVERAGE_RUNNER],
      useFactory: (jobs: JobStore, runner: CoverageRunner) =>
        new RecoverInterruptedJobsUseCase(jobs, runner),
    },
    {
      provide: FailUnfinishedJobUseCase,
      inject: [JOB_STORE],
      useFactory: (jobs: JobStore) => new FailUnfinishedJobUseCase(jobs),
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
      provide: COVERAGE_RUNNER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): CoverageRunner =>
        new DockerCoverageRunner(config.workspacesDir, config.sandbox),
    },
    {
      provide: RunScanUseCase,
      inject: [
        APP_CONFIG,
        REPOSITORY_STORE,
        JOB_STORE,
        COVERAGE_REPORT_STORE,
        COVERAGE_RUNNER,
        TEST_VARIABLE_STORE,
      ],
      useFactory: (
        config: AppConfig,
        repositories: RepositoryStore,
        jobs: JobStore,
        reports: CoverageReportStore,
        runner: CoverageRunner,
        variables: TestVariableStore,
      ) =>
        new RunScanUseCase(
          repositories,
          jobs,
          reports,
          runner,
          new CoveragePolicy(Percentage.of(config.coverage.threshold)),
          variables,
        ),
    },
    {
      provide: JobWorker,
      inject: [
        APP_CONFIG,
        ClaimNextJobUseCase,
        RecoverInterruptedJobsUseCase,
        FailUnfinishedJobUseCase,
        RunSyncUseCase,
        RunScanUseCase,
      ],
      useFactory: (
        config: AppConfig,
        claimNextJob: ClaimNextJobUseCase,
        recoverInterruptedJobs: RecoverInterruptedJobsUseCase,
        failUnfinishedJob: FailUnfinishedJobUseCase,
        runSync: RunSyncUseCase,
        runScan: RunScanUseCase,
      ) =>
        new JobWorker(
          claimNextJob,
          recoverInterruptedJobs,
          failUnfinishedJob,
          { sync: runSync, scan: runScan },
          config.worker.concurrency,
        ),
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
