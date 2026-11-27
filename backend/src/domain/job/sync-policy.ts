import type { CommitSha } from '../repository/commit-sha.js';
import type { Job } from './job.js';

export function canReuseWorkspace(
  previous: Job | undefined,
  commitSha: CommitSha,
): previous is Job {
  return previous?.status === 'completed' && previous.result?.commitSha.equals(commitSha) === true;
}

export function workspacesToDiscard(completed: Job, finished: readonly Job[]): Job[] {
  return finished.filter((job) => job.id !== completed.id && job.isOlderThan(completed));
}
