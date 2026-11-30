import { useMutation, useQueryClient } from '@tanstack/react-query';
import { repositoriesApi } from '../api/api';
import { repositoryKeys } from '../api/queries';

export function useTestVariableMutations(repositoryId: string) {
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: repositoryKeys.testVariables(repositoryId) }),
      queryClient.invalidateQueries({ queryKey: repositoryKeys.latestScan(repositoryId) }),
    ]);

  const set = useMutation({
    mutationFn: ({ name, value }: { name: string; value: string }) =>
      repositoriesApi.setTestVariable(repositoryId, name, value),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (name: string) => repositoriesApi.removeTestVariable(repositoryId, name),
    onSuccess: refresh,
  });
  return { set, remove };
}
