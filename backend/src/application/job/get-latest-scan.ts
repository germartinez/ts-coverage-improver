import { ScanNotFoundError } from '../../domain/coverage/coverage.errors.js';
import type { Job, JobStatus } from '../../domain/job/job.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { JobStore } from './job.store.js';

export class GetLatestScanUseCase {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly jobs: JobStore,
  ) {}

  async execute(repositoryId: string, status?: JobStatus): Promise<Job> {
    const repository = await this.repositories.findById(repositoryId);
    if (!repository) throw new RepositoryNotFoundError(repositoryId);
    const job = await this.jobs.findLatest(repositoryId, 'scan', status);
    if (!job) throw new ScanNotFoundError(repositoryId);
    return job;
  }
}
