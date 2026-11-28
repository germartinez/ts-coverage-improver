import { Logger } from '@nestjs/common';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ClaimNextJobUseCase } from '../../application/job/claim-next-job.js';
import type { RecoverInterruptedJobsUseCase } from '../../application/job/recover-interrupted-jobs.js';
import type { RunSyncUseCase } from '../../application/job/run-sync.js';
import type { Job } from '../../domain/job/job.js';
import { DomainError } from '../../domain/shared/domain-error.js';

const POLL_INTERVAL_MS = 5_000;

export class JobWorker {
  private readonly logger = new Logger(JobWorker.name);
  private readonly stopping = new AbortController();
  private slots: Promise<void>[] = [];

  constructor(
    private readonly claimNextJob: ClaimNextJobUseCase,
    private readonly recoverInterruptedJobs: RecoverInterruptedJobsUseCase,
    private readonly runSync: RunSyncUseCase,
    private readonly concurrency: number,
  ) {}

  async start(): Promise<void> {
    const recovered = await this.recoverInterruptedJobs.execute();
    if (recovered > 0) this.logger.warn('Recovered jobs interrupted by a restart', { recovered });
    this.slots = Array.from({ length: this.concurrency }, () => this.work());
    this.logger.log('Worker started', { concurrency: this.concurrency });
  }

  async stop(): Promise<void> {
    this.stopping.abort();
    await Promise.all(this.slots);
  }

  private async work(): Promise<void> {
    const { signal } = this.stopping;
    while (!signal.aborted) {
      const job = await this.claim();
      if (job) await this.run(job, signal);
      else await sleep(POLL_INTERVAL_MS, undefined, { signal }).catch(() => undefined);
    }
  }

  private async claim(): Promise<Job | undefined> {
    try {
      return await this.claimNextJob.execute();
    } catch (error) {
      this.logger.error('Could not claim a job', { error: String(error) });
      return undefined;
    }
  }

  private async run(job: Job, signal: AbortSignal): Promise<void> {
    const context = { jobId: job.id, type: job.type, attempt: job.attempts };
    this.logger.log('Job started', context);
    try {
      await this.runSync.execute(job, signal);
      this.logger.log('Job completed', context);
    } catch (error) {
      if (signal.aborted) {
        this.logger.warn('Job interrupted by shutdown; it is resumed at the next start', context);
      } else if (error instanceof DomainError) {
        this.logger.warn('Job failed', { ...context, code: error.code, reason: error.message });
      } else {
        this.logger.error('Job failed unexpectedly', { ...context, error: String(error) });
      }
    }
  }
}
