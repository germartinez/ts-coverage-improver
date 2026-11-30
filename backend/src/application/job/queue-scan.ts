import type { IdGenerator } from '../shared/id-generator.js';
import { JobAlreadyActiveError } from '../../domain/job/job.errors.js';
import { Job } from '../../domain/job/job.js';
import type { JobStore } from './job.store.js';

export async function queueScan(
  jobs: JobStore,
  ids: IdGenerator,
  repositoryId: string,
): Promise<void> {
  try {
    await jobs.add(Job.queue(ids.next(), repositoryId, 'scan', new Date()));
  } catch (error) {
    if (!(error instanceof JobAlreadyActiveError)) throw error;
  }
}
