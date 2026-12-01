import { CommitSha } from '../repository/commit-sha.js';
import { RepositoryEmptyError } from '../repository/repository.errors.js';
import { Job, type JobState, MAX_JOB_ATTEMPTS, toJobFailure } from './job.js';
import { JobResultError, JobStageError, JobTransitionError } from './job.errors.js';

const T0 = new Date('2026-01-01T00:00:00Z');
const T1 = new Date('2026-01-01T00:01:00Z');
const RESULT = { commitSha: CommitSha.parse('a'.repeat(40)), fileCount: 3, byteCount: 30 };

function job(state: Partial<JobState> = {}): Job {
  return Job.restore({
    id: 'job-1',
    repositoryId: 'repo-1',
    type: 'sync',
    target: null,
    status: 'queued',
    stage: null,
    attempts: 0,
    result: null,
    failure: null,
    createdAt: T0,
    startedAt: null,
    finishedAt: null,
    ...state,
  });
}

describe('Job', () => {
  it('starts: running, one more attempt, start time set', () => {
    const started = job();
    started.start(T1);
    expect(started.status).toBe('running');
    expect(started.attempts).toBe(1);
    expect(started.startedAt).toBe(T1);
  });

  it('moves through stages and completes with a result', () => {
    const running = job({ status: 'running', attempts: 1 });
    running.enterStage('resolving');
    expect(running.stage).toBe('resolving');
    running.complete(RESULT, T1);
    expect(running.status).toBe('completed');
    expect(running.stage).toBeNull();
    expect(running.result).toBe(RESULT);
    expect(running.finishedAt).toBe(T1);
  });

  it.each([
    ['sync', 'installing'],
    ['scan', 'generating'],
    ['improve', 'resolving'],
  ] as const)('refuses a %s job entering the %s stage', (type, stage) => {
    const running = job({ type, status: 'running', attempts: 1 });

    expect(() => running.enterStage(stage)).toThrow(JobStageError);
    expect(running.stage).toBeNull();
  });

  it('completes a sync job only with a result, and other jobs only without one', () => {
    expect(() => job({ status: 'running' }).complete(null, T1)).toThrow(JobResultError);
    expect(() => job({ type: 'scan', status: 'running' }).complete(RESULT, T1)).toThrow(
      JobResultError,
    );
    const scan = job({ type: 'scan', status: 'running' });
    scan.complete(null, T1);
    expect(scan.status).toBe('completed');
  });

  it('fails with a reason and keeps the stage it failed in', () => {
    const running = job({ status: 'running', stage: 'baselining', attempts: 1 });
    running.fail({ code: 'X', message: 'broke' }, T1);
    expect(running.status).toBe('failed');
    expect(running.stage).toBe('baselining');
    expect(running.failure).toEqual({ code: 'X', message: 'broke' });
  });

  it.each([
    ['start a running job', (j: Job) => j.start(T1), 'running'],
    ['enter a stage while queued', (j: Job) => j.enterStage('resolving'), 'queued'],
    ['complete a queued job', (j: Job) => j.complete(RESULT, T1), 'queued'],
    ['fail a completed job', (j: Job) => j.fail({ code: 'X', message: 'x' }, T1), 'completed'],
    ['recover a queued job', (j: Job) => j.recoverAfterRestart(T1), 'queued'],
  ] as const)('refuses to %s', (_, action, status) => {
    expect(() => action(job({ status }))).toThrow(JobTransitionError);
  });

  it('is queued again after a restart while attempts remain', () => {
    const interrupted = job({
      status: 'running',
      stage: 'downloading',
      attempts: 1,
      startedAt: T0,
    });
    interrupted.recoverAfterRestart(T1);
    expect(interrupted.status).toBe('queued');
    expect(interrupted.stage).toBeNull();
    expect(interrupted.startedAt).toBeNull();
    expect(interrupted.attempts).toBe(1);
  });

  it(`fails with INTERRUPTED after ${MAX_JOB_ATTEMPTS} attempts`, () => {
    const interrupted = job({ status: 'running', attempts: MAX_JOB_ATTEMPTS });
    interrupted.recoverAfterRestart(T1);
    expect(interrupted.status).toBe('failed');
    expect(interrupted.failure?.code).toBe('INTERRUPTED');
    expect(interrupted.finishedAt).toBe(T1);
  });

  it('orders jobs by creation time, then by id', () => {
    expect(job({ createdAt: T0 }).isOlderThan(job({ createdAt: T1 }))).toBe(true);
    expect(job({ createdAt: T1 }).isOlderThan(job({ createdAt: T0 }))).toBe(false);
    expect(job({ id: 'a' }).isOlderThan(job({ id: 'b' }))).toBe(true);
    expect(job({ id: 'a' }).isOlderThan(job({ id: 'a' }))).toBe(false);
  });
});

describe('toJobFailure', () => {
  it('keeps the code and message of domain errors', () => {
    expect(toJobFailure(new RepositoryEmptyError('a/b'))).toEqual({
      code: 'REPOSITORY_EMPTY',
      message: 'Repository a/b has no commits',
    });
  });

  it('hides the details of unexpected errors', () => {
    expect(toJobFailure(new Error('secret internals'))).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'The job failed unexpectedly',
    });
  });
});
