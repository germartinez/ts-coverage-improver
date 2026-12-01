import { Repository } from '../../domain/repository/repository.js';
import { RepositoryName } from '../../domain/repository/repository-name.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { RemoveRepositoryWorkspacesUseCase } from '../workspace/remove-repository-workspaces.js';
import { RemoveRepositoryUseCase } from './remove-repository.js';
import type { RepositoryStore } from './repository.store.js';

const repository = Repository.register(
  crypto.randomUUID(),
  RepositoryName.parse('vitejs/vite'),
  new Date(),
);

function setup(found: Repository | undefined) {
  const calls: string[] = [];
  const store = {
    findById: vi.fn<RepositoryStore['findById']>().mockResolvedValue(found),
    remove: vi.fn<RepositoryStore['remove']>(() => {
      calls.push('remove repository');
      return Promise.resolve(true);
    }),
  } as unknown as RepositoryStore;
  const removeWorkspaces = {
    execute: vi.fn(() => {
      calls.push('remove workspaces');
      return Promise.resolve();
    }),
  } as unknown as RemoveRepositoryWorkspacesUseCase;
  return { useCase: new RemoveRepositoryUseCase(store, removeWorkspaces), calls };
}

describe('RemoveRepositoryUseCase', () => {
  it('removes the workspaces, then the repository', async () => {
    const { useCase, calls } = setup(repository);
    await useCase.execute(repository.id);
    expect(calls).toEqual(['remove workspaces', 'remove repository']);
  });

  it('touches nothing when the repository does not exist', async () => {
    const { useCase, calls } = setup(undefined);
    await expect(useCase.execute('missing')).rejects.toThrow(RepositoryNotFoundError);
    expect(calls).toEqual([]);
  });
});
