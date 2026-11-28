import { ApiError } from '@/shared/api/http';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { repositoriesApi } from '../api/api';
import { repositoryKeys, repositoryQueries } from '../api/queries';

export function useSync(repositoryId: string) {
  const queryClient = useQueryClient();
  const latest = useQuery(repositoryQueries.latestSync(repositoryId));
  const job = latest.data;

  const lastSynced = useQuery({
    ...repositoryQueries.lastSynced(repositoryId),
    enabled: latest.isSuccess && job?.status !== 'completed',
  });

  useEffect(() => {
    if (job?.status === 'completed') {
      queryClient.setQueryData(repositoryKeys.lastSynced(repositoryId), job);
    }
  }, [job, queryClient, repositoryId]);

  const start = useMutation({
    mutationFn: () =>
      repositoriesApi.sync(repositoryId).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 409) return null;
        throw error;
      }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: repositoryKeys.latestSync(repositoryId) }),
  });

  const synced = job?.status === 'completed' ? job : (lastSynced.data ?? null);
  return { latest, synced, start };
}

export type Sync = ReturnType<typeof useSync>;
