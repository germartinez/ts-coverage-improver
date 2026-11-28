import { type Job, toJobFailure } from '../../domain/job/job.js';
import { canReuseWorkspace, workspacesToDiscard } from '../../domain/job/sync-policy.js';
import type { CommitSha } from '../../domain/repository/commit-sha.js';
import type { RepositoryName } from '../../domain/repository/repository-name.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { JobStore } from './job.store.js';
import type { RepositoryArchiveSource } from './repository-archive.js';
import type { WorkspaceContents, Workspaces } from './workspaces.js';

export class RunSyncUseCase {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly jobs: JobStore,
    private readonly archives: RepositoryArchiveSource,
    private readonly workspaces: Workspaces,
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
      await this.workspaces.remove(job.id);
      if (job.status === 'running') {
        job.fail(toJobFailure(error), new Date());
        await this.jobs.saveRunning(job);
      }
      throw error;
    }
    if (stored) {
      const finished = await this.jobs.findFinished(job.repositoryId, job.type);
      await Promise.all(
        workspacesToDiscard(job, finished).map((old) => this.workspaces.remove(old.id)),
      );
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
    const archive = await this.archives.download(name, commitSha, signal);
    return this.workspaces.extract(job.id, archive, signal);
  }
}
