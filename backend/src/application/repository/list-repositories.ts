import type { Repository } from '../../domain/repository/repository.js';
import type { Page, PageRequest, RepositoryStore } from './repository.store.js';

export class ListRepositoriesUseCase {
  constructor(private readonly store: RepositoryStore) {}

  execute(page: PageRequest): Promise<Page<Repository>> {
    return this.store.list(page);
  }
}
