import { ApiError } from '@/shared/api/http';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { isActive } from '../model/job';
import { type FilesRequest, type PageRequest, repositoriesApi } from './api';

const POLL_MS = 1500;
const FILES_STALE_MS = 5 * 60_000;

export const repositoryKeys = {
  all: ['repositories'] as const,
  settings: ['settings'] as const,
  lists: () => [...repositoryKeys.all, 'list'] as const,
  list: (page: PageRequest) => [...repositoryKeys.lists(), page] as const,
  detail: (id: string) => [...repositoryKeys.all, 'detail', id] as const,
  files: (id: string) => [...repositoryKeys.detail(id), 'files'] as const,
  fileList: (id: string, page: FilesRequest) =>
    [...repositoryKeys.files(id), 'list', page] as const,
  file: (id: string, path: string) => [...repositoryKeys.files(id), 'path', path] as const,
  latestSync: (id: string) => [...repositoryKeys.detail(id), 'sync', 'latest'] as const,
  lastSynced: (id: string) => [...repositoryKeys.detail(id), 'sync', 'completed'] as const,
  latestScan: (id: string) => [...repositoryKeys.detail(id), 'scan', 'latest'] as const,
  testVariables: (id: string) => [...repositoryKeys.detail(id), 'test-variables'] as const,
  latestImprovement: (id: string, path: string) =>
    [...repositoryKeys.detail(id), 'improvements', path, 'latest'] as const,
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
  settings: () =>
    queryOptions({
      queryKey: repositoryKeys.settings,
      queryFn: ({ signal }) => repositoriesApi.settings(signal),
      staleTime: Infinity,
    }),

  list: (page: PageRequest) =>
    queryOptions({
      queryKey: repositoryKeys.list(page),
      queryFn: ({ signal }) => repositoriesApi.list(page, signal),
      placeholderData: keepPreviousData,
    }),

  detail: (id: string) =>
    queryOptions({
      queryKey: repositoryKeys.detail(id),
      queryFn: ({ signal }) => repositoriesApi.get(id, signal),
    }),

  files: (id: string, page: FilesRequest) =>
    queryOptions({
      queryKey: repositoryKeys.fileList(id, page),
      queryFn: ({ signal }) => repositoriesApi.files(id, page, signal),
      staleTime: FILES_STALE_MS,
      placeholderData: keepPreviousData,
    }),

  file: (id: string, path: string) =>
    queryOptions({
      queryKey: repositoryKeys.file(id, path),
      queryFn: async ({ signal }) => {
        const listing = await repositoriesApi.files(id, { limit: 1, offset: 0, path }, signal);
        return { commitSha: listing.commitSha, file: listing.items[0] ?? null };
      },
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

  latestScan: (id: string) =>
    queryOptions({
      queryKey: repositoryKeys.latestScan(id),
      queryFn: ({ signal }) => orNullIfMissing(repositoriesApi.latestScan(id, signal)),
      staleTime: 0,
      refetchInterval: (query) => (isActive(query.state.data) ? POLL_MS : false),
    }),

  testVariables: (id: string) =>
    queryOptions({
      queryKey: repositoryKeys.testVariables(id),
      queryFn: ({ signal }) => repositoriesApi.testVariables(id, signal),
    }),

  latestImprovement: (id: string, path: string) =>
    queryOptions({
      queryKey: repositoryKeys.latestImprovement(id, path),
      queryFn: async ({ signal }) =>
        (await repositoriesApi.improvements(id, path, signal)).items[0] ?? null,
      staleTime: 0,
      refetchInterval: (query) => (isActive(query.state.data?.job) ? POLL_MS : false),
    }),
};
