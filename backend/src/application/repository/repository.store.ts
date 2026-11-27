import type { Repository } from '../../domain/repository/repository.js';

export const REPOSITORY_STORE = Symbol('RepositoryStore');

export interface Page<T> {
  readonly items: readonly T[];
  readonly total: number;
}

export interface PageRequest {
  readonly limit: number;
  readonly offset: number;
}

export interface RepositoryStore {
  add(repository: Repository): Promise<void>;

  findById(id: string): Promise<Repository | undefined>;

  list(page: PageRequest): Promise<Page<Repository>>;

  remove(id: string): Promise<boolean>;
}
