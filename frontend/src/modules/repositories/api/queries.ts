import { queryOptions } from '@tanstack/react-query';
import { repositoriesApi } from './api';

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
};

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
};
