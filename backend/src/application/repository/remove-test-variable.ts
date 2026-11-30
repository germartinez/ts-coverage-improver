import type { IdGenerator } from '../shared/id-generator.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import { TestVariableNotFoundError } from '../../domain/repository/test-variable.errors.js';
import { TestVariableName } from '../../domain/repository/test-variable.js';
import type { JobStore } from '../job/job.store.js';
import { queueScan } from '../job/queue-scan.js';
import type { RepositoryStore } from './repository.store.js';
import type { TestVariableStore } from './test-variable.store.js';

export class RemoveTestVariableUseCase {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly variables: TestVariableStore,
    private readonly jobs: JobStore,
    private readonly ids: IdGenerator,
  ) {}

  async execute(repositoryId: string, name: string): Promise<void> {
    if (!(await this.repositories.findById(repositoryId))) {
      throw new RepositoryNotFoundError(repositoryId);
    }
    if (!(await this.variables.remove(repositoryId, TestVariableName.parse(name)))) {
      throw new TestVariableNotFoundError(name);
    }
    if (await this.jobs.findLatest(repositoryId, 'sync', 'completed')) {
      await queueScan(this.jobs, this.ids, repositoryId);
    }
  }
}
