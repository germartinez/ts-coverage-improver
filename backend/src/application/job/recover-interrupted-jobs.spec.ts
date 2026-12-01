import type { CoverageRunner } from '../coverage/coverage-runner.js';
import type { JobStore } from './job.store.js';
import { RecoverInterruptedJobsUseCase } from './recover-interrupted-jobs.js';

describe('RecoverInterruptedJobsUseCase', () => {
  it('removes leftover sandbox containers before queueing interrupted jobs again', async () => {
    const calls: string[] = [];
    const jobs = {
      recoverInterrupted: vi.fn<JobStore['recoverInterrupted']>(() => {
        calls.push('recover');
        return Promise.resolve(2);
      }),
    } as unknown as JobStore;
    const runner = {
      removeLeftovers: vi.fn<CoverageRunner['removeLeftovers']>(() => {
        calls.push('remove');
        return Promise.resolve(1);
      }),
    } as unknown as CoverageRunner;

    expect(await new RecoverInterruptedJobsUseCase(jobs, runner).execute()).toBe(2);
    expect(calls).toEqual(['remove', 'recover']);
  });
});
