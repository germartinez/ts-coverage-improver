import type { Improvement } from '../../domain/improvement/improvement.js';
import type { Job } from '../../domain/job/job.js';

export const IMPROVEMENT_STORE = Symbol('ImprovementStore');

export interface ImprovementStore {
  addWithJob(improvement: Improvement, job: Job): Promise<void>;

  save(improvement: Improvement): Promise<void>;

  saveWithRunningJob(improvement: Improvement, job: Job): Promise<boolean>;

  findById(id: string): Promise<Improvement | undefined>;

  findByRepository(
    repositoryId: string,
    path: string | undefined,
    limit: number,
  ): Promise<Improvement[]>;
}
