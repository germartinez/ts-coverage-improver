import { request, send } from '@/shared/api/http';
import type {
  RepositoryFilesResponse as RepositoryFiles,
  RepositoryPageResponse as RepositoryPage,
  RepositoryResponse as Repository,
} from '@ts-coverage-improver/api-types';

const BASE = '/api/v1/repositories';

export type {
  RepositoryFileResponse as RepositoryFile,
  RepositoryFilesResponse as RepositoryFiles,
  RepositoryPageResponse as RepositoryPage,
  RepositoryResponse as Repository,
} from '@ts-coverage-improver/api-types';

const one = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

export const repositoriesApi = {
  list(page: { limit: number; offset: number }, signal?: AbortSignal): Promise<RepositoryPage> {
    const query = new URLSearchParams({ limit: String(page.limit), offset: String(page.offset) });
    return request(`${BASE}?${query.toString()}`, { signal });
  },

  get(id: string, signal?: AbortSignal): Promise<Repository> {
    return request(one(id), { signal });
  },

  add(repository: string): Promise<Repository> {
    return send(BASE, 'POST', { repository });
  },

  remove(id: string): Promise<void> {
    return request(one(id), { method: 'DELETE' });
  },

  files(id: string, signal?: AbortSignal): Promise<RepositoryFiles> {
    return request(`${one(id)}/files`, { signal });
  },
};
