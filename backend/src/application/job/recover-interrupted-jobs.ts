import type { JobStore } from './job.store.js';

export class RecoverInterruptedJobsUseCase {
  constructor(private readonly jobs: JobStore) {}

  execute(): Promise<number> {
    return this.jobs.recoverInterrupted(new Date());
  }
}
