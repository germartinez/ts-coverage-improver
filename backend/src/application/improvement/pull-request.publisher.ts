import type { CommitSha } from '../../domain/repository/commit-sha.js';
import type { RepositoryName } from '../../domain/repository/repository-name.js';

export const PULL_REQUEST_PUBLISHER = Symbol('PullRequestPublisher');

export interface PublishedFile {
  readonly path: string;
  readonly content: string;
}

export interface PullRequestDraft {
  readonly repository: RepositoryName;
  readonly baseCommitSha: CommitSha;
  readonly branch: string;
  readonly title: string;
  readonly body: string;
  readonly commitMessage: string;
  readonly files: readonly PublishedFile[];
}

export interface PublishedPullRequest {
  readonly number: number;
  readonly url: string;
  readonly branch: string;
  readonly title: string;
}

export interface PullRequestPublisher {
  publish(draft: PullRequestDraft, signal: AbortSignal): Promise<PublishedPullRequest>;
}
