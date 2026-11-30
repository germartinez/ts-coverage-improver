import { BaselineFailedError } from '../../domain/improvement/improvement.errors.js';
import type { Improvement } from '../../domain/improvement/improvement.js';
import { PullRequest } from '../../domain/improvement/pull-request.js';
import type { RepositoryName } from '../../domain/repository/repository-name.js';
import type { PullRequestPublisher } from './pull-request.publisher.js';
import { pullRequestText } from './pull-request-text.js';

export class PullRequestPublishing {
  constructor(private readonly publisher: PullRequestPublisher) {}

  async publish(
    improvement: Improvement,
    repository: RepositoryName,
    signal: AbortSignal,
  ): Promise<void> {
    if (improvement.pullRequest) return;
    const { baseline, candidate, validation } = improvement;
    if (!baseline || !candidate || !validation) {
      throw new BaselineFailedError('the improvement has no accepted tests to publish');
    }
    const text = pullRequestText(improvement);
    const published = await this.publisher.publish(
      {
        repository,
        baseCommitSha: baseline.commitSha,
        ...text,
        files: [
          ...candidate.files.map(({ path, content }) => ({ path, content })),
          ...(validation.lockfile ? [validation.lockfile] : []),
        ],
      },
      signal,
    );
    improvement.recordPullRequest(
      PullRequest.of(published.number, published.url, published.branch, published.title),
    );
  }
}
