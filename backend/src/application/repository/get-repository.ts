import type { Repository } from '../../domain/repository/repository.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { RepositoryStore } from './repository.store.js';

export class GetRepositoryUseCase {
  constructor(private readonly store: RepositoryStore) {}

  async execute(id: string): Promise<Repository> {
    const repository = await this.store.findById(id);
    if (!repository) throw new RepositoryNotFoundError(id);
    return repository;
  }
}
