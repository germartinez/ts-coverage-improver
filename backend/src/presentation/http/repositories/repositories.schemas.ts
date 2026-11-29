import { z } from 'zod';
import type {
  FileCountsResponse,
  FileCoverageResponse,
  RepositoryFilesResponse,
  RepositoryPageResponse,
  RepositoryResponse,
} from '@ts-coverage-improver/api-types';
import type { FileListing } from '../../../application/repository/list-repository-files.js';
import type { CoverageMetrics, CoveragePercentages } from '../../../domain/coverage/coverage.js';
import type { Page } from '../../../application/repository/repository.store.js';
import { RepositoryName } from '../../../domain/repository/repository-name.js';
import type { Repository } from '../../../domain/repository/repository.js';
import { InvalidRepositoryNameError } from '../../../domain/repository/repository.errors.js';

const githubRepository = z.string().transform((input, context) => {
  try {
    return RepositoryName.parse(input);
  } catch (error) {
    if (!(error instanceof InvalidRepositoryNameError)) throw error;
    context.addIssue({ code: 'custom', message: error.message });
    return z.NEVER;
  }
});

export const registerRepositorySchema = z.strictObject({ repository: githubRepository });
export type RegisterRepositoryBody = z.output<typeof registerRepositorySchema>;

const page = (defaultLimit: number, maxLimit: number) => ({
  limit: z.coerce.number().int().min(1).max(maxLimit).default(defaultLimit),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export const listRepositoriesQuerySchema = z.strictObject(page(50, 100));
export type ListRepositoriesQuery = z.infer<typeof listRepositoriesQuerySchema>;

export const listRepositoryFilesQuerySchema = z.strictObject({
  ...page(100, 500),
  search: z
    .string()
    .max(500)
    .transform((value) => value.trim() || undefined)
    .optional(),
  path: z.string().min(1).max(4096).optional(),
  show: z.enum(['all', 'coverable', 'measured']).default('all'),
});
export type ListRepositoryFilesQuery = z.output<typeof listRepositoryFilesQuerySchema>;

export const repositoryIdSchema = z.uuid();

export function toRepositoryResponse(repository: Repository): RepositoryResponse {
  return {
    id: repository.id,
    owner: repository.name.owner,
    name: repository.name.repo,
    fullName: repository.name.fullName,
    htmlUrl: repository.name.url,
    createdAt: repository.createdAt.toISOString(),
  };
}

export function toRepositoryPageResponse(
  page: Page<Repository>,
  query: ListRepositoriesQuery,
): RepositoryPageResponse {
  return { items: page.items.map(toRepositoryResponse), total: page.total, ...query };
}

export function toRepositoryFilesResponse(
  listing: FileListing,
  query: ListRepositoryFilesQuery,
): RepositoryFilesResponse {
  return {
    commitSha: listing.commitSha?.value ?? null,
    items: listing.items.map((file) => ({
      path: file.path,
      coverable: file.coverable,
      coverage: file.coverage && percentages(file.coverage),
      counts: file.counts && counts(file.counts),
      needsImprovement: file.needsImprovement,
    })),
    total: listing.total,
    limit: query.limit,
    offset: query.offset,
    truncated: listing.truncated,
    summary: listing.summary,
  };
}

function percentages(coverage: CoveragePercentages): FileCoverageResponse {
  return {
    statements: coverage.statements.value,
    branches: coverage.branches.value,
    functions: coverage.functions.value,
    lines: coverage.lines.value,
  };
}

function counts(metrics: CoverageMetrics): FileCountsResponse {
  const pair = (metric: keyof CoverageMetrics) => ({
    covered: metrics[metric].covered,
    total: metrics[metric].total,
  });
  return {
    statements: pair('statements'),
    branches: pair('branches'),
    functions: pair('functions'),
    lines: pair('lines'),
  };
}
