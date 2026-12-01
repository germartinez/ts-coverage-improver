import { describe, expect, it } from 'vitest';
import type { Job, JobStage } from '../api/api';
import { currentRepositoryJob, improvementStepStates } from './steps';

const job = (overrides: Partial<Job>): Job => ({
  id: 'job-1',
  repositoryId: 'repo-1',
  type: 'improve',
  target: 'src/sum.ts',
  status: 'running',
  stage: null,
  attempts: 1,
  result: null,
  failure: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  startedAt: '2026-01-01T00:00:01.000Z',
  finishedAt: null,
  ...overrides,
});

describe('improvementStepStates', () => {
  it('shows every step pending before the job starts', () => {
    const pending = {
      scan: 'pending',
      generate: 'pending',
      validate: 'pending',
      'pull-request': 'pending',
    };
    expect(improvementStepStates(undefined)).toEqual(pending);
    expect(improvementStepStates(null)).toEqual(pending);
    expect(improvementStepStates(job({ status: 'queued' }))).toEqual(pending);
  });

  it('treats a running job without a stage yet as scanning', () => {
    expect(improvementStepStates(job({ stage: null }))).toMatchObject({
      scan: 'active',
      generate: 'pending',
    });
  });

  it.each<[JobStage, string]>([
    ['baselining', 'scan'],
    ['generating', 'generate'],
    ['validating', 'validate'],
    ['repairing', 'validate'],
    ['publishing', 'pull-request'],
  ])('maps the %s stage onto the %s step and marks earlier steps done', (stage, step) => {
    const states = improvementStepStates(job({ stage }));
    expect(states[step as keyof typeof states]).toBe('active');
    const order = ['scan', 'generate', 'validate', 'pull-request'];
    for (const earlier of order.slice(0, order.indexOf(step))) {
      expect(states[earlier as keyof typeof states]).toBe('done');
    }
    for (const later of order.slice(order.indexOf(step) + 1)) {
      expect(states[later as keyof typeof states]).toBe('pending');
    }
  });

  it('marks the step a job failed in, keeping later steps pending', () => {
    const failed = job({
      status: 'failed',
      stage: 'generating',
      failure: { code: 'AI_UNAVAILABLE', message: 'AI test generation is not configured' },
    });
    expect(improvementStepStates(failed)).toEqual({
      scan: 'done',
      generate: 'failed',
      validate: 'pending',
      'pull-request': 'pending',
    });
  });

  it('shows every step done once the job completes with a pull request', () => {
    expect(improvementStepStates(job({ status: 'completed', stage: null }), true)).toEqual({
      scan: 'done',
      generate: 'done',
      validate: 'done',
      'pull-request': 'done',
    });
  });

  it('leaves the pull request step pending when the job completed without one', () => {
    expect(improvementStepStates(job({ status: 'completed', stage: null }))).toEqual({
      scan: 'done',
      generate: 'done',
      validate: 'done',
      'pull-request': 'pending',
    });
  });
});

describe('currentRepositoryJob', () => {
  const sync = (overrides: Partial<Job>) => job({ type: 'sync', target: null, ...overrides });
  const scan = (overrides: Partial<Job>) =>
    job({ type: 'scan', target: null, createdAt: '2026-01-01T00:01:00.000Z', ...overrides });

  it('is the sync until it completes, then the scan it queued', () => {
    const running = sync({ status: 'running' });
    const synced = sync({ status: 'completed' });
    const scanning = scan({ status: 'running' });

    expect(currentRepositoryJob(null, scanning)).toBeNull();
    expect(currentRepositoryJob(running, scanning)).toBe(running);
    expect(currentRepositoryJob(synced, scanning)).toBe(scanning);
    expect(currentRepositoryJob(synced, null)).toBe(synced);
  });

  it('ignores a scan older than the latest sync', () => {
    const synced = sync({ status: 'completed', createdAt: '2026-01-02T00:00:00.000Z' });
    expect(currentRepositoryJob(synced, scan({ status: 'failed' }))).toBe(synced);
  });
});
