import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { repositoryKeys, repositoryQueries } from '../api/queries';
import { isActive } from '../model/job';

export function useScan(repositoryId: string) {
  const queryClient = useQueryClient();
  const latest = useQuery(repositoryQueries.latestScan(repositoryId));
  const sync = useQuery(repositoryQueries.latestSync(repositoryId)).data;
  const scan = latest.data;

  const syncWasActive = useRef(false);
  useEffect(() => {
    if (syncWasActive.current && !isActive(sync)) {
      void queryClient.invalidateQueries({ queryKey: repositoryKeys.latestScan(repositoryId) });
      void queryClient.invalidateQueries({ queryKey: repositoryKeys.files(repositoryId) });
    }
    syncWasActive.current = isActive(sync);
  }, [sync, queryClient, repositoryId]);

  const scanWasActive = useRef(false);
  useEffect(() => {
    if (scanWasActive.current && !isActive(scan)) {
      void queryClient.invalidateQueries({ queryKey: repositoryKeys.files(repositoryId) });
    }
    scanWasActive.current = isActive(scan);
  }, [scan, queryClient, repositoryId]);

  return latest;
}

export type Scan = ReturnType<typeof useScan>;
