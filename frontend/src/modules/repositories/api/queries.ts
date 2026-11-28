import { queryOptions } from '@tanstack/react-query';
import { repositoriesApi } from './api';

export interface PageRequest {
  readonly limit: number;
  readonly offset: number;
}

export const repositoryKeys = {
  all: ['repositories'] as const,
  lists: () => [...repositoryKeys.all, 'list'] as const,
  list: (page: PageRequest) => [...repositoryKeys.lists(), page] as const,
  detail: (id: string) => [...repositoryKeys.all, 'detail', id] as const,
};

export const repositoryQueries = {
  list: (page: PageRequest) =>
    queryOptions({
      queryKey: repositoryKeys.list(page),
      queryFn: ({ signal }) => repositoriesApi.list(page, signal),
    }),
};
