import { Logger } from '@nestjs/common';
import type { CoverageRunner } from '../../application/coverage/coverage-runner.js';
import { ClaimNextJobUseCase } from '../../application/job/claim-next-job.js';
import { FailUnfinishedJobUseCase } from '../../application/job/fail-unfinished-job.js';
import type { JobRunner } from '../../application/job/job-runner.js';
import { RecoverInterruptedJobsUseCase } from '../../application/job/recover-interrupted-jobs.js';
import { Job, type JobStatus, type JobType } from '../../domain/job/job.js';
import { Repository } from '../../domain/repository/repository.js';
import { RepositoryName } from '../../domain/repository/repository-name.js';
import { openSqlite, runMigrations, type SqliteHandle } from '../persistence/sqlite/database.js';
import { SqliteJobStore } from '../persistence/sqlite/sqlite-job.store.js';
import { SqliteRepositoryStore } from '../persistence/sqlite/sqlite-repository.store.js';
import { JobWorker } from './job-worker.js';

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second));

describe('JobWorker', () => {
  let sqlite: SqliteHandle;
  let jobs: SqliteJobStore;
  let repository: Repository;
  let worker: JobWorker | undefined;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    sqlite = openSqlite(':memory:');
    runMigrations(sqlite);
    jobs = new SqliteJobStore(sqlite);
    repository = Repository.register(
      crypto.randomUUID(),
      RepositoryName.parse('owner/repo'),
      at(0),
    );
    await new SqliteRepositoryStore(sqlite).add(repository);
  });

  afterEach(async () => {
    await worker?.stop();
    worker = undefined;
    sqlite.close();
    vi.restoreAllMocks();
  });

  async function queue(type: JobType, second: number): Promise<Job> {
    const job = Job.queue(crypto.randomUUID(), repository.id, type, at(second));
    await jobs.add(job);
    return job;
  }

  const completes = async (job: Job) => {
    job.complete(null, new Date());
    await jobs.saveRunning(job);
  };

  async function start(runners: Partial<Record<JobType, JobRunner['execute']>>) {
    const runner = (type: JobType): JobRunner => ({ execute: vi.fn(runners[type] ?? completes) });
    const coverageRunner = {
      removeLeftovers: () => Promise.resolve(),
    } as unknown as CoverageRunner;
    worker = new JobWorker(
      new ClaimNextJobUseCase(jobs),
      new RecoverInterruptedJobsUseCase(jobs, coverageRunner),
      new FailUnfinishedJobUseCase(jobs),
      { sync: runner('sync'), scan: runner('scan'), improve: runner('improve') },
      1,
    );
    await worker.start();
  }

  async function waitForStatus(job: Job, status: JobStatus): Promise<Job> {
    return vi.waitFor(async () => {
      const stored = await jobs.findById(job.id);
      expect(stored?.status).toBe(status);
      return stored as Job;
    });
  }

  it('fails a job its runner left running, so the next job of the repository runs', async () => {
    const sync = await queue('sync', 1);
    const scan = await queue('scan', 2);

    await start({ sync: () => Promise.reject(new Error('EACCES: permission denied')) });

    expect((await waitForStatus(sync, 'failed')).failure).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'The job failed unexpectedly',
    });
    await waitForStatus(scan, 'completed');
    expect(warn).toHaveBeenCalledWith(
      'Job was left running; recorded it as failed',
      expect.objectContaining({ jobId: sync.id, code: 'INTERNAL_ERROR' }),
    );
  });

  it('fails a job whose runner returned without finishing it', async () => {
    const sync = await queue('sync', 1);

    await start({ sync: () => Promise.resolve() });

    expect((await waitForStatus(sync, 'failed')).failure?.code).toBe('INTERNAL_ERROR');
  });

  it('keeps the failure the runner recorded, even if the runner then threw something else', async () => {
    const sync = await queue('sync', 1);
    const scan = await queue('scan', 2);

    await start({
      sync: async (job) => {
        job.fail({ code: 'GITHUB_UNAVAILABLE', message: 'GitHub is unavailable' }, new Date());
        await jobs.saveRunning(job);
        throw new Error('EACCES: permission denied');
      },
    });

    await waitForStatus(scan, 'completed');
    expect((await jobs.findById(sync.id))?.failure?.code).toBe('GITHUB_UNAVAILABLE');
    expect(warn).not.toHaveBeenCalledWith(
      'Job was left running; recorded it as failed',
      expect.anything(),
    );
  });

  it('leaves a job interrupted by shutdown running, so the next start resumes it', async () => {
    const sync = await queue('sync', 1);
    let started!: () => void;
    const running = new Promise<void>((resolve) => (started = resolve));

    await start({
      sync: (_job, signal) =>
        new Promise((_resolve, reject) => {
          started();
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    });
    await running;
    await worker?.stop();
    worker = undefined;

    expect((await jobs.findById(sync.id))?.status).toBe('running');
  });
});
