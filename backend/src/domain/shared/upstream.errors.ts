import { NotFoundError, UpstreamError } from './domain-error.js';

export class RepositoryNotOnGitHubError extends NotFoundError {
  readonly code = 'REPOSITORY_NOT_ON_GITHUB';

  constructor(fullName: string) {
    super(`Repository ${fullName} was not found on GitHub (it may be private, renamed or deleted)`);
  }
}

export class GitHubUnavailableError extends UpstreamError {
  readonly code = 'GITHUB_UNAVAILABLE';

  constructor(reason: string) {
    super(`GitHub request failed: ${reason}`);
  }
}
