import { JobAlreadyActiveError } from '../../domain/job/job.errors.js';
import type { Job } from '../../domain/job/job.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import { Repository } from '../../domain/repository/repository.js';
import { RepositoryName } from '../../domain/repository/repository-name.js';
import {
  InvalidTestVariableError,
  TestVariableIsCredentialError,
  TestVariableNotFoundError,
  TooManyTestVariablesError,
} from '../../domain/repository/test-variable.errors.js';
import type { JobStore } from '../job/job.store.js';
import { RemoveTestVariableUseCase } from './remove-test-variable.js';
import type { RepositoryStore } from './repository.store.js';
import { SetTestVariableUseCase } from './set-test-variable.js';
import type { TestVariableStore } from './test-variable.store.js';

const repository = Repository.register(
  crypto.randomUUID(),
  RepositoryName.parse('acme/lib'),
  new Date(),
);

function setup(options: { found?: boolean; synced?: boolean; existing?: number } = {}) {
  const repositories = {
    findById: vi.fn().mockResolvedValue(options.found === false ? undefined : repository),
  } as unknown as RepositoryStore;
  const variables = {
    set: vi.fn<TestVariableStore['set']>().mockResolvedValue(undefined),
    remove: vi.fn<TestVariableStore['remove']>().mockResolvedValue(true),
    list: vi.fn<TestVariableStore['list']>().mockResolvedValue(
      Array.from({ length: options.existing ?? 0 }, (_, index) => ({
        name: `VAR_${index}`,
        updatedAt: new Date(),
      })),
    ),
    environment: vi.fn<TestVariableStore['environment']>(),
  };
  const jobs = {
    findLatest: vi
      .fn<JobStore['findLatest']>()
      .mockResolvedValue(options.synced === false ? undefined : ({} as Job)),
    add: vi.fn<JobStore['add']>().mockResolvedValue(undefined),
  };
  const set = new SetTestVariableUseCase(
    repositories,
    variables,
    jobs as unknown as JobStore,
    ['ghp_servertoken'],
    { next: () => crypto.randomUUID() },
  );
  const remove = new RemoveTestVariableUseCase(
    repositories,
    variables,
    jobs as unknown as JobStore,
    { next: () => crypto.randomUUID() },
  );
  return { variables, jobs, set, remove };
}

describe('SetTestVariableUseCase', () => {
  it('stores the variable and queues a scan of the synced commit', async () => {
    const { variables, jobs, set } = setup();

    const summary = await set.execute(repository.id, 'PASSKEY_PRIVATE_KEY', '0x123');

    expect(summary.name).toBe('PASSKEY_PRIVATE_KEY');
    const stored = variables.set.mock.calls[0]?.[1];
    expect([stored?.name.value, stored?.value]).toEqual(['PASSKEY_PRIVATE_KEY', '0x123']);
    expect(jobs.add.mock.calls[0]?.[0].type).toBe('scan');
  });

  it('does not queue a scan before the first sync', async () => {
    const { jobs, set } = setup({ synced: false });

    await set.execute(repository.id, 'API_KEY', 'x');

    expect(jobs.add).not.toHaveBeenCalled();
  });

  it('still succeeds when a scan is already queued', async () => {
    const { jobs, set } = setup();
    jobs.add.mockRejectedValue(new JobAlreadyActiveError('scan', 'other'));

    await expect(set.execute(repository.id, 'API_KEY', 'x')).resolves.toBeDefined();
  });

  it('refuses the server’s GitHub token as a value', async () => {
    const { variables, set } = setup();

    await expect(set.execute(repository.id, 'TOKEN', 'ghp_servertoken')).rejects.toThrow(
      TestVariableIsCredentialError,
    );
    expect(variables.set).not.toHaveBeenCalled();
  });

  it('refuses invalid names, unknown repositories and too many variables', async () => {
    await expect(setup().set.execute(repository.id, 'PATH', 'x')).rejects.toThrow(
      InvalidTestVariableError,
    );
    await expect(setup({ found: false }).set.execute(repository.id, 'A', 'x')).rejects.toThrow(
      RepositoryNotFoundError,
    );
    await expect(setup({ existing: 50 }).set.execute(repository.id, 'NEW', 'x')).rejects.toThrow(
      TooManyTestVariablesError,
    );
    await expect(
      setup({ existing: 50 }).set.execute(repository.id, 'VAR_3', 'x'),
    ).resolves.toBeDefined();
  });
});

describe('RemoveTestVariableUseCase', () => {
  it('removes the variable and queues a scan', async () => {
    const { jobs, remove } = setup();

    await remove.execute(repository.id, 'API_KEY');

    expect(jobs.add).toHaveBeenCalledOnce();
  });

  it('answers not found for a missing variable', async () => {
    const { variables, remove } = setup();
    variables.remove.mockResolvedValue(false);

    await expect(remove.execute(repository.id, 'API_KEY')).rejects.toThrow(
      TestVariableNotFoundError,
    );
  });
});
