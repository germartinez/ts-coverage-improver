import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { RepositoryStore } from './repository.store.js';

export class RemoveRepositoryUseCase {
  constructor(private readonly store: RepositoryStore) {}

  async execute(id: string): Promise<void> {
    if (!(await this.store.remove(id))) throw new RepositoryNotFoundError(id);
  }
}
