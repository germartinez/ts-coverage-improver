import { ApiError } from '@/shared/api/http';
import { queryOptions } from '@tanstack/react-query';
import { isActive } from '../model/job';
import { repositoriesApi } from './api';

const POLL_MS = 1500;
const FILES_STALE_MS = 5 * 60_000;

export interface PageRequest {
  readonly limit: number;
  readonly offset: number;
}

export const repositoryKeys = {
  all: ['repositories'] as const,
  lists: () => [...repositoryKeys.all, 'list'] as const,
  list: (page: PageRequest) => [...repositoryKeys.lists(), page] as const,
  detail: (id: string) => [...repositoryKeys.all, 'detail', id] as const,
  files: (id: string) => [...repositoryKeys.detail(id), 'files'] as const,
  latestSync: (id: string) => [...repositoryKeys.detail(id), 'sync', 'latest'] as const,
  lastSynced: (id: string) => [...repositoryKeys.detail(id), 'sync', 'completed'] as const,
  testVariables: (id: string) => [...repositoryKeys.detail(id), 'test-variables'] as const,
};

async function orNullIfMissing<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export const repositoryQueries = {
  list: (page: PageRequest) =>
    queryOptions({
      queryKey: repositoryKeys.list(page),
      queryFn: ({ signal }) => repositoriesApi.list(page, signal),
    }),

  detail: (id: string) =>
    queryOptions({
      queryKey: repositoryKeys.detail(id),
      queryFn: ({ signal }) => repositoriesApi.get(id, signal),
    }),

  files: (id: string) =>
    queryOptions({
      queryKey: repositoryKeys.files(id),
      queryFn: ({ signal }) => repositoriesApi.files(id, signal),
      staleTime: FILES_STALE_MS,
    }),

  latestSync: (id: string) =>
    queryOptions({
      queryKey: repositoryKeys.latestSync(id),
      queryFn: ({ signal }) => orNullIfMissing(repositoriesApi.latestSync(id, signal)),
      refetchInterval: (query) => (isActive(query.state.data) ? POLL_MS : false),
    }),

  lastSynced: (id: string) =>
    queryOptions({
      queryKey: repositoryKeys.lastSynced(id),
      queryFn: ({ signal }) => orNullIfMissing(repositoriesApi.latestSync(id, signal, 'completed')),
    }),

  testVariables: (id: string) =>
    queryOptions({
      queryKey: repositoryKeys.testVariables(id),
      queryFn: ({ signal }) => repositoriesApi.testVariables(id, signal),
    }),
};
