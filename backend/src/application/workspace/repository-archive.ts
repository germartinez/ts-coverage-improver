import type { CommitSha } from '../../domain/repository/commit-sha.js';
import type { RepositoryName } from '../../domain/repository/repository-name.js';

export const REPOSITORY_ARCHIVE_SOURCE = Symbol('RepositoryArchiveSource');

export interface RepositoryArchiveSource {
  resolveCommit(name: RepositoryName, signal: AbortSignal): Promise<CommitSha>;

  download(
    name: RepositoryName,
    commitSha: CommitSha,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>>;
}
