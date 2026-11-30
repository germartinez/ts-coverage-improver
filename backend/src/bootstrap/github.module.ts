import { Module } from '@nestjs/common';
import {
  REPOSITORY_ARCHIVE_SOURCE,
  type RepositoryArchiveSource,
} from '../application/workspace/repository-archive.js';
import {
  REPOSITORY_FILES_SOURCE,
  type RepositoryFilesSource,
} from '../application/repository/repository-files.source.js';
import {
  PULL_REQUEST_PUBLISHER,
  type PullRequestPublisher,
} from '../application/improvement/pull-request.publisher.js';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import { GitHubApi } from '../infrastructure/github/github-api.js';
import { GitHubPullRequestPublisher } from '../infrastructure/github/github-pull-request.publisher.js';
import { GitHubRepositoryArchiveSource } from '../infrastructure/github/github-repository-archive.source.js';
import { GitHubRepositoryFilesSource } from '../infrastructure/github/github-repository-files.source.js';
import { APP_CONFIG } from './tokens.js';

@Module({
  providers: [
    {
      provide: GitHubApi,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new GitHubApi(config.github.token),
    },
    {
      provide: REPOSITORY_FILES_SOURCE,
      inject: [GitHubApi],
      useFactory: (github: GitHubApi): RepositoryFilesSource =>
        new GitHubRepositoryFilesSource(github),
    },
    {
      provide: REPOSITORY_ARCHIVE_SOURCE,
      inject: [GitHubApi],
      useFactory: (github: GitHubApi): RepositoryArchiveSource =>
        new GitHubRepositoryArchiveSource(github),
    },
    {
      provide: PULL_REQUEST_PUBLISHER,
      inject: [GitHubApi],
      useFactory: (github: GitHubApi): PullRequestPublisher =>
        new GitHubPullRequestPublisher(github),
    },
  ],
  exports: [REPOSITORY_FILES_SOURCE, REPOSITORY_ARCHIVE_SOURCE, PULL_REQUEST_PUBLISHER],
})
export class GitHubModule {}
