import { type Job, type JobFailure, toJobFailure } from '../../domain/job/job.js';
import type { JobStore } from './job.store.js';

export async function failUnfinishedJob(
  jobs: JobStore,
  job: Job,
  error: unknown,
  now: Date,
): Promise<JobFailure | null> {
  const stored = await jobs.findById(job.id);
  if (stored?.status !== 'running' || stored.attempts !== job.attempts) return null;
  stored.fail(toJobFailure(error), now);
  return (await jobs.saveRunning(stored)) ? stored.failure : null;
}

export class FailUnfinishedJobUseCase {
  constructor(private readonly jobs: JobStore) {}

  execute(job: Job, error: unknown): Promise<JobFailure | null> {
    return failUnfinishedJob(this.jobs, job, error, new Date());
  }
}
