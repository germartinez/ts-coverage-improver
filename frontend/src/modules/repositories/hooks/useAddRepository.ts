import { describeError } from '@/shared/api/http';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { repositoriesApi } from '../api/api';
import { repositoryKeys } from '../api/queries';

export function useAddRepository() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: string) => {
      const repository = await repositoriesApi.add(input);
      const syncError = await repositoriesApi.sync(repository.id).then(
        () => null,
        (cause: unknown) => describeError(cause),
      );
      return { repository, syncError };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: repositoryKeys.lists() }),
  });
}
