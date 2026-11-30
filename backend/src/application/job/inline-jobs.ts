import { JobAlreadyActiveError } from '../../domain/job/job.errors.js';
import { Job, type JobType } from '../../domain/job/job.js';
import type { IdGenerator } from '../shared/id-generator.js';
import { failUnfinishedJob } from './fail-unfinished-job.js';
import type { JobRunner } from './job-runner.js';
import type { JobStore } from './job.store.js';

export class InlineJobs {
  constructor(
    private readonly jobs: JobStore,
    private readonly ids: IdGenerator,
  ) {}

  async run(
    repositoryId: string,
    type: JobType,
    runner: JobRunner,
    signal: AbortSignal,
  ): Promise<Job> {
    const job = await this.start(repositoryId, type);
    let thrown: unknown;
    try {
      await runner.execute(job, signal);
      return job;
    } catch (error) {
      thrown = error;
      throw error;
    } finally {
      if (!signal.aborted) await failUnfinishedJob(this.jobs, job, thrown, new Date());
    }
  }

  private async start(repositoryId: string, type: JobType): Promise<Job> {
    const queued = await this.jobs.claimQueued(repositoryId, type, new Date());
    if (queued) return queued;
    const job = Job.queue(this.ids.next(), repositoryId, type, new Date());
    job.start(new Date());
    try {
      await this.jobs.add(job);
      return job;
    } catch (error) {
      if (!(error instanceof JobAlreadyActiveError)) throw error;
      const claimed = await this.jobs.claimQueued(repositoryId, type, new Date());
      if (!claimed) throw error;
      return claimed;
    }
  }
}
