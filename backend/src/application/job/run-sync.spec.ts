import {
  ArchiveRejectedError,
  ArchiveUnreadableError,
  JobAlreadyActiveError,
} from '../../domain/job/job.errors.js';
import { Job, type JobState } from '../../domain/job/job.js';
import { CommitSha } from '../../domain/repository/commit-sha.js';
import { Repository } from '../../domain/repository/repository.js';
import { RepositoryName } from '../../domain/repository/repository-name.js';
import { GitHubUnavailableError } from '../../domain/shared/upstream.errors.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { JobStore } from './job.store.js';
import type { RepositoryArchiveSource } from '../workspace/repository-archive.js';
import { RunSyncUseCase } from './run-sync.js';
import type { Workspaces } from '../workspace/workspaces.js';

const SHA = CommitSha.parse('a'.repeat(40));
const repository = Repository.register(
  crypto.randomUUID(),
  RepositoryName.parse('vitejs/vite'),
  new Date(),
);

function finishedJob(state: Partial<JobState>): Job {
  return Job.restore({
    id: 'previous',
    repositoryId: repository.id,
    type: 'sync',
    target: null,
    status: 'completed',
    stage: null,
    attempts: 1,
    result: { commitSha: SHA, fileCount: 7, byteCount: 70 },
    failure: null,
    createdAt: new Date('2000-01-01T00:00:00Z'),
    startedAt: null,
    finishedAt: null,
    ...state,
  });
}

function setup(options: { previous?: Job; finished?: Job[]; resolveFails?: boolean } = {}) {
  const job = Job.queue(crypto.randomUUID(), repository.id, 'sync', new Date());
  job.start(new Date());
  const saved: string[] = [];
  const jobs = {
    saveRunning: vi.fn<JobStore['saveRunning']>((j) => {
      saved.push(`${j.status}${j.stage ? `:${j.stage}` : ''}`);
      return Promise.resolve(true);
    }),
    findLatest: vi.fn<JobStore['findLatest']>().mockResolvedValue(options.previous),
    findFinished: vi.fn<JobStore['findFinished']>().mockResolvedValue(options.finished ?? []),
    add: vi.fn<JobStore['add']>().mockResolvedValue(undefined),
  };
  const archives = {
    resolveCommit: vi.fn<RepositoryArchiveSource['resolveCommit']>(() =>
      options.resolveFails
        ? Promise.reject(new GitHubUnavailableError('rate limit reached'))
        : Promise.resolve(SHA),
    ),
    download: vi
      .fn<RepositoryArchiveSource['download']>()
      .mockResolvedValue(new ReadableStream<Uint8Array>()),
  };
  const workspaces = {
    extract: vi.fn<Workspaces['extract']>().mockResolvedValue({ fileCount: 3, byteCount: 30 }),
    hasFile: vi.fn<Workspaces['hasFile']>().mockResolvedValue(true),
    move: vi.fn<Workspaces['move']>().mockResolvedValue(true),
    remove: vi.fn<Workspaces['remove']>().mockResolvedValue(undefined),
    readText: vi.fn<Workspaces['readText']>().mockResolvedValue(undefined),
  };
  const repositories = {
    findById: vi.fn<RepositoryStore['findById']>().mockResolvedValue(repository),
  } as unknown as RepositoryStore;
  const useCase = new RunSyncUseCase(
    repositories,
    jobs as unknown as JobStore,
    archives,
    workspaces,
    { next: () => crypto.randomUUID() },
  );
  return { job, saved, jobs, archives, workspaces, useCase };
}

