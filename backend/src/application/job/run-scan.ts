import { NotSyncedError, TestsNotRunError } from '../../domain/coverage/coverage.errors.js';
import { type Job, toJobFailure } from '../../domain/job/job.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { CoverageMeasurement } from '../coverage/coverage-measurement.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { TestVariableStore } from '../repository/test-variable.store.js';
import { redactError } from '../shared/redact.js';
import type { JobRunner } from './job-runner.js';
import type { JobStore } from './job.store.js';

export class RunScanUseCase implements JobRunner {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly jobs: JobStore,
    private readonly measurement: CoverageMeasurement,
    private readonly variables: TestVariableStore,
  ) {}

  async execute(job: Job, signal: AbortSignal): Promise<void> {
    let secrets: readonly string[] = [];
    try {
      const repository = await this.repositories.findById(job.repositoryId);
      if (!repository) throw new RepositoryNotFoundError(job.repositoryId);
      const synced = await this.jobs.findLatest(job.repositoryId, 'sync', 'completed');
      if (!synced?.result) throw new NotSyncedError(job.repositoryId);
      const snapshot = {
        repositoryId: job.repositoryId,
        snapshotId: synced.id,
        commitSha: synced.result.commitSha,
      };

      const environment = await this.variables.environment(job.repositoryId);
      secrets = Object.values(environment.values);
      const stored = await this.measurement.stored(snapshot, environment);
      if (!stored?.passed) {
        const report = await this.measurement.measure(job.id, snapshot, environment, signal, {
          onStage: async (stage) => {
            job.enterStage(stage);
            await this.jobs.saveRunning(job);
          },
        });
        if (!report.testsRan) throw new TestsNotRunError(report.tests.failedSuites);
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
}
