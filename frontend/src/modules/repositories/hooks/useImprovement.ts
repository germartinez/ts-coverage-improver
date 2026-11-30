import { ApiError } from '@/shared/api/http';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { repositoriesApi } from '../api/api';
import { repositoryKeys, repositoryQueries } from '../api/queries';
import { isActive } from '../model/job';

export function useRequestImprovement(repositoryId: string, path: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      repositoriesApi.requestImprovement(repositoryId, path).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 409) return null;
        throw error;
      }),
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: repositoryKeys.latestImprovement(repositoryId, path),
      }),
  });
}

export function useImprovement(repositoryId: string, path: string) {
  const queryClient = useQueryClient();
  const latest = useQuery(repositoryQueries.latestImprovement(repositoryId, path));
  const start = useRequestImprovement(repositoryId, path);
  const job = latest.data?.job;

  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !isActive(job)) {
      void queryClient.invalidateQueries({ queryKey: repositoryKeys.detail(repositoryId) });
    }
    wasActive.current = isActive(job);
  }, [job, queryClient, repositoryId]);

  return { latest, start };
}

export type ImprovementProgress = ReturnType<typeof useImprovement>;
