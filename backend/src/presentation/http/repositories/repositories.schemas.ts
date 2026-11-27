import { z } from 'zod';
import type { RepositoryPageResponse, RepositoryResponse } from '@ts-coverage-improver/api-types';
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

export const listRepositoriesQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListRepositoriesQuery = z.infer<typeof listRepositoriesQuerySchema>;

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
