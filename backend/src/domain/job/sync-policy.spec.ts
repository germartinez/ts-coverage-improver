import { CommitSha } from '../repository/commit-sha.js';
import { Job, type JobState } from './job.js';
import { canReuseWorkspace, workspacesToDiscard } from './sync-policy.js';

const SHA = CommitSha.parse('a'.repeat(40));
const OTHER_SHA = CommitSha.parse('b'.repeat(40));

function job(state: Partial<JobState>): Job {
  return Job.restore({
    id: 'job',
    repositoryId: 'repo-1',
    type: 'sync',
    target: null,
    status: 'completed',
    stage: null,
    attempts: 1,
    result: null,
    failure: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    startedAt: null,
    finishedAt: null,
    ...state,
  });
}

describe('canReuseWorkspace', () => {
  it('reuses a completed sync of the same commit', () => {
    const previous = job({ result: { commitSha: SHA, fileCount: 1, byteCount: 1 } });
    expect(canReuseWorkspace(previous, SHA)).toBe(true);
  });

  it('does not reuse without a previous sync, or for another commit', () => {
    const previous = job({ result: { commitSha: OTHER_SHA, fileCount: 1, byteCount: 1 } });
    expect(canReuseWorkspace(undefined, SHA)).toBe(false);
    expect(canReuseWorkspace(previous, SHA)).toBe(false);
  });

  it('does not reuse a sync that is not completed', () => {
    const failed = job({
      status: 'failed',
      result: { commitSha: SHA, fileCount: 1, byteCount: 1 },
    });
    expect(canReuseWorkspace(failed, SHA)).toBe(false);
  });
});

describe('workspacesToDiscard', () => {
  it('discards only finished syncs older than the one that just completed', () => {
    const at = (minute: number) => new Date(`2026-01-01T00:0${minute}:00Z`);
    const older = job({ id: 'older', createdAt: at(1) });
    const olderFailed = job({ id: 'older-failed', status: 'failed', createdAt: at(2) });
    const completed = job({ id: 'completed', createdAt: at(3) });
    const newer = job({ id: 'newer', createdAt: at(4) });

    const discarded = workspacesToDiscard(completed, [older, olderFailed, completed, newer]);

    expect(discarded.map((j) => j.id)).toEqual(['older', 'older-failed']);
  });
});
