import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import { TestVariableNotFoundError } from '../../domain/repository/test-variable.errors.js';
import { TestVariableName } from '../../domain/repository/test-variable.js';
import type { RepositoryStore } from './repository.store.js';
import type { TestVariableStore } from './test-variable.store.js';

export class RemoveTestVariableUseCase {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly variables: TestVariableStore,
  ) {}

  async execute(repositoryId: string, name: string): Promise<void> {
    if (!(await this.repositories.findById(repositoryId))) {
      throw new RepositoryNotFoundError(repositoryId);
    }
    if (!(await this.variables.remove(repositoryId, TestVariableName.parse(name)))) {
      throw new TestVariableNotFoundError(name);
    }
  }
}
