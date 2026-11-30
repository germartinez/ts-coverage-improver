import type { IdGenerator } from '../shared/id-generator.js';
import { ArchiveUnreadableError } from '../../domain/job/job.errors.js';
import { type Job, toJobFailure } from '../../domain/job/job.js';
import { canReuseWorkspace, workspacesToDiscard } from '../../domain/job/sync-policy.js';
import type { CommitSha } from '../../domain/repository/commit-sha.js';
import type { RepositoryName } from '../../domain/repository/repository-name.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { JobRunner } from './job-runner.js';
import type { JobStore } from './job.store.js';
import { queueScan } from './queue-scan.js';
import type { RepositoryArchiveSource } from '../workspace/repository-archive.js';
import type { WorkspaceContents, Workspaces } from '../workspace/workspaces.js';

export class RunSyncUseCase implements JobRunner {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly jobs: JobStore,
    private readonly archives: RepositoryArchiveSource,
    private readonly workspaces: Workspaces,
    private readonly ids: IdGenerator,
  ) {}

  async execute(job: Job, signal: AbortSignal): Promise<void> {
    let stored: boolean;
    try {
      const repository = await this.repositories.findById(job.repositoryId);
      if (!repository) throw new RepositoryNotFoundError(job.repositoryId);

      job.enterStage('resolving');
      await this.jobs.saveRunning(job);
      const commitSha = await this.archives.resolveCommit(repository.name, signal);

      const contents =
        (await this.reuse(job, commitSha)) ??
        (await this.download(job, repository.name, commitSha, signal));

      job.complete({ commitSha, ...contents }, new Date());
      stored = await this.jobs.saveRunning(job);
      if (!stored) await this.workspaces.remove(job.id);
    } catch (error) {
      if (signal.aborted) throw error;
      if (job.status === 'running') {
        job.fail(toJobFailure(error), new Date());
        await this.jobs.saveRunning(job);
      }
      await this.workspaces.remove(job.id);
      throw error;
    }
    if (stored) {
      const finished = await this.jobs.findFinished(job.repositoryId, job.type);
      await Promise.all(
        workspacesToDiscard(job, finished).map((old) => this.workspaces.remove(old.id)),
      );
      await queueScan(this.jobs, this.ids, job.repositoryId);
    }
  }

  private async reuse(job: Job, commitSha: CommitSha): Promise<WorkspaceContents | null> {
    const previous = await this.jobs.findLatest(job.repositoryId, job.type, 'completed');
    if (!canReuseWorkspace(previous, commitSha) || !previous.result) return null;
    const { fileCount, byteCount } = previous.result;
    if (!(await this.workspaces.move(previous.id, job.id))) return null;
    return { fileCount, byteCount };
  }

  private async download(
    job: Job,
    name: RepositoryName,
    commitSha: CommitSha,
    signal: AbortSignal,
  ): Promise<WorkspaceContents> {
    job.enterStage('downloading');
    await this.jobs.saveRunning(job);
    try {
      return await this.downloadOnce(job, name, commitSha, signal);
    } catch (error) {
      if (!(error instanceof ArchiveUnreadableError) || signal.aborted) throw error;
      return this.downloadOnce(job, name, commitSha, signal);
    }
  }

  private async downloadOnce(
    job: Job,
    name: RepositoryName,
    commitSha: CommitSha,
    signal: AbortSignal,
  ): Promise<WorkspaceContents> {
    const archive = await this.archives.download(name, commitSha, signal);
    return this.workspaces.extract(job.id, archive, signal);
  }
}
