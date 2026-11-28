import { useMutation, useQueryClient } from '@tanstack/react-query';
import { repositoriesApi } from '../api/api';
import { repositoryKeys } from '../api/queries';

export function useAddRepository() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: string) => repositoriesApi.add(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: repositoryKeys.lists() }),
  });
}
