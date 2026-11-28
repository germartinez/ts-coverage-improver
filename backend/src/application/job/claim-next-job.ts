import type { Job } from '../../domain/job/job.js';
import type { JobStore } from './job.store.js';

export class ClaimNextJobUseCase {
  constructor(private readonly jobs: JobStore) {}

  execute(): Promise<Job | undefined> {
    return this.jobs.claimNext(new Date());
  }
}
