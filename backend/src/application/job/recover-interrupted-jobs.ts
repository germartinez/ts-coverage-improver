import type { CoverageRunner } from '../coverage/coverage-runner.js';
import type { JobStore } from './job.store.js';

export class RecoverInterruptedJobsUseCase {
  constructor(
    private readonly jobs: JobStore,
    private readonly runner: CoverageRunner,
  ) {}

  async execute(): Promise<number> {
    await this.runner.removeLeftovers();
    return this.jobs.recoverInterrupted(new Date());
  }
}
