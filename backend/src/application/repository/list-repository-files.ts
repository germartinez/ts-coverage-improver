import { isCoverable } from '../../domain/coverage/coverable.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { RepositoryFilesSource } from './repository-files.source.js';
import type { RepositoryStore } from './repository.store.js';

export interface ListedFile {
  readonly path: string;
  readonly coverable: boolean;
}

export interface FileListing {
  readonly files: readonly ListedFile[];
  readonly truncated: boolean;
}

export class ListRepositoryFilesUseCase {
  constructor(
    private readonly store: RepositoryStore,
    private readonly source: RepositoryFilesSource,
  ) {}

  async execute(id: string): Promise<FileListing> {
    const repository = await this.store.findById(id);
    if (!repository) throw new RepositoryNotFoundError(id);
    const { files, truncated } = await this.source.listFiles(repository.name);
    return {
      files: files.map(({ path }) => ({ path, coverable: isCoverable(path) })),
      truncated,
    };
  }
}
