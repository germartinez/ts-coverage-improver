import type { Job } from '../../domain/job/job.js';

export interface JobRunner {
  execute(job: Job, signal: AbortSignal): Promise<void>;
}
