import type { Job } from '../../domain/job/job.js';

export const JOB_STORE = Symbol('JobStore');

export interface JobStore {
  add(job: Job): Promise<void>;

  findIdsByRepository(repositoryId: string): Promise<string[]>;

  findFinished(repositoryId: string, type: Job['type']): Promise<Job[]>;

  findLatest(
    repositoryId: string,
    type: Job['type'],
    status?: Job['status'],
  ): Promise<Job | undefined>;

  claimNext(now: Date): Promise<Job | undefined>;

  saveRunning(job: Job): Promise<boolean>;

  recoverInterrupted(now: Date): Promise<number>;
}
