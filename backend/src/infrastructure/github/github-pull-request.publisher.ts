import { Logger } from '@nestjs/common';
import { z } from 'zod';
import type {
  PublishedPullRequest,
  PullRequestDraft,
  PullRequestPublisher,
} from '../../application/improvement/pull-request.publisher.js';
import {
  PublishFailedError,
  PublishForbiddenError,
  PublishUnavailableError,
} from '../../domain/improvement/improvement.errors.js';
import type { RepositoryName } from '../../domain/repository/repository-name.js';
import type { GitHubApi } from './github-api.js';

const SHA = z.string().regex(/^[0-9a-f]{40}$/);
const repositorySchema = z.object({
  default_branch: z.string().min(1),
  permissions: z.object({ push: z.boolean() }).optional(),
});
const objectSchema = z.object({ sha: SHA });
const commitSchema = z.object({
  tree: objectSchema,
  message: z.string(),
  parents: z.array(objectSchema),
});
const refSchema = z.object({ object: objectSchema });
const pullSchema = z.object({
  number: z.number().int().positive(),
  html_url: z.string().url(),
  title: z.string(),
});

const MISSING_TOKEN = 'set GITHUB_TOKEN to a token with write access to the repository';
const MISSING_SCOPES =
  'GITHUB_TOKEN needs the public_repo or repo scope (classic token), or Contents and Pull requests write access (fine-grained token)';

export class GitHubPullRequestPublisher implements PullRequestPublisher {
  private readonly logger = new Logger(GitHubPullRequestPublisher.name);

  constructor(private readonly github: GitHubApi) {}

  async publish(draft: PullRequestDraft, signal: AbortSignal): Promise<PublishedPullRequest> {
    if (!this.github.hasToken) throw new PublishUnavailableError(MISSING_TOKEN);
    const name = draft.repository;
    const repository = await this.read(name, '', repositorySchema, signal);
    if (repository.permissions && !repository.permissions.push) {
      throw new PublishForbiddenError(name.fullName, MISSING_SCOPES);
    }
    const head = await this.branchHead(name, draft.branch, signal);
    if (head) await this.requireOwnCommit(draft, head, signal);
    else await this.createBranch(draft, signal);
    const existing = await this.findPull(name, draft.branch, signal);
    if (existing) return { ...existing, branch: draft.branch };
    const created = await this.write(
      name,
      '/pulls',
      {
        title: draft.title,
        body: draft.body,
        head: draft.branch,
        base: repository.default_branch,
      },
      pullSchema,
      signal,
    );
    this.logger.log('Opened a pull request', { repository: name.fullName, number: created.number });
    return {
      number: created.number,
      url: created.html_url,
      branch: draft.branch,
      title: created.title,
    };
  }

  private async createBranch(draft: PullRequestDraft, signal: AbortSignal): Promise<void> {
    const name = draft.repository;
    const base = await this.read(
      name,
      `/git/commits/${draft.baseCommitSha.value}`,
      commitSchema,
      signal,
    );
    const entries = [];
    for (const file of draft.files) {
      const blob = await this.write(
        name,
        '/git/blobs',
        { content: Buffer.from(file.content, 'utf8').toString('base64'), encoding: 'base64' },
        objectSchema,
        signal,
      );
      entries.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const tree = await this.write(
      name,
      '/git/trees',
      { base_tree: base.tree.sha, tree: entries },
      objectSchema,
      signal,
    );
    const commit = await this.write(
      name,
      '/git/commits',
      { message: draft.commitMessage, tree: tree.sha, parents: [draft.baseCommitSha.value] },
      objectSchema,
      signal,
    );
    const response = await this.github.send(
      name,
      'POST',
      '/git/refs',
      { ref: `refs/heads/${draft.branch}`, sha: commit.sha },
      signal,
    );
    if (response.status === 422) {
      const head = await this.branchHead(name, draft.branch, signal);
      if (head) return this.requireOwnCommit(draft, head, signal);
    }
    if (!response.ok) this.refused(response, name);
  }

  private async branchHead(
    name: RepositoryName,
    branch: string,
    signal: AbortSignal,
  ): Promise<string | null> {
    const response = await this.github.get(name, `/git/ref/heads/${branch}`, { signal });
    if (response.status === 404) return null;
    if (!response.ok) this.refused(response, name);
    return (await this.parse(response, refSchema)).object.sha;
  }

  private async requireOwnCommit(
    draft: PullRequestDraft,
    head: string,
    signal: AbortSignal,
  ): Promise<void> {
    const commit = await this.read(draft.repository, `/git/commits/${head}`, commitSchema, signal);
    const parents = commit.parents.map((parent) => parent.sha);
    if (
      commit.message !== draft.commitMessage ||
      parents.length !== 1 ||
      parents[0] !== draft.baseCommitSha.value
    ) {
      throw new PublishFailedError(
        `the branch ${draft.branch} already exists and does not hold only the generated commit`,
      );
    }
  }

  private async findPull(
    name: RepositoryName,
    branch: string,
    signal: AbortSignal,
  ): Promise<Omit<PublishedPullRequest, 'branch'> | null> {
    const head = encodeURIComponent(`${name.owner}:${branch}`);
    const pulls = await this.read(
      name,
      `/pulls?state=open&head=${head}`,
      z.array(pullSchema),
      signal,
    );
    const pull = pulls[0];
    return pull ? { number: pull.number, url: pull.html_url, title: pull.title } : null;
  }

  private async read<T>(
    name: RepositoryName,
    path: string,
    schema: z.ZodType<T>,
    signal: AbortSignal,
  ): Promise<T> {
    const response = await this.github.get(name, path, { signal });
    if (!response.ok) this.refused(response, name);
    return this.parse(response, schema);
  }

  private async write<T>(
    name: RepositoryName,
    path: string,
    body: unknown,
    schema: z.ZodType<T>,
    signal: AbortSignal,
  ): Promise<T> {
    const response = await this.github.send(name, 'POST', path, body, signal);
    if (!response.ok) this.refused(response, name);
    return this.parse(response, schema);
  }

  private async parse<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new PublishFailedError('GitHub sent an unexpected answer');
    return parsed.data;
  }

  private refused(response: Response, name: RepositoryName): never {
    this.logger.warn('GitHub refused a publishing request', {
      repository: name.fullName,
      status: response.status,
    });
    const rateLimited =
      response.status === 429 ||
      (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0');
    if (rateLimited)
      throw new PublishFailedError('the GitHub rate limit was reached; try again later');
    if ([401, 403, 404].includes(response.status))
      throw new PublishForbiddenError(name.fullName, MISSING_SCOPES);
    throw new PublishFailedError(`GitHub answered ${response.status}`);
  }
}
