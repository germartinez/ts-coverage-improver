import type {
  RepositoryFiles,
  RepositoryFilesSource,
} from '../../application/repository/repository-files.source.js';
import type { CommitSha } from '../../domain/repository/commit-sha.js';
import type { RepositoryName } from '../../domain/repository/repository-name.js';
import type { GitHubApi } from './github-api.js';

interface TreeResponse {
  readonly truncated: boolean;
  readonly tree: readonly { path: string; type: string }[];
}

export class GitHubRepositoryFilesSource implements RepositoryFilesSource {
  constructor(private readonly github: GitHubApi) {}

  async listFiles(name: RepositoryName, commitSha?: CommitSha): Promise<RepositoryFiles> {
    const ref = commitSha?.value ?? 'HEAD';
    const response = await this.github.get(name, `/git/trees/${ref}?recursive=1`);
    if (response.status === 409) return { files: [], truncated: false };
    if (!response.ok) this.github.refused(response, name);

    const body = (await response.json()) as TreeResponse;
    const files = body.tree
      .filter((entry) => entry.type === 'blob')
      .map((entry) => ({ path: entry.path }));
    return { files, truncated: body.truncated };
  }
}
