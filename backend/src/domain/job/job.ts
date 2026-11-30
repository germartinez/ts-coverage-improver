import type { CommitSha } from '../repository/commit-sha.js';
import { DomainError } from '../shared/domain-error.js';
import { JobResultError, JobStageError, JobTransitionError } from './job.errors.js';

export const JOB_TYPES = ['sync', 'scan', 'improve'] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const JOB_STATUSES = ['queued', 'running', 'completed', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_STAGES = [
  'resolving',
  'downloading',
  'installing',
  'testing',
  'syncing',
  'baselining',
  'generating',
  'validating',
  'repairing',
  'publishing',
] as const;
export type JobStage = (typeof JOB_STAGES)[number];

export const STAGES_OF: Readonly<Record<JobType, readonly JobStage[]>> = {
  sync: ['resolving', 'downloading'],
  scan: ['installing', 'testing'],
  improve: ['syncing', 'baselining', 'generating', 'validating', 'repairing', 'publishing'],
};

export const MAX_JOB_ATTEMPTS = 3;

export interface JobFailure {
  readonly code: string;
  readonly message: string;
}

export interface SyncResult {
  readonly commitSha: CommitSha;
  readonly fileCount: number;
  readonly byteCount: number;
}

export interface JobState {
  readonly id: string;
  readonly repositoryId: string;
  readonly type: JobType;
  readonly target: string | null;
  readonly status: JobStatus;
  readonly stage: JobStage | null;
  readonly attempts: number;
  readonly result: SyncResult | null;
  readonly failure: JobFailure | null;
  readonly createdAt: Date;
  readonly startedAt: Date | null;
  readonly finishedAt: Date | null;
}

export class Job {
  private constructor(private state: JobState) {}

  static queue(
    id: string,
    repositoryId: string,
    type: JobType,
    now: Date,
    target: string | null = null,
  ): Job {
    return new Job({
      id,
      repositoryId,
      type,
      target,
      status: 'queued',
      stage: null,
      attempts: 0,
      result: null,
      failure: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
    });
  }

  static restore(state: JobState): Job {
    return new Job(state);
  }

  get id(): string {
    return this.state.id;
  }

  get repositoryId(): string {
    return this.state.repositoryId;
  }

  get type(): JobType {
    return this.state.type;
  }

  get target(): string | null {
    return this.state.target;
  }

  get status(): JobStatus {
    return this.state.status;
  }

  get stage(): JobStage | null {
    return this.state.stage;
  }

  get attempts(): number {
    return this.state.attempts;
  }

  get result(): SyncResult | null {
    return this.state.result;
  }

  get failure(): JobFailure | null {
    return this.state.failure;
  }

  get createdAt(): Date {
    return this.state.createdAt;
  }

  get startedAt(): Date | null {
    return this.state.startedAt;
  }

  get finishedAt(): Date | null {
    return this.state.finishedAt;
  }

  get isActive(): boolean {
    return this.state.status === 'queued' || this.state.status === 'running';
  }

  isOlderThan(other: Job): boolean {
    const difference = this.createdAt.getTime() - other.createdAt.getTime();
    return difference < 0 || (difference === 0 && this.id < other.id);
  }

  start(now: Date): void {
    this.require('queued', 'start');
    this.state = {
      ...this.state,
      status: 'running',
      stage: null,
      attempts: this.state.attempts + 1,
      startedAt: now,
    };
  }

  enterStage(stage: JobStage): void {
    this.require('running', `enter ${stage}`);
    if (!STAGES_OF[this.state.type].includes(stage)) {
      throw new JobStageError(this.state.id, this.state.type, stage);
    }
    this.state = { ...this.state, stage };
  }

  complete(result: SyncResult | null, now: Date): void {
    this.require('running', 'complete');
    if ((this.state.type === 'sync') !== (result !== null)) {
      throw new JobResultError(this.state.id, this.state.type);
    }
    this.state = { ...this.state, status: 'completed', stage: null, result, finishedAt: now };
  }

  fail(failure: JobFailure, now: Date): void {
    this.require('running', 'fail');
    this.state = { ...this.state, status: 'failed', failure, finishedAt: now };
  }

  recoverAfterRestart(now: Date): void {
    this.require('running', 'recover');
    if (this.state.attempts >= MAX_JOB_ATTEMPTS) {
      this.fail(
        {
          code: 'INTERRUPTED',
          message: `The job was interrupted ${MAX_JOB_ATTEMPTS} times`,
        },
        now,
      );
      return;
    }
    this.state = { ...this.state, status: 'queued', stage: null, startedAt: null };
  }

  private require(status: JobStatus, action: string): void {
    if (this.state.status !== status) {
      throw new JobTransitionError(this.state.id, action, this.state.status);
    }
  }
}

export function toJobFailure(error: unknown): JobFailure {
  if (error instanceof DomainError) return { code: error.code, message: error.message };
  return { code: 'INTERNAL_ERROR', message: 'The job failed unexpectedly' };
}
