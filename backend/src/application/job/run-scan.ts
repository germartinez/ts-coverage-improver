import {
  CoverageNotProducedError,
  NotSyncedError,
  TestsNotRunError,
} from '../../domain/coverage/coverage.errors.js';
import { CoverageReport } from '../../domain/coverage/coverage.js';
import type { CoveragePolicy } from '../../domain/coverage/coverage-policy.js';
import { type Job, toJobFailure } from '../../domain/job/job.js';
import type { CommitSha } from '../../domain/repository/commit-sha.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { CoverageReportStore } from '../coverage/coverage-report.store.js';
import type { CoverageRunner, TestRun } from '../coverage/coverage-runner.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { TestEnvironment, TestVariableStore } from '../repository/test-variable.store.js';
import { baselineFingerprint } from '../coverage/baseline-fingerprint.js';
import type { JobRunner } from './job-runner.js';
import type { JobStore } from './job.store.js';
import { redactError } from '../shared/redact.js';

export interface ScanOptions {
  readonly reuseFailing?: boolean;
  readonly keepInstall?: boolean;
}

export class RunScanUseCase implements JobRunner {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly jobs: JobStore,
    private readonly reports: CoverageReportStore,
    private readonly runner: CoverageRunner,
    private readonly policy: CoveragePolicy,
    private readonly variables: TestVariableStore,
  ) {}

  async execute(
    job: Job,
    signal: AbortSignal,
    given?: TestEnvironment,
    options: ScanOptions = {},
  ): Promise<void> {
    let secrets: readonly string[] = [];
    try {
      const repository = await this.repositories.findById(job.repositoryId);
      if (!repository) throw new RepositoryNotFoundError(job.repositoryId);
      const synced = await this.jobs.findLatest(job.repositoryId, 'sync', 'completed');
      if (!synced?.result) throw new NotSyncedError(job.repositoryId);
      const { commitSha } = synced.result;

      const environment = given ?? (await this.variables.environment(job.repositoryId));
      secrets = Object.values(environment.values);
      const fingerprint = baselineFingerprint(this.runner, environment);
      const existing = await this.reports.findByCommit(job.repositoryId, commitSha);
      const reusable =
        existing?.environmentFingerprint === fingerprint &&
        (existing.passed || options.reuseFailing === true);
      if (!reusable) {
        await this.scan(job, synced.id, commitSha, environment, fingerprint, signal, options);
      }

      job.complete(null, new Date());
      await this.jobs.saveRunning(job);
    } catch (error) {
      redactError(error, secrets);
      if (!signal.aborted && job.status === 'running') {
        job.fail(toJobFailure(error), new Date());
        await this.jobs.saveRunning(job);
      }
      throw error;
    }
  }

  private async scan(
    job: Job,
    syncedWorkspaceId: string,
    commitSha: CommitSha,
    environment: TestEnvironment,
    fingerprint: string,
    signal: AbortSignal,
    options: ScanOptions,
  ): Promise<void> {
    const sandbox = await this.runner.open(
      job.id,
      syncedWorkspaceId,
      signal,
      [],
      options.keepInstall ? { key: syncedWorkspaceId } : undefined,
    );
    try {
      job.enterStage('installing');
      await this.jobs.saveRunning(job);
      await sandbox.install(signal);

      job.enterStage('testing');
      await this.jobs.saveRunning(job);
      const run = await sandbox.test(environment.values, signal);
      await this.store(job, commitSha, fingerprint, run);
    } finally {
      await sandbox.close();
    }
  }

  private async store(
    job: Job,
    commitSha: CommitSha,
    fingerprint: string,
    run: TestRun,
  ): Promise<void> {
    const files = this.policy.coverableFiles(run.files);
    const save = () =>
      this.reports.save(
        CoverageReport.create(job.repositoryId, commitSha, files, new Date(), fingerprint, {
          total: run.testCount,
          failed: run.failedTests,
          failedSuites: run.failedSuites,
        }),
      );
    if (run.testCount === 0) {
      await save();
      throw new TestsNotRunError(run.failedSuites);
    }
    if (run.files.length === 0) {
      throw new CoverageNotProducedError('the tests measured no files');
    }
    if (files.length === 0) {
      throw new CoverageNotProducedError('the tests measured no TypeScript source files');
    }
    await save();
  }
}
