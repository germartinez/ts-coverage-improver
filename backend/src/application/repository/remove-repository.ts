import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { RemoveRepositoryWorkspacesUseCase } from '../workspace/remove-repository-workspaces.js';
import type { RepositoryStore } from './repository.store.js';

export class RemoveRepositoryUseCase {
  constructor(
    private readonly store: RepositoryStore,
    private readonly removeWorkspaces: RemoveRepositoryWorkspacesUseCase,
  ) {}

  async execute(id: string): Promise<void> {
    if (!(await this.store.findById(id))) throw new RepositoryNotFoundError(id);
    await this.removeWorkspaces.execute(id);
    if (!(await this.store.remove(id))) throw new RepositoryNotFoundError(id);
  }
}
