import { InvalidImprovementTargetError } from '../../domain/improvement/improvement.errors.js';
import { Repository } from '../../domain/repository/repository.js';
import { RepositoryName } from '../../domain/repository/repository-name.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { ImprovementStore } from './improvement.store.js';
import { RequestImprovementUseCase } from './request-improvement.js';

const repository = Repository.register(
  crypto.randomUUID(),
  RepositoryName.parse('acme/lib'),
  new Date(),
);

function setup(found = true) {
  const improvements = {
    addWithJob: vi.fn<ImprovementStore['addWithJob']>().mockResolvedValue(undefined),
  };
  const useCase = new RequestImprovementUseCase(
    {
      findById: vi.fn().mockResolvedValue(found ? repository : undefined),
    } as unknown as RepositoryStore,
    improvements as unknown as ImprovementStore,
    { next: () => crypto.randomUUID() },
  );
  return { improvements, useCase };
}

describe('RequestImprovementUseCase', () => {
  it('stores the improvement and its queued improve job in one call', async () => {
    const { improvements, useCase } = setup();

    const { job, improvement } = await useCase.execute(repository.id, 'src/a.ts');

    expect([job.type, job.target, job.status]).toEqual(['improve', 'src/a.ts', 'queued']);
    expect(improvement.id).toBe(job.id);
    expect(improvements.addWithJob).toHaveBeenCalledExactlyOnceWith(improvement, job);
  });

  it('refuses a file that cannot be improved before touching any store', async () => {
    const { improvements, useCase } = setup();

    await expect(useCase.execute(repository.id, 'src/a.test.ts')).rejects.toThrow(
      InvalidImprovementTargetError,
    );
    expect(improvements.addWithJob).not.toHaveBeenCalled();
  });
});
