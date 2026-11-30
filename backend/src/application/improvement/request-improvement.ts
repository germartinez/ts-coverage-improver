import type { IdGenerator } from '../shared/id-generator.js';
import { Improvement } from '../../domain/improvement/improvement.js';
import { ImprovementTarget } from '../../domain/improvement/improvement-target.js';
import { Job } from '../../domain/job/job.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { ImprovementStore } from './improvement.store.js';

export interface ImprovementWithJob {
  readonly improvement: Improvement;
  readonly job: Job;
}

export class RequestImprovementUseCase {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly improvements: ImprovementStore,
    private readonly ids: IdGenerator,
  ) {}

  async execute(repositoryId: string, path: string): Promise<ImprovementWithJob> {
    const target = ImprovementTarget.parse(path);
    if (!(await this.repositories.findById(repositoryId))) {
      throw new RepositoryNotFoundError(repositoryId);
    }
    const now = new Date();
    const job = Job.queue(this.ids.next(), repositoryId, 'improve', now, target.path);
    const improvement = Improvement.request(job.id, repositoryId, target, now);
    await this.improvements.addWithJob(improvement, job);
    return { improvement, job };
  }
}
