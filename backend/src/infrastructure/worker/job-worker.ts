import { Logger } from '@nestjs/common';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ClaimNextJobUseCase } from '../../application/job/claim-next-job.js';
import type { FailUnfinishedJobUseCase } from '../../application/job/fail-unfinished-job.js';
import type { RecoverInterruptedJobsUseCase } from '../../application/job/recover-interrupted-jobs.js';
import type { JobRunner } from '../../application/job/job-runner.js';
import type { Job, JobType } from '../../domain/job/job.js';
import { DomainError } from '../../domain/shared/domain-error.js';

const POLL_INTERVAL_MS = 5_000;

export class JobWorker {
  private readonly logger = new Logger(JobWorker.name);
  private readonly stopping = new AbortController();
  private slots: Promise<void>[] = [];

  constructor(
    private readonly claimNextJob: ClaimNextJobUseCase,
    private readonly recoverInterruptedJobs: RecoverInterruptedJobsUseCase,
    private readonly failUnfinishedJob: FailUnfinishedJobUseCase,
    private readonly runners: Readonly<Record<JobType, JobRunner>>,
    private readonly concurrency: number,
    private readonly pollIntervalMs: number = POLL_INTERVAL_MS,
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
      else await sleep(this.pollIntervalMs, undefined, { signal }).catch(() => undefined);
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
    let thrown: unknown;
    try {
      await this.runners[job.type].execute(job, signal);
      this.logger.log('Job completed', context);
    } catch (error) {
      thrown = error;
      if (signal.aborted) {
        this.logger.warn('Job interrupted by shutdown; it is resumed at the next start', context);
      } else if (error instanceof DomainError) {
        this.logger.warn('Job failed', { ...context, code: error.code, reason: error.message });
      } else {
        this.logger.error('Job failed unexpectedly', { ...context, error: String(error) });
      }
    }
    if (!signal.aborted) await this.failIfUnfinished(job, thrown, context);
  }

  private async failIfUnfinished(job: Job, thrown: unknown, context: object): Promise<void> {
    try {
      const failure = await this.failUnfinishedJob.execute(job, thrown);
      if (failure) {
        this.logger.warn('Job was left running; recorded it as failed', {
          ...context,
          code: failure.code,
        });
      }
    } catch (error) {
      this.logger.error('Could not record the failure; the job stays running until a restart', {
        ...context,
        error: String(error),
      });
    }
  }
}
