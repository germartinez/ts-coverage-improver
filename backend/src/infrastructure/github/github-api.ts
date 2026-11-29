import { Logger } from '@nestjs/common';
import type { RepositoryName } from '../../domain/repository/repository-name.js';
import {
  GitHubUnavailableError,
  RepositoryNotOnGitHubError,
} from '../../domain/shared/upstream.errors.js';

const API_URL = 'https://api.github.com';
const TIMEOUT_MS = 15_000;

export interface GitHubRequest {
  readonly accept?: string;
  readonly redirect?: 'follow' | 'manual';
  readonly signal?: AbortSignal;
}

export class GitHubApi {
  private readonly logger = new Logger(GitHubApi.name);

  constructor(private readonly token: string | undefined) {}

  get(name: RepositoryName, path: string, request: GitHubRequest = {}): Promise<Response> {
    return this.call(name, path, 'GET', undefined, request);
  }

  send(
    name: RepositoryName,
    method: 'POST' | 'PATCH',
    path: string,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<Response> {
    return this.call(name, path, method, JSON.stringify(body), { signal });
  }

  get hasToken(): boolean {
    return this.token !== undefined;
  }

  private async call(
    name: RepositoryName,
    path: string,
    method: string,
    body: string | undefined,
    request: GitHubRequest,
  ): Promise<Response> {
    const url = `${API_URL}/repos/${encodeURIComponent(name.owner)}/${encodeURIComponent(name.repo)}${path}`;
    const signals = [AbortSignal.timeout(TIMEOUT_MS), ...(request.signal ? [request.signal] : [])];
    try {
      return await fetch(url, {
        method,
        headers: {
          Accept: request.accept ?? 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'ts-coverage-improver',
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...(this.token && { Authorization: `Bearer ${this.token}` }),
        },
        body,
        redirect: request.redirect ?? 'follow',
        signal: AbortSignal.any(signals),
      });
    } catch (error) {
      if (request.signal?.aborted) throw error;
      this.logger.warn('GitHub request failed', {
        repository: name.fullName,
        method,
        error: String(error),
      });
      throw new GitHubUnavailableError('could not reach api.github.com');
    }
  }

  refused(response: Response, name: RepositoryName): never {
    if (response.status === 404) throw new RepositoryNotOnGitHubError(name.fullName);
    const rateLimited =
      response.status === 429 ||
      (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0');
    this.logger.warn('GitHub refused a request', {
      repository: name.fullName,
      status: response.status,
      rateLimited,
    });
    throw new GitHubUnavailableError(
      rateLimited
        ? 'rate limit reached; try again later or set GITHUB_TOKEN'
        : `GitHub answered ${response.status}`,
    );
  }
}
