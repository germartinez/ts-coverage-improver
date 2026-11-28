import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { RepositoryStore } from './repository.store.js';
import type { TestVariableStore, TestVariableSummary } from './test-variable.store.js';

export class ListTestVariablesUseCase {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly variables: TestVariableStore,
  ) {}

  async execute(repositoryId: string): Promise<TestVariableSummary[]> {
    if (!(await this.repositories.findById(repositoryId))) {
      throw new RepositoryNotFoundError(repositoryId);
    }
    return this.variables.list(repositoryId);
  }
}