describe('RunSyncUseCase', () => {
  it('downloads a new commit and completes the job', async () => {
    const { job, saved, archives, workspaces, useCase } = setup();

    await useCase.execute(job, new AbortController().signal);

    expect(saved).toEqual(['running:resolving', 'running:downloading', 'completed']);
    expect(archives.download).toHaveBeenCalledOnce();
    expect(workspaces.extract).toHaveBeenCalledOnce();
    expect(job.result).toEqual({ commitSha: SHA, fileCount: 3, byteCount: 30 });
  });

  it('queues a coverage scan after completing', async () => {
    const { job, jobs, useCase } = setup();

    await useCase.execute(job, new AbortController().signal);

    expect(jobs.add).toHaveBeenCalledOnce();
    const scan = jobs.add.mock.calls[0]?.[0];
    expect(scan?.type).toBe('scan');
    expect(scan?.repositoryId).toBe(repository.id);
  });

  it('still completes when a scan is already active', async () => {
    const { job, jobs, useCase } = setup();
    jobs.add.mockRejectedValue(new JobAlreadyActiveError('scan', 'other'));

    await useCase.execute(job, new AbortController().signal);

    expect(job.status).toBe('completed');
  });

  it('reuses the previous workspace when the commit is unchanged', async () => {
    const { job, saved, archives, workspaces, useCase } = setup({ previous: finishedJob({}) });

    await useCase.execute(job, new AbortController().signal);

    expect(saved).toEqual(['running:resolving', 'completed']);
    expect(workspaces.move).toHaveBeenCalledWith('previous', job.id);
    expect(archives.download).not.toHaveBeenCalled();
    expect(job.result).toEqual({ commitSha: SHA, fileCount: 7, byteCount: 70 });
  });

  it('discards the workspaces of older finished syncs', async () => {
    const older = finishedJob({ id: 'older' });
    const { job, workspaces, useCase } = setup({ finished: [older] });

    await useCase.execute(job, new AbortController().signal);

    expect(workspaces.remove).toHaveBeenCalledWith('older');
  });

  it('downloads again once when the archive cannot be read', async () => {
    const { job, archives, workspaces, useCase } = setup();
    vi.mocked(workspaces.extract).mockRejectedValueOnce(
      new ArchiveUnreadableError('TAR_BAD_ARCHIVE'),
    );

    await useCase.execute(job, new AbortController().signal);

    expect(job.status).toBe('completed');
    expect(archives.download).toHaveBeenCalledTimes(2);
  });

  it('does not download again for an archive over the limits or a second unreadable one', async () => {
    const tooBig = setup();
    vi.mocked(tooBig.workspaces.extract).mockRejectedValueOnce(
      new ArchiveRejectedError('it has more than 5 files'),
    );
    await expect(tooBig.useCase.execute(tooBig.job, new AbortController().signal)).rejects.toThrow(
      'it has more than 5 files',
    );
    expect(tooBig.archives.download).toHaveBeenCalledOnce();

    const broken = setup();
    vi.mocked(broken.workspaces.extract).mockRejectedValue(new ArchiveUnreadableError('truncated'));
    await expect(broken.useCase.execute(broken.job, new AbortController().signal)).rejects.toThrow(
      'it is not a valid tar.gz archive (truncated)',
    );
    expect(broken.archives.download).toHaveBeenCalledTimes(2);
    expect(broken.job.failure?.code).toBe('ARCHIVE_REJECTED');
  });

  it('fails the job, removes its workspace and rethrows', async () => {
    const { job, saved, workspaces, useCase } = setup({ resolveFails: true });

    await expect(useCase.execute(job, new AbortController().signal)).rejects.toThrow(
      GitHubUnavailableError,
    );

    expect(job.status).toBe('failed');
    expect(job.failure?.code).toBe('GITHUB_UNAVAILABLE');
    expect(saved.at(-1)).toBe('failed:resolving');
    expect(workspaces.remove).toHaveBeenCalledWith(job.id);
  });

  it('records the failure before removing the workspace, so a failed removal cannot hide it', async () => {
    const { job, saved, workspaces, useCase } = setup({ resolveFails: true });
    workspaces.remove.mockRejectedValue(new Error('EACCES: permission denied'));

    await expect(useCase.execute(job, new AbortController().signal)).rejects.toThrow('EACCES');

    expect(saved.at(-1)).toBe('failed:resolving');
    expect(job.failure?.code).toBe('GITHUB_UNAVAILABLE');
  });

  it('leaves the job running when interrupted by shutdown', async () => {
    const { job, useCase } = setup({ resolveFails: true });
    const controller = new AbortController();
    controller.abort();

    await expect(useCase.execute(job, controller.signal)).rejects.toThrow();

    expect(job.status).toBe('running');
  });
});
