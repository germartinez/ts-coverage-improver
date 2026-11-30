import { BaselineMeasurement } from '../application/improvement/baseline-measurement.js';
import { CandidateBuilder } from '../application/improvement/candidate-builder.js';
import { CandidateValidator } from '../application/improvement/candidate-validator.js';
import { PullRequestPublishing } from '../application/improvement/pull-request-publishing.js';
import { InlineJobs } from '../application/job/inline-jobs.js';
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
import {
  IMPROVEMENT_STORE,
  type ImprovementStore,
} from '../application/improvement/improvement.store.js';
import { RunImprovementUseCase } from '../application/improvement/run-improvement.js';
import {
  PULL_REQUEST_PUBLISHER,
  type PullRequestPublisher,
} from '../application/improvement/pull-request.publisher.js';
import { TEST_GENERATOR, type TestGenerator } from '../application/improvement/test-generator.js';
import { ClaimNextJobUseCase } from '../application/job/claim-next-job.js';
import { FailUnfinishedJobUseCase } from '../application/job/fail-unfinished-job.js';
import { JOB_STORE, type JobStore } from '../application/job/job.store.js';
import { RecoverInterruptedJobsUseCase } from '../application/job/recover-interrupted-jobs.js';
import {
  REPOSITORY_ARCHIVE_SOURCE,
  type RepositoryArchiveSource,
} from '../application/workspace/repository-archive.js';
import { RunScanUseCase } from '../application/job/run-scan.js';
import { RunSyncUseCase } from '../application/job/run-sync.js';
import { WORKSPACES, type Workspaces } from '../application/workspace/workspaces.js';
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
import { AiGateway, anthropicUpstream } from '../infrastructure/ai/ai-gateway.js';
import { ClaudeCodeTestGenerator } from '../infrastructure/ai/claude-code-test-generator.js';
import { UnavailableTestGenerator } from '../infrastructure/ai/unavailable-test-generator.js';
import { DockerCoverageRunner } from '../infrastructure/sandbox/docker-coverage-runner.js';
import { JobWorker } from '../infrastructure/worker/job-worker.js';
import { GitHubModule } from './github.module.js';
import { APP_CONFIG } from './tokens.js';
import { ID_GENERATOR, type IdGenerator } from '../application/shared/id-generator.js';

const AI_GATEWAY = Symbol('AI_GATEWAY');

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
      inject: [REPOSITORY_STORE, JOB_STORE, REPOSITORY_ARCHIVE_SOURCE, WORKSPACES, ID_GENERATOR],
      useFactory: (
        repositories: RepositoryStore,
        jobs: JobStore,
        archives: RepositoryArchiveSource,
        workspaces: Workspaces,
        ids: IdGenerator,
      ) => new RunSyncUseCase(repositories, jobs, archives, workspaces, ids),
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
      provide: AI_GATEWAY,
      inject: [APP_CONFIG],
      useFactory: ({ ai }: AppConfig): AiGateway | null =>
        ai.apiKey
          ? new AiGateway(
              {
                host: ai.gateway.host,
                port: ai.gateway.port,
                model: ai.model,
                maxRequests: ai.maxRequests,
                maxTokens: ai.maxTokens,
                maxOutputTokens: ai.maxOutputTokens,
              },
              anthropicUpstream(ai.apiKey),
            )
          : null,
    },
    {
      provide: TEST_GENERATOR,
      inject: [APP_CONFIG, AI_GATEWAY],
      useFactory: (config: AppConfig, gateway: AiGateway | null): TestGenerator =>
        gateway
          ? new ClaudeCodeTestGenerator(
              config.workspacesDir,
              {
                sandboxImage: config.sandbox.image,
                sandboxTimeoutMinutes: config.sandbox.timeoutMinutes,
                aiImage: config.ai.image,
                model: config.ai.model,
                effort: config.ai.effort,
                timeoutMinutes: config.ai.timeoutMinutes,
                maxBudgetUsd: config.ai.maxBudgetUsd,
                maxTurns: config.ai.maxTurns,
                output: config.ai.output,
                gatewayHost: config.ai.gateway.containerHost,
                gatewayPort: config.ai.gateway.port,
              },
              gateway,
            )
          : new UnavailableTestGenerator(),
    },
    {
      provide: RunImprovementUseCase,
      inject: [
        APP_CONFIG,
        REPOSITORY_STORE,
        JOB_STORE,
        IMPROVEMENT_STORE,
        COVERAGE_REPORT_STORE,
        WORKSPACES,
        TEST_VARIABLE_STORE,
        COVERAGE_RUNNER,
        RunSyncUseCase,
        RunScanUseCase,
        TEST_GENERATOR,
        PULL_REQUEST_PUBLISHER,
        ID_GENERATOR,
      ],
      useFactory: (
        config: AppConfig,
        repositories: RepositoryStore,
        jobs: JobStore,
        improvements: ImprovementStore,
        reports: CoverageReportStore,
        workspaces: Workspaces,
        variables: TestVariableStore,
        runner: CoverageRunner,
        runSync: RunSyncUseCase,
        runScan: RunScanUseCase,
        generator: TestGenerator,
        publisher: PullRequestPublisher,
        ids: IdGenerator,
      ) => {
        const inline = new InlineJobs(jobs, ids);
        return new RunImprovementUseCase(
          repositories,
          jobs,
          improvements,
          workspaces,
          variables,
          {
            inline,
            sync: runSync,
            baseline: new BaselineMeasurement(inline, runScan, reports, runner),
            generator,
            candidates: new CandidateBuilder(workspaces, config.ai.output),
            validator: new CandidateValidator(runner),
            publishing: new PullRequestPublishing(publisher),
          },
          {
            acceptance: {
              coverageThreshold: Percentage.of(config.coverage.threshold),
              minGain: Percentage.of(config.coverage.minGain),
            },
            maxFiles: config.ai.output.maxFiles,
          },
        );
      },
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
        RunImprovementUseCase,
      ],
      useFactory: (
        config: AppConfig,
        claimNextJob: ClaimNextJobUseCase,
        recoverInterruptedJobs: RecoverInterruptedJobsUseCase,
        failUnfinishedJob: FailUnfinishedJobUseCase,
        runSync: RunSyncUseCase,
        runScan: RunScanUseCase,
        runImprovement: RunImprovementUseCase,
      ) =>
        new JobWorker(
          claimNextJob,
          recoverInterruptedJobs,
          failUnfinishedJob,
          { sync: runSync, scan: runScan, improve: runImprovement },
          config.worker.concurrency,
        ),
    },
  ],
})
export class WorkerModule implements OnApplicationBootstrap, BeforeApplicationShutdown {
  constructor(
    @Inject(JobWorker) private readonly worker: JobWorker,
    @Inject(AI_GATEWAY) private readonly gateway: AiGateway | null,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.gateway?.start();
    await this.worker.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.worker.stop();
    await this.gateway?.stop();
  }
}
