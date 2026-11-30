import { request, send } from '@/shared/api/http';
import type {
  ImprovementListResponse as ImprovementList,
  ImprovementResponse as Improvement,
  JobResponse as Job,
  RepositoryFilesResponse as RepositoryFiles,
  RepositoryPageResponse as RepositoryPage,
  RepositoryResponse as Repository,
  SettingsResponse as Settings,
  TestVariableListResponse as TestVariableList,
  TestVariableResponse as TestVariable,
} from '@ts-coverage-improver/api-types';

const BASE = '/api/v1/repositories';

export type {
  CoverageCountResponse as CoverageCount,
  ImprovementResponse as Improvement,
  JobResponse as Job,
  JobStage,
  RepositoryFileResponse as RepositoryFile,
  RepositoryFilesResponse as RepositoryFiles,
  RepositoryPageResponse as RepositoryPage,
  RepositoryResponse as Repository,
  TestVariableResponse as TestVariable,
} from '@ts-coverage-improver/api-types';

const one = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

export interface PageRequest {
  readonly limit: number;
  readonly offset: number;
}

export type FileKind = 'all' | 'coverable' | 'measured';

export interface FilesRequest extends PageRequest {
  readonly search?: string;
  readonly path?: string;
  readonly show?: FileKind;
}

function pageQuery({ limit, offset, ...filters }: FilesRequest): string {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
  return query.toString();
}

export const repositoriesApi = {
  list(page: PageRequest, signal?: AbortSignal): Promise<RepositoryPage> {
    return request(`${BASE}?${pageQuery(page)}`, { signal });
  },

  settings(signal?: AbortSignal): Promise<Settings> {
    return request('/api/v1/settings', { signal });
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

  files(id: string, page: FilesRequest, signal?: AbortSignal): Promise<RepositoryFiles> {
    return request(`${one(id)}/files?${pageQuery(page)}`, { signal });
  },

  sync(id: string): Promise<Job> {
    return request(`${one(id)}/syncs`, { method: 'POST' });
  },

  latestSync(id: string, signal?: AbortSignal, status?: Job['status']): Promise<Job> {
    const query = status ? `?${new URLSearchParams({ status }).toString()}` : '';
    return request(`${one(id)}/syncs/latest${query}`, { signal });
  },

  latestScan(id: string, signal?: AbortSignal): Promise<Job> {
    return request(`${one(id)}/scans/latest`, { signal });
  },

  improvements(id: string, path: string, signal?: AbortSignal): Promise<ImprovementList> {
    return request(`${one(id)}/improvements?${new URLSearchParams({ path }).toString()}`, {
      signal,
    });
  },

  requestImprovement(id: string, path: string): Promise<Improvement> {
    return send(`${one(id)}/improvements`, 'POST', { path });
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
