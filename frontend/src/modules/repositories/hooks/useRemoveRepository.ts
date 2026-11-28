import { useMutation, useQueryClient } from '@tanstack/react-query';
import { repositoriesApi } from '../api/api';
import { repositoryKeys } from '../api/queries';

export function useRemoveRepository() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => repositoriesApi.remove(id),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: repositoryKeys.detail(id) });
      return queryClient.invalidateQueries({ queryKey: repositoryKeys.lists() });
    },
  });
}
