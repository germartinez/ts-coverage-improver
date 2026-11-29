import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { JobStore } from '../job/job.store.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { ImprovementStore } from './improvement.store.js';
import type { ImprovementWithJob } from './request-improvement.js';

const LIMIT = 20;

export class ListImprovementsUseCase {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly improvements: ImprovementStore,
    private readonly jobs: JobStore,
  ) {}

  async execute(repositoryId: string, path?: string): Promise<ImprovementWithJob[]> {
    if (!(await this.repositories.findById(repositoryId))) {
      throw new RepositoryNotFoundError(repositoryId);
    }
    const found = await this.improvements.findByRepository(repositoryId, path, LIMIT);
    const withJobs = await Promise.all(
      found.map(async (improvement) => ({
        improvement,
        job: await this.jobs.findById(improvement.id),
      })),
    );
    return withJobs.filter((entry): entry is ImprovementWithJob => entry.job !== undefined);
  }
}
