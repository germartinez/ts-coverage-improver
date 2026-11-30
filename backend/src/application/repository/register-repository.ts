import type { IdGenerator } from '../shared/id-generator.js';
import type { RepositoryName } from '../../domain/repository/repository-name.js';
import { Repository } from '../../domain/repository/repository.js';
import type { RepositoryStore } from './repository.store.js';

export class RegisterRepositoryUseCase {
  constructor(
    private readonly store: RepositoryStore,
    private readonly ids: IdGenerator,
  ) {}

  async execute(name: RepositoryName): Promise<Repository> {
    const repository = Repository.register(this.ids.next(), name, new Date());
    await this.store.add(repository);
    return repository;
  }
}
