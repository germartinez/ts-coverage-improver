import { ImprovementNotFoundError } from '../../domain/improvement/improvement.errors.js';
import type { JobStore } from '../job/job.store.js';
import type { ImprovementStore } from './improvement.store.js';
import type { ImprovementWithJob } from './request-improvement.js';

export class GetImprovementUseCase {
  constructor(
    private readonly improvements: ImprovementStore,
    private readonly jobs: JobStore,
  ) {}

  async execute(id: string): Promise<ImprovementWithJob> {
    const improvement = await this.improvements.findById(id);
    const job = improvement && (await this.jobs.findById(improvement.id));
    if (!improvement || !job) throw new ImprovementNotFoundError(id);
    return { improvement, job };
  }
}
