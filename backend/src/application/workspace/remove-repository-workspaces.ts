import type { JobStore } from '../job/job.store.js';
import type { Workspaces } from './workspaces.js';

export class RemoveRepositoryWorkspacesUseCase {
  constructor(
    private readonly jobs: JobStore,
    private readonly workspaces: Workspaces,
  ) {}

  async execute(repositoryId: string): Promise<void> {
    const jobIds = await this.jobs.findIdsByRepository(repositoryId);
    await Promise.all(jobIds.map((jobId) => this.workspaces.remove(jobId)));
  }
}
