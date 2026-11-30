import type { RepositoryArchiveSource } from '../../application/workspace/repository-archive.js';
import { CommitSha } from '../../domain/repository/commit-sha.js';
import type { RepositoryName } from '../../domain/repository/repository-name.js';
import { RepositoryEmptyError } from '../../domain/repository/repository.errors.js';
import { GitHubUnavailableError } from '../../domain/shared/upstream.errors.js';
import type { GitHubApi } from './github-api.js';

const ARCHIVE_HOST = 'codeload.github.com';
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;

export class GitHubRepositoryArchiveSource implements RepositoryArchiveSource {
  constructor(private readonly github: GitHubApi) {}

  async resolveCommit(name: RepositoryName, signal: AbortSignal): Promise<CommitSha> {
    const response = await this.github.get(name, '/commits/HEAD', {
      accept: 'application/vnd.github.sha',
      signal,
    });
    if (response.status === 409) throw new RepositoryEmptyError(name.fullName);
    if (!response.ok) this.github.refused(response, name);

    const sha = (await response.text()).trim();
    if (!CommitSha.isValid(sha)) throw new GitHubUnavailableError('unexpected commit response');
    return CommitSha.parse(sha);
  }

  async download(
    name: RepositoryName,
    commitSha: CommitSha,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>> {
    const redirect = await this.github.get(name, `/tarball/${commitSha.value}`, {
      redirect: 'manual',
      signal,
    });
    await redirect.body?.cancel();
    if (redirect.status !== 302) this.github.refused(redirect, name);

    const location = URL.parse(redirect.headers.get('location') ?? '');
    if (location?.protocol !== 'https:' || location.hostname !== ARCHIVE_HOST) {
      throw new GitHubUnavailableError('unexpected archive location');
    }

    let archive: Response;
    try {
      archive = await fetch(location, {
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]),
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw new GitHubUnavailableError(`could not download the archive from ${ARCHIVE_HOST}`);
    }
    if (!archive.ok || !archive.body) {
      throw new GitHubUnavailableError(`${ARCHIVE_HOST} answered ${archive.status}`);
    }
    return archive.body;
  }
}
