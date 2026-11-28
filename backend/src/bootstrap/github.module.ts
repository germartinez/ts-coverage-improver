import { Module } from '@nestjs/common';
import {
  REPOSITORY_ARCHIVE_SOURCE,
  type RepositoryArchiveSource,
} from '../application/job/repository-archive.js';
import {
  REPOSITORY_FILES_SOURCE,
  type RepositoryFilesSource,
} from '../application/repository/repository-files.source.js';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import { GitHubApi } from '../infrastructure/github/github-api.js';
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
  ],
  exports: [REPOSITORY_FILES_SOURCE, REPOSITORY_ARCHIVE_SOURCE],
})
export class GitHubModule {}
