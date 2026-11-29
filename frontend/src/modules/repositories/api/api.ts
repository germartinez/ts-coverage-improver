import { request, send } from '@/shared/api/http';
import type {
  JobResponse as Job,
  RepositoryFilesResponse as RepositoryFiles,
  RepositoryPageResponse as RepositoryPage,
  RepositoryResponse as Repository,
  TestVariableListResponse as TestVariableList,
  TestVariableResponse as TestVariable,
} from '@ts-coverage-improver/api-types';

const BASE = '/api/v1/repositories';

export type {
  JobResponse as Job,
  RepositoryFileResponse as RepositoryFile,
  RepositoryFilesResponse as RepositoryFiles,
  RepositoryPageResponse as RepositoryPage,
  RepositoryResponse as Repository,
  TestVariableResponse as TestVariable,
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

  sync(id: string): Promise<Job> {
    return request(`${one(id)}/syncs`, { method: 'POST' });
  },

  latestSync(id: string, signal?: AbortSignal, status?: Job['status']): Promise<Job> {
    const query = status ? `?${new URLSearchParams({ status }).toString()}` : '';
    return request(`${one(id)}/syncs/latest${query}`, { signal });
  },

  testVariables(id: string, signal?: AbortSignal): Promise<TestVariableList> {
    return request(`${one(id)}/test-variables`, { signal });
  },

  setTestVariable(id: string, name: string, value: string): Promise<TestVariable> {
    return send(`${one(id)}/test-variables/${encodeURIComponent(name)}`, 'PUT', { value });
  },

  removeTestVariable(id: string, name: string): Promise<void> {
    return request(`${one(id)}/test-variables/${encodeURIComponent(name)}`, { method: 'DELETE' });
  },
};
