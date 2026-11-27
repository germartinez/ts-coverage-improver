import type { RepositoryName } from '../../domain/repository/repository-name.js';

export const REPOSITORY_FILES_SOURCE = Symbol('RepositoryFilesSource');

export interface RepositoryFile {
  readonly path: string;
}

export interface RepositoryFiles {
  readonly files: readonly RepositoryFile[];
  readonly truncated: boolean;
}

export interface RepositoryFilesSource {
  listFiles(name: RepositoryName): Promise<RepositoryFiles>;
}
