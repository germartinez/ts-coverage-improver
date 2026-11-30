import type { IdGenerator } from '../shared/id-generator.js';
import { Job } from '../../domain/job/job.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { JobStore } from './job.store.js';

export class RequestSyncUseCase {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly jobs: JobStore,
    private readonly ids: IdGenerator,
  ) {}

  async execute(repositoryId: string): Promise<Job> {
    const repository = await this.repositories.findById(repositoryId);
    if (!repository) throw new RepositoryNotFoundError(repositoryId);
    const job = Job.queue(this.ids.next(), repository.id, 'sync', new Date());
    await this.jobs.add(job);
    return job;
  }
}
